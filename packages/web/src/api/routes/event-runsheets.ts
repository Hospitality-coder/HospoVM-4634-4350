import { ORPCError } from "@orpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { EVENT_FILE_LIMIT, RUNSHEET_TYPES } from "../../shared/event-import";
import { eventFeatureReady, needEventFeature } from "../lib/event-feature";
import { db } from "../database";
import { events, eventRunsheets as sheets, eventRunsheetGrants, profiles, user, userVenues } from "../database/schema";
import { need, scopeVenues, type Me } from "../lib/permissions";
import { deleteObjects, objectSize, presignGet, presignPut } from "../lib/s3";
import { member } from "../middleware/auth";

const eventId = z.number().int().positive();
const uuid = z.uuid();
const fileArgs = z.object({ eventId, filename: z.string().trim().min(1).max(180), contentType: z.enum(RUNSHEET_TYPES), size: z.number().int().min(1).max(EVENT_FILE_LIMIT) });
const ext = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" } as const;
const keyOf = (venue: number, event: number, id: string, type: keyof typeof ext) => `private/event-runsheets/${venue}/${event}/${id}.${ext[type]}`;
const leads = (me: Me) => me.role === "admin" || me.role === "manager";
const manageAt = (me: Me, venue: number) => {
  if (!leads(me)) throw new ORPCError("FORBIDDEN");
  need(me, "events", "edit"); scopeVenues(me, venue);
};
async function eventAt(me: Me, id: number, write = false) {
  need(me, "events", "view");
  const [row] = await db.select({ venueId: events.venueId }).from(events).where(eq(events.id, id));
  if (!row || !me.venueIds.includes(row.venueId)) throw new ORPCError("NOT_FOUND");
  if (write) manageAt(me, row.venueId);
  return row.venueId;
}
async function canRead(me: Me, venue: number) {
  if (leads(me)) return true;
  const [row] = await db.select({ id: eventRunsheetGrants.userId }).from(eventRunsheetGrants).where(and(eq(eventRunsheetGrants.userId, me.id), eq(eventRunsheetGrants.venueId, venue)));
  return !!row;
}
function staffAt(venueId: number) {
  return db.select({ id: user.id, name: user.name, position: profiles.position, granted: eventRunsheetGrants.userId }).from(userVenues)
    .innerJoin(profiles, eq(profiles.userId, userVenues.userId)).innerJoin(user, eq(user.id, userVenues.userId))
    .leftJoin(eventRunsheetGrants, and(eq(eventRunsheetGrants.userId, user.id), eq(eventRunsheetGrants.venueId, venueId)))
    .where(and(eq(userVenues.venueId, venueId), eq(profiles.role, "staff"), eq(profiles.active, true)))
    .orderBy(user.name);
}
export const eventRunsheets = {
  staff: member.input(z.object({ venueId: eventId })).handler(async ({ context, input }) => {
    manageAt(context.me, input.venueId);
    if (!(await eventFeatureReady())) return { enabled: false, people: [] };
    return { enabled: true, people: (await staffAt(input.venueId)).map(({ granted, ...staff }) => ({ ...staff, granted: !!granted })) };
  }),
  setAccess: member.input(z.object({ venueId: eventId, userId: z.string().min(1).max(200), allowed: z.boolean() })).handler(async ({ context, input }) => {
    const { venueId, userId, allowed } = input;
    manageAt(context.me, venueId);
    await needEventFeature();
    if (!(await staffAt(venueId)).some((r) => r.id === userId)) throw new ORPCError("NOT_FOUND", { message: "This active staff member is not assigned to the venue." });
    if (allowed) await db.insert(eventRunsheetGrants).values({ userId, venueId }).onConflictDoNothing();
    else await db.delete(eventRunsheetGrants).where(and(eq(eventRunsheetGrants.userId, userId), eq(eventRunsheetGrants.venueId, venueId)));
    return { ok: true };
  }),
  list: member.input(z.object({ eventId })).handler(async ({ context, input }) => {
    const venue = await eventAt(context.me, input.eventId);
    if (!(await eventFeatureReady()) || !(await canRead(context.me, venue))) return { allowed: false, files: [] };
    const files = await db.select({ id: sheets.id, filename: sheets.filename }).from(sheets).where(eq(sheets.eventId, input.eventId));
    return { allowed: true, files };
  }),
  presign: member.input(fileArgs).handler(async ({ context, input }) => {
    const venue = await eventAt(context.me, input.eventId, true);
    await needEventFeature();
    const id = crypto.randomUUID();
    return { id, venue, url: await presignPut(keyOf(venue, input.eventId, id, input.contentType), input.contentType, input.size, false) };
  }),
  attach: member.input(fileArgs.extend({ id: uuid, venue: eventId })).handler(async ({ context, input }) => {
    const venue = await eventAt(context.me, input.eventId, true);
    await needEventFeature();
    if (venue !== input.venue) throw new ORPCError("CONFLICT", { message: "The event venue changed. Try again." });
    const key = keyOf(venue, input.eventId, input.id, input.contentType);
    if (await objectSize(key) !== input.size) throw new ORPCError("BAD_REQUEST", { message: "The uploaded file could not be verified." });
    await db.transaction(async (tx) => {
      const [row] = await tx.select({ id: events.id }).from(events).where(and(eq(events.id, input.eventId), eq(events.venueId, venue)));
      if (!row) throw new ORPCError("CONFLICT", { message: "The event venue changed. Try again." });
      const existing = await tx.select({ id: sheets.id }).from(sheets).where(eq(sheets.eventId, input.eventId)).limit(10);
      if (existing.some((f) => f.id === input.id)) return;
      if (existing.length >= 10) throw new ORPCError("BAD_REQUEST", { message: "An event can have up to 10 runsheets." });
      const stem = input.filename.replace(/\.[^.]+$/, "");
      await tx.insert(sheets).values({ id: input.id, eventId: input.eventId, objectKey: key, filename: `${stem || "Runsheet"}.${ext[input.contentType]}` });
    });
    return { ok: true };
  }),
  open: member.input(z.object({ eventId, id: uuid })).handler(async ({ context, input }) => {
    const venue = await eventAt(context.me, input.eventId);
    await needEventFeature();
    if (!(await canRead(context.me, venue))) throw new ORPCError("FORBIDDEN");
    const [row] = await db.select().from(sheets).where(and(eq(sheets.eventId, input.eventId), eq(sheets.id, input.id)));
    if (!row || !row.objectKey.startsWith(`private/event-runsheets/${venue}/${input.eventId}/`)) throw new ORPCError("NOT_FOUND");
    return { url: await presignGet(row.objectKey, row.filename, { expiresIn: 60, cacheControl: "private, no-store", download: true }) };
  }),
  remove: member.input(z.object({ eventId, id: uuid })).handler(async ({ context, input }) => {
    const venue = await eventAt(context.me, input.eventId, true);
    await needEventFeature();
    const [row] = await db.select().from(sheets).where(and(eq(sheets.eventId, input.eventId), eq(sheets.id, input.id)));
    if (!row || !row.objectKey.startsWith(`private/event-runsheets/${venue}/${input.eventId}/`)) throw new ORPCError("NOT_FOUND");
    await deleteObjects([row.objectKey]);
    await db.delete(sheets).where(eq(sheets.id, input.id));
    return { ok: true };
  }),
};
