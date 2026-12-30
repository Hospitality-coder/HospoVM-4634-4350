import { matchesTeam, profileTeam } from "../../shared/teams";
import { teamViewsEnabled } from "../lib/team-views";
import { z } from "zod";
import { and, eq, gte, lte, inArray } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { member } from "../middleware/auth";
import { db } from "../database";
import { shifts, rosterLaneLayouts, rosterPostedVisibility, user, profiles, userVenues, leaveRequests, venues } from "../database/schema";
import { DUTIES } from "../../shared/roster-duty";
import { isHalfDayLeave, leaveTypeLabel } from "../../shared/leave";
import { need, can, scopeVenues } from "../lib/permissions";
import { addDays, shiftHours, weekStart as ws, today } from "../lib/dates";

import { sendPush } from "../lib/push";
import { validTakingsDate } from "../../shared/takings";

const shiftZ = z.object({
  venueId: z.number(),
  userId: z.string(),
  date: z.string(),
  start: z.string().regex(/^\d\d:\d\d$/),
  end: z.string().regex(/^\d\d:\d\d$/),
  breakMins: z.number().min(0).default(30),
  station: z.string().min(1),
  notes: z.string().nullish(),
  duty: z.enum(DUTIES).nullish(),
});

const layoutFor = (venueId: number, weekStart: string) => and(eq(rosterLaneLayouts.venueId, venueId), eq(rosterLaneLayouts.weekStart, weekStart));
const postedFor = (venueId: number, weekStart: string) => and(eq(rosterPostedVisibility.venueId, venueId), eq(rosterPostedVisibility.weekStart, weekStart));

function venueStaff(conn: Pick<typeof db, "select">, venueId: number) {
  return conn.select({ id: user.id, name: user.name, position: profiles.position, department: profiles.department, team: profiles.team, avatarColor: profiles.avatarColor, hourlyRate: profiles.hourlyRate, active: profiles.active })
    .from(userVenues)
    .innerJoin(user, eq(user.id, userVenues.userId))
    .innerJoin(profiles, eq(profiles.userId, user.id))
    .where(eq(userVenues.venueId, venueId));
}

