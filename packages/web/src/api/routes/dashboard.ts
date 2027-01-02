import { canSeeCourseAudience } from "../../shared/training-audience";
import { z } from "zod";
import { and, eq, gte, inArray, lte, desc } from "drizzle-orm";
import { canManageComplaints, currentComplaints } from "../lib/complaints";
import { member } from "../middleware/auth";
import { db } from "../database";
import {
  venues, dailySales, shifts, profiles, user, stockLevels, inventoryItems, events, certifications, userVenues,
  onboardingAssignments, leaveRequests, checklists, checklistRuns, announcements, courses, courseAssignments, courseModules, moduleCompletions,
} from "../database/schema";
import { can, need, scopeVenues } from "../lib/permissions";
import { today, addDays, shiftHours } from "../lib/dates";

export const dashboard = {
  group: member.input(z.object({ venueId: z.number().nullish() })).handler(async ({ context, input }) => {
    const me = context.me;
    need(me, "dashboard", "view");
    const ids = scopeVenues(me, input.venueId ?? null);
    const safeIds = ids.length ? ids : [-1];
    const t = today();
    // Windows end yesterday: today's POS takings aren't in until close.
    const end = addDays(t, -1);
    const from = addDays(t, -14);
    const vs = (await db.select().from(venues).where(inArray(venues.id, safeIds)));
    const showSales = can(me, "sales", "view");
    const showWages = can(me, "wages", "view");

    /* Sales */
    let sales: null | {
      trend: { date: string; [venue: string]: number | string }[];
      byVenue: { venueId: number; week: number; lastWeek: number; covers: number; avgSpend: number }[];
      week: number; lastWeek: number; yesterday: number;
    } = null;
    const salesRows = showSales
      ? await db.select().from(dailySales).where(and(inArray(dailySales.venueId, safeIds), gte(dailySales.date, from), lte(dailySales.date, end)))
      : [];
    if (showSales) {
      const days = Array.from({ length: 14 }, (_, i) => addDays(from, i));
      const trend = days.map((d) => {
        const row: { date: string; [venue: string]: number | string } = { date: d };
        for (const v of vs) row[v.shortName] = salesRows.find((s) => s.venueId === v.id && s.date === d)?.revenue ?? 0;
        return row;
      });
      const wk = addDays(t, -7);
      const inRange = (a: string, b: string) => salesRows.filter((s) => s.date >= a && s.date <= b);
      const byVenue = vs.map((v) => {
        const cur = inRange(wk, end).filter((s) => s.venueId === v.id);
        const prev = inRange(addDays(wk, -7), addDays(end, -7)).filter((s) => s.venueId === v.id);
        const week = cur.reduce((a, s) => a + s.revenue, 0);
        const covers = cur.reduce((a, s) => a + s.covers, 0);
        return { venueId: v.id, week, lastWeek: prev.reduce((a, s) => a + s.revenue, 0), covers, avgSpend: covers ? week / covers : 0 };
      });
      sales = {
        trend, byVenue,
        week: byVenue.reduce((a, v) => a + v.week, 0),
        lastWeek: byVenue.reduce((a, v) => a + v.lastWeek, 0),
        yesterday: salesRows.filter((s) => s.date === addDays(t, -1)).reduce((a, s) => a + s.revenue, 0),
      };
    }

    /* Labour */
    const wkShifts = await db
      .select({ s: shifts, rate: profiles.hourlyRate, name: user.name, position: profiles.position, avatarColor: profiles.avatarColor })
      .from(shifts).innerJoin(profiles, eq(profiles.userId, shifts.userId)).innerJoin(user, eq(user.id, shifts.userId))
      .where(and(inArray(shifts.venueId, safeIds), gte(shifts.date, addDays(t, -7)), lte(shifts.date, end)));
    let labour: null | { cost: number; pct: number; byVenue: { venueId: number; cost: number; pct: number; target: number }[] } = null;
    if (showWages) {
      const byVenue = vs.map((v) => {
        const cost = wkShifts.filter((x) => x.s.venueId === v.id).reduce((a, x) => a + shiftHours(x.s.start, x.s.end, x.s.breakMins) * (x.rate ?? 0), 0);
        const rev = sales?.byVenue.find((b) => b.venueId === v.id)?.week ?? 0;
        return { venueId: v.id, cost, pct: rev ? (cost / rev) * 100 : 0, target: v.labourTarget };
      });
      const cost = byVenue.reduce((a, v) => a + v.cost, 0);
      labour = { cost, pct: sales?.week ? (cost / sales.week) * 100 : 0, byVenue };
    }

    /* On shift today */
    const todayShifts = await db
      .select({ s: shifts, name: user.name, position: profiles.position, avatarColor: profiles.avatarColor })
      .from(shifts).innerJoin(profiles, eq(profiles.userId, shifts.userId)).innerJoin(user, eq(user.id, shifts.userId))
      .where(and(inArray(shifts.venueId, safeIds), eq(shifts.date, t), eq(shifts.published, true)));

    /* Stock */
    const low = can(me, "inventory", "view")
      ? (await db.select().from(stockLevels).innerJoin(inventoryItems, eq(inventoryItems.id, stockLevels.itemId)).where(inArray(stockLevels.venueId, safeIds)))
          .filter((l) => l.inventory_items.active && l.stock_levels.par > 0 && l.stock_levels.onHand < l.stock_levels.par)
          .map((l) => ({ venueId: l.stock_levels.venueId, name: l.inventory_items.name, onHand: l.stock_levels.onHand, par: l.stock_levels.par, unit: l.inventory_items.unit }))
      : null;

    /* Events */
    const showContact = can(me, "events", "edit");
    const upcoming = can(me, "events", "view")
      ? (await db.select().from(events).where(and(inArray(events.venueId, safeIds), gte(events.date, t), lte(events.date, addDays(t, 14)))))
          .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).slice(0, 6)
          .map(({ contactName, contactPhone, value, ...e }) => ({ ...e, value: showContact && showSales ? value : null, contactName: showContact ? contactName : null, contactPhone: showContact ? contactPhone : null }))
      : null;

    /* Compliance */
    let expiring: null | { id: number; name: string; type: string; expiresAt: string | null }[] = null;
    if (can(me, "compliance", "edit")) {
      const uv = await db.select().from(userVenues).where(inArray(userVenues.venueId, safeIds));
      const uids = [...new Set(uv.map((u) => u.userId))];
      const certs = uids.length ? await db.select({ c: certifications, name: user.name }).from(certifications).innerJoin(user, eq(user.id, certifications.userId)).where(inArray(certifications.userId, uids)) : [];
      expiring = certs.filter((c) => c.c.expiresAt && c.c.expiresAt <= addDays(t, 45))
        .map((c) => ({ id: c.c.id, name: c.name, type: c.c.type, expiresAt: c.c.expiresAt }))
        .sort((a, b) => (a.expiresAt ?? "").localeCompare(b.expiresAt ?? ""));
    }

    /* Journey reviews */
    let awaiting = 0;
    if (me.role !== "staff" && can(me, "onboarding", "view")) {
      const uv = await db.select().from(userVenues).where(inArray(userVenues.venueId, safeIds));
      const ob = await db.select({ userId: onboardingAssignments.userId }).from(onboardingAssignments)
        .innerJoin(profiles, eq(profiles.userId, onboardingAssignments.userId))
        .where(and(eq(onboardingAssignments.status, "awaiting_approval"), eq(profiles.active, true), me.role === "admin" ? undefined : inArray(profiles.role, ["staff", "manager"])));
      awaiting = ob.filter((o) => o.userId !== me.id && (me.role === "admin" && input.venueId == null || uv.some((u) => u.userId === o.userId))).length;
    }

    /* Leave awaiting approval */
    let leavePending = 0;
    if (can(me, "leave", "edit")) {
      const lp = await db.select({ userId: leaveRequests.userId }).from(leaveRequests).where(and(eq(leaveRequests.status, "pending"), inArray(leaveRequests.venueId, safeIds)));
      leavePending = lp.filter((r) => r.userId !== me.id || me.role === "admin").length;
    }

    /* Checklists today */
    const cls = (await db.select().from(checklists).where(eq(checklists.active, true))).filter((c) => !c.venueId || ids.includes(c.venueId));
    const runs = await db.select().from(checklistRuns).where(and(eq(checklistRuns.date, t), inArray(checklistRuns.venueId, safeIds)));
    const checklistDue = cls.length * 1;
    const checklistDone = runs.filter((r) => r.status === "submitted").length;

    /* Personal */
    const myShifts = (await db.select().from(shifts).where(and(eq(shifts.userId, me.id), eq(shifts.published, true), gte(shifts.date, t), lte(shifts.date, addDays(t, 13)))))
      .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).slice(0, 5);
    const assigned = await db.select({ id: courses.id, audience: courses.audience }).from(courseAssignments)
      .innerJoin(courses, eq(courseAssignments.courseId, courses.id)).where(eq(courseAssignments.userId, me.id));
    const aIds = assigned.filter((a) => canSeeCourseAudience(me.role, a.audience)).map((a) => a.id);
    const mods = aIds.length ? await db.select().from(courseModules).where(inArray(courseModules.courseId, aIds)) : [];
    const comp = await db.select().from(moduleCompletions).where(eq(moduleCompletions.userId, me.id));
    const training = { assigned: aIds.length, modules: mods.length, done: mods.filter((m) => comp.some((c) => c.moduleId === m.id)).length };
    const news = (await db.select().from(announcements).orderBy(desc(announcements.createdAt)).limit(10))
      .filter((a) => !a.venueId || ids.includes(a.venueId)).slice(0, 3);

    return {
      today: t,
      venues: vs,
      sales,
      labour,
      onShift: todayShifts.map((x) => ({ id: x.s.id, venueId: x.s.venueId, name: x.name, position: x.position, avatarColor: x.avatarColor, start: x.s.start, end: x.s.end, station: x.s.station })),
      lowStock: low,
      events: upcoming,
      expiring,
      currentComplaints: canManageComplaints(me) ? await currentComplaints(ids) : null,
      awaiting,
      leavePending,
      checklists: { due: checklistDue, done: checklistDone },
      myShifts,
      training,
      news,
    };
  }),
};
