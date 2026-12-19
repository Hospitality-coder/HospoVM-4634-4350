import { z } from "zod";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { member } from "../middleware/auth";
import { db } from "../database";
import { events as ev, eventBookingStatus, eventRunsheets } from "../database/schema";
import { BOOKING_STATUSES } from "../../shared/event-import";
import { eventFeatureReady } from "../lib/event-feature";
import { deleteObjects } from "../lib/s3";
import { need, can, scopeVenues } from "../lib/permissions";

const eventZ = z.object({
  id: z.number().optional(),
  venueId: z.number(),
  title: z.string().min(1),
  type: z.enum(["function", "event", "private"]),
  date: z.string(),
  start: z.string(),
  end: z.string(),
  guests: z.number().min(0),
  area: z.string().nullish(),
  notes: z.string().nullish(),
  contactName: z.string().nullish(),
  contactPhone: z.string().nullish(),
  value: z.number().nullish(),
  bookingStatus: z.enum(BOOKING_STATUSES).nullish(),
  functionType: z.string().trim().max(160).nullish(),
});

export const events = {
  range: member
    .input(z.object({ venueId: z.number().nullish(), from: z.string(), to: z.string() }))
    .handler(async ({ context, input }) => {
      const me = context.me;
      need(me, "events", "view");
      const ids = scopeVenues(me, input.venueId ?? null);
      const bookingTools = await eventFeatureReady();
      const where = and(inArray(ev.venueId, ids.length ? ids : [-1]), gte(ev.date, input.from), lte(ev.date, input.to));
      const rows = bookingTools
        ? await db.select({ event: ev, bookingStatus: eventBookingStatus.status, functionType: eventBookingStatus.functionType }).from(ev).leftJoin(eventBookingStatus, eq(eventBookingStatus.eventId, ev.id)).where(where)
        : (await db.select().from(ev).where(where)).map((event) => ({ event, bookingStatus: null, functionType: null }));
      const editor = can(me, "events", "edit");
      const money = editor && can(me, "sales", "view");
      return {
        canEdit: editor,
        bookingTools,
        items: rows
          .sort((a, b) => (a.event.date + a.event.start).localeCompare(b.event.date + b.event.start))
          .map(({ bookingStatus, functionType, event: { contactName, contactPhone, value, ...e } }) => ({
            bookingStatus,
            functionType,
            ...e,
            contactName: editor ? contactName : null,
            contactPhone: editor ? contactPhone : null,
            value: money ? value : null,
          })),
      };
    }),

  save: member.input(eventZ).handler(async ({ context, input }) => {
    need(context.me, "events", "edit");
    scopeVenues(context.me, input.venueId);
    const { id, bookingStatus, functionType, ...rest } = input;
    const bookingTools = await eventFeatureReady();
    if (!bookingTools && (bookingStatus || functionType)) throw new ORPCError("SERVICE_UNAVAILABLE", { message: "Booking tools are not enabled yet." });
    const data = { ...rest, area: rest.area ?? null, notes: rest.notes ?? null, contactName: rest.contactName ?? null, contactPhone: rest.contactPhone ?? null, value: rest.value ?? null };
    const eventId = await db.transaction(async (tx) => {
      let savedId: number;
      if (id) {
        const [cur] = await tx.select().from(ev).where(eq(ev.id, id));
        if (!cur) throw new ORPCError("NOT_FOUND");
        scopeVenues(context.me, cur.venueId);
        if (bookingTools && cur.venueId !== input.venueId) {
          const [file] = await tx.select({ id: eventRunsheets.id }).from(eventRunsheets).where(eq(eventRunsheets.eventId, id)).limit(1);
          if (file) throw new ORPCError("BAD_REQUEST", { message: "Remove private runsheets before moving this event to a different venue." });
        }
        if (!can(context.me, "sales", "view")) data.value = cur.value;
        await tx.update(ev).set(data).where(eq(ev.id, id));
        savedId = id;
      } else {
        if (!can(context.me, "sales", "view")) data.value = null;
        const [created] = await tx.insert(ev).values(data).returning({ id: ev.id });
        savedId = created.id;
      }
      if (bookingTools && (bookingStatus !== undefined || functionType !== undefined)) {
        const changes = { ...(bookingStatus !== undefined && { status: bookingStatus }), ...(functionType !== undefined && { functionType: functionType || null }) };
        await tx.insert(eventBookingStatus).values({ eventId: savedId, ...changes }).onConflictDoUpdate({ target: eventBookingStatus.eventId, set: changes });
      }
      return savedId;
    });
    return { ok: true, id: eventId };
  }),

  remove: member.input(z.object({ id: z.number() })).handler(async ({ context, input }) => {
    need(context.me, "events", "edit");
    const bookingTools = await eventFeatureReady();
    const keys = await db.transaction(async (tx) => {
      const [cur] = await tx.select({ venueId: ev.venueId }).from(ev).where(eq(ev.id, input.id));
      if (!cur) throw new ORPCError("NOT_FOUND");
      scopeVenues(context.me, cur.venueId);
      const files = bookingTools ? await tx.delete(eventRunsheets).where(eq(eventRunsheets.eventId, input.id)).returning({ key: eventRunsheets.objectKey }) : [];
      if (bookingTools) await tx.delete(eventBookingStatus).where(eq(eventBookingStatus.eventId, input.id));
      await tx.delete(ev).where(eq(ev.id, input.id));
      return files.map((f) => f.key);
    });
    await deleteObjects(keys).catch(() => console.error("[runsheets] Could not clean up removed files"));
    return { ok: true };
  }),
};