export const roster = {
  week: member
    .input(z.object({ venueId: z.number(), weekStart: z.string().optional() }))
    .handler(async ({ context, input }) => {
      const me = context.me;
      need(me, "roster", "view");
      scopeVenues(me, input.venueId);
      const start = ws(input.weekStart ?? today());
      const end = addDays(start, 6);
      const editor = can(me, "roster", "edit");
      const planner = editor && me.role !== "staff";
      const showCost = can(me, "wages", "view");

      const restricted = teamViewsEnabled() && me.role === "staff" && me.team !== "Both" ? me.team : null;
      const staffRows = (await venueStaff(db, input.venueId)).map((s) => ({ ...s, team: profileTeam(s.team, s.department) }))
        .filter((s) => !restricted || s.id === me.id || matchesTeam(s.team, restricted));

      const conds = [eq(shifts.venueId, input.venueId), gte(shifts.date, start), lte(shifts.date, end)];
      if (!editor) conds.push(eq(shifts.published, true));
      const rows = (await db.select().from(shifts).where(and(...conds))).filter((s) => !restricted || staffRows.some((p) => p.id === s.userId));
      const [posted] = await db.select({ hiddenStaff: rosterPostedVisibility.hiddenStaff }).from(rosterPostedVisibility).where(postedFor(input.venueId, start));
      const postedHidden = new Set(posted?.hiddenStaff);
      const visible = (id: string) => planner || !postedHidden.has(id);
      const activeStaff = staffRows.filter((s) => s.active);
      const visibleStaff = activeStaff.filter((s) => visible(s.id));
      const planningLanes = planner
        ? (await db.select({ staffOrder: rosterLaneLayouts.staffOrder, hiddenStaff: rosterLaneLayouts.hiddenStaff }).from(rosterLaneLayouts).where(layoutFor(input.venueId, start)))[0] ?? { staffOrder: [], hiddenStaff: [] }
        : null;
      const rate = new Map(staffRows.map((s) => [s.id, s.hourlyRate]));

      const list = rows.map((s) => {
        const hours = shiftHours(s.start, s.end, s.breakMins);
        return { ...s, hours, cost: showCost ? hours * (rate.get(s.userId) ?? 0) : null };
      });
      const totals = {
        hours: list.reduce((a, s) => a + s.hours, 0),
        cost: showCost ? list.reduce((a, s) => a + (s.cost ?? 0), 0) : null,
        unpublished: list.filter((s) => !s.published).length,
      };
      // Leave overlapping this week — editors plan cover around it.
      const overnightDate = addDays(end, 1);
      const staffIds = staffRows.filter((s) => visible(s.id)).map((s) => s.id);
      const leave =
        editor && staffIds.length
          ? (
              await db
                .select()
                .from(leaveRequests)
                .where(and(inArray(leaveRequests.userId, staffIds), inArray(leaveRequests.status, ["pending", "approved"]), lte(leaveRequests.startDate, overnightDate), gte(leaveRequests.endDate, start)))
            ).filter((l) => l.startDate <= end || isHalfDayLeave(l.type))
              .map((l) => ({ id: l.id, userId: l.userId, startDate: l.startDate, endDate: l.endDate, type: l.type, typeLabel: leaveTypeLabel(l.type, l.label), status: l.status }))
          : [];
      return {
        weekStart: start,
        days: Array.from({ length: 7 }, (_, i) => addDays(start, i)),
        staff: visibleStaff.map(({ hourlyRate, ...s }) => ({ ...s, hourlyRate: showCost ? hourlyRate : null })),
        shifts: list.filter((s) => visible(s.userId)),
        totals,
        leave,
        canEdit: editor,
        planningLanes,
        visibilityPending: !!planningLanes && (planningLanes.hiddenStaff.length !== postedHidden.size || planningLanes.hiddenStaff.some((id) => !postedHidden.has(id))),
        allPostedLanesHidden: !planner && activeStaff.length > 0 && visibleStaff.length === 0,
      };
    }),

  arrangeLane: member
    .input(z.object({ venueId: z.number().int().positive(), weekStart: z.string().refine(validTakingsDate), userId: z.string().min(1), action: z.enum(["up", "down", "hide", "restore"]) }))
    .handler(async ({ context, input }) => {
      const me = context.me;
      need(me, "roster", "edit");
      if (me.role === "staff") throw new ORPCError("FORBIDDEN");
      const { venueId, userId, action } = input;
      scopeVenues(me, venueId);
      const start = ws(input.weekStart);
      const changed = await db.transaction(async (tx) => {
        const active = (await venueStaff(tx, venueId)).filter((s) => s.active).map((s) => s.id);
        const ids = new Set(active);
        if (!ids.has(userId)) throw new ORPCError("NOT_FOUND", { message: "That staff lane is no longer in this venue." });
        const [layout] = await tx.select().from(rosterLaneLayouts).where(layoutFor(venueId, start));
        const staffOrder = [...new Set([...(layout?.staffOrder ?? []).filter((id) => ids.has(id)), ...active])];
        const hidden = new Set((layout?.hiddenStaff ?? []).filter((id) => ids.has(id)));
        const visibilityChanged = action === "hide" ? !hidden.has(userId) : action === "restore" ? hidden.has(userId) : true;
        if (action === "hide") hidden.add(userId);
        else if (action === "restore") hidden.delete(userId);
        else {
          const visible = staffOrder.filter((id) => !hidden.has(id));
          const index = visible.indexOf(userId);
          const neighbor = visible[index + (action === "up" ? -1 : 1)];
          if (index < 0 || neighbor == null) return false;
          const a = staffOrder.indexOf(userId);
          const b = staffOrder.indexOf(neighbor);
          [staffOrder[a], staffOrder[b]] = [staffOrder[b], staffOrder[a]];
        }
        const fields = { staffOrder, hiddenStaff: [...hidden] };
        await tx.insert(rosterLaneLayouts).values({ venueId, weekStart: start, ...fields }).onConflictDoUpdate({
          target: [rosterLaneLayouts.venueId, rosterLaneLayouts.weekStart], set: fields,
        });
        return visibilityChanged;
      });
      return { ok: true, changed };
    }),

  mine: member.handler(async ({ context }) => {
    need(context.me, "roster", "view");
    const from = today();
    const rows = await db
      .select()
      .from(shifts)
      .where(and(eq(shifts.userId, context.me.id), eq(shifts.published, true), gte(shifts.date, from), lte(shifts.date, addDays(from, 13))));
    return rows.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).map((s) => ({ ...s, hours: shiftHours(s.start, s.end, s.breakMins) }));
  }),

  create: member.input(shiftZ).handler(async ({ context, input }) => {
    need(context.me, "roster", "edit");
    scopeVenues(context.me, input.venueId);
    const [row] = await db.insert(shifts).values({ ...input, published: false }).returning();
    return row;
  }),

  update: member.input(shiftZ.extend({ id: z.number() })).handler(async ({ context, input }) => {
    need(context.me, "roster", "edit");
    scopeVenues(context.me, input.venueId);
    const { id, ...rest } = input;
    await db.update(shifts).set({ ...rest, published: false }).where(eq(shifts.id, id));
    return { ok: true };
  }),

  remove: member.input(z.object({ id: z.number() })).handler(async ({ context, input }) => {
    need(context.me, "roster", "edit");
    const [s] = await db.select().from(shifts).where(eq(shifts.id, input.id));
    if (!s) throw new ORPCError("NOT_FOUND");
    scopeVenues(context.me, s.venueId);
    await db.delete(shifts).where(eq(shifts.id, input.id));
    return { ok: true };
  }),

  publish: member
    .input(z.object({ venueId: z.number(), weekStart: z.string().refine(validTakingsDate) }))
    .handler(async ({ context, input }) => {
      need(context.me, "roster", "edit");
      scopeVenues(context.me, input.venueId);
      const start = ws(input.weekStart);
      const inWeek = and(eq(shifts.venueId, input.venueId), gte(shifts.date, start), lte(shifts.date, addDays(start, 6)));
      const { published, recipients } = await db.transaction(async (tx) => {
        const changed = await tx.update(shifts).set({ published: true }).where(and(inWeek, eq(shifts.published, false))).returning({ id: shifts.id });
        if (context.me.role !== "staff") {
          const [layout] = await tx.select({ hiddenStaff: rosterLaneLayouts.hiddenStaff }).from(rosterLaneLayouts).where(layoutFor(input.venueId, start));
          const hiddenStaff = layout?.hiddenStaff ?? [];
          if (hiddenStaff.length) {
            await tx.insert(rosterPostedVisibility).values({ venueId: input.venueId, weekStart: start, hiddenStaff }).onConflictDoUpdate({
              target: [rosterPostedVisibility.venueId, rosterPostedVisibility.weekStart], set: { hiddenStaff },
            });
          } else {
            await tx.delete(rosterPostedVisibility).where(postedFor(input.venueId, start));
          }
        }
        const recipients = changed.length ? await tx.selectDistinct({ userId: shifts.userId }).from(shifts)
          .innerJoin(profiles, eq(profiles.userId, shifts.userId))
          .where(and(inWeek, eq(shifts.published, true), eq(profiles.active, true))) : [];
        return { published: changed.length, recipients };
      });
      if (!recipients.length) return { ok: true, published, recipients: 0 };
      try {
        const [venue] = await db.select({ name: venues.name }).from(venues).where(eq(venues.id, input.venueId));
        const label = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Melbourne" }).format(new Date(`${start}T00:00:00Z`));
        const result = await sendPush(recipients.map((r) => r.userId), {
          title: "Roster published",
          body: `${venue?.name ?? "Your venue"} posted the roster for the week of ${label}. Tap to check your shifts.`,
          url: `/roster?venue=${input.venueId}&week=${start}`,
          tag: `roster-${input.venueId}-${start}`,
        });
        return { ok: true, published, recipients: recipients.length, deviceAlerts: result.sent, deliveryFailed: result.failed > 0 };
      } catch {
        console.error("[roster] Published roster, but push delivery could not complete.");
        return { ok: true, published, recipients: recipients.length, deliveryFailed: true };
      }
    }),

  copyPrevious: member
    .input(z.object({ venueId: z.number(), weekStart: z.string() }))
    .handler(async ({ context, input }) => {
      need(context.me, "roster", "edit");
      scopeVenues(context.me, input.venueId);
      const prev = addDays(input.weekStart, -7);
      const rows = await db
        .select()
        .from(shifts)
        .where(and(eq(shifts.venueId, input.venueId), gte(shifts.date, prev), lte(shifts.date, addDays(prev, 6))));
      const existing = await db
        .select({ id: shifts.id })
        .from(shifts)
        .where(and(eq(shifts.venueId, input.venueId), gte(shifts.date, input.weekStart), lte(shifts.date, addDays(input.weekStart, 6))));
      if (existing.length) await db.delete(shifts).where(inArray(shifts.id, existing.map((e) => e.id)));
      if (rows.length) {
        await db.insert(shifts).values(
          rows.map(({ id: _id, ...s }) => ({ ...s, date: addDays(s.date, 7), published: false })),
        );
      }
      return { copied: rows.length };
    }),
};
