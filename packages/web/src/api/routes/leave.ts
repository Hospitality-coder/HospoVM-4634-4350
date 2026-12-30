import { profileTeam } from "../../shared/teams";
import { z } from "zod";
import { and, eq, gte, inArray, lte, or } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { member } from "../middleware/auth";
import { db } from "../database";
import { leaveRequests as lr, permissions, profiles, shifts, user, userVenues, venues } from "../database/schema";
import { can, need, scopeVenues, getRoleDefaults, getModulesEnabled, type Me } from "../lib/permissions";
import { sendPush } from "../lib/push";
import { addDays, today } from "../lib/dates";
import { DEFAULT_ROLE_LEVELS, type Level, type Role } from "../../shared/modules";
import { isHalfDayLeave, LEAVE_TYPE_VALUES, leaveDays, leaveTypeLabel } from "../../shared/leave";
import { validTakingsDate } from "../../shared/takings";

const DATE = z.string().regex(/^\d{4}-\d\d-\d\d$/);

const requestZ = z
  .object({
    venueId: z.number(),
    type: z.enum(LEAVE_TYPE_VALUES),
    label: z.string().trim().max(60).nullish(),
    startDate: DATE,
    endDate: DATE,
    reason: z.string().trim().min(1, "Add a reason for the request.").max(1000),
    /** Approvers only: the staff member the request is for (defaults to the caller). */
    userId: z.string().nullish(),
    /** Approvers only, when adding for someone else: record it as already approved. */
    approveNow: z.boolean().nullish(),
  })
  .refine((v) => v.endDate >= v.startDate, { message: "End date can't be before the start date.", path: ["endDate"] })
  .refine((v) => !isHalfDayLeave(v.type) || (v.startDate === v.endDate && validTakingsDate(v.startDate)), { message: "Lunch off and Dinner off must be on one valid date.", path: ["startDate"] })
  .refine((v) => v.type !== "other" || !!v.label, { message: "Give your leave type a name.", path: ["label"] })
  .refine((v) => leaveDays(v.startDate, v.endDate) <= 366, { message: "A single request can cover at most a year.", path: ["endDate"] });

type Row = typeof lr.$inferSelect;

const canViewTeam = (me: Me) => me.role !== "staff" && can(me, "leave", "view");
const isApprover = (me: Me) => canViewTeam(me) && can(me, "leave", "edit");
function needApprover(me: Me) {
  if (!isApprover(me)) throw new ORPCError("FORBIDDEN", { message: "Only managers with Edit access can manage team leave." });
}
const first = (name: string) => name.split(" ")[0];
const fmt = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
const span = (a: string, b: string) => (a === b ? fmt(a) : `${fmt(a)} – ${fmt(b)}`);

/** Users who may approve leave at a venue (admins + anyone with leave "edit" there), excluding `except`. */
async function approversFor(venueId: number, except: string) {
  const [defaults, enabled] = await Promise.all([getRoleDefaults(), getModulesEnabled()]);
  if (enabled.leave === false) return [];
  const atVenue = await db.select({ userId: userVenues.userId }).from(userVenues).where(eq(userVenues.venueId, venueId));
  const ids = [...new Set(atVenue.map((r) => r.userId))];
  const people = await db
    .select({ userId: profiles.userId, role: profiles.role })
    .from(profiles)
    .where(and(eq(profiles.active, true), ids.length ? or(eq(profiles.role, "admin"), inArray(profiles.userId, ids)) : eq(profiles.role, "admin")));
  const ov = await db.select().from(permissions).where(eq(permissions.module, "leave"));
  const ovMap = new Map(ov.map((o) => [o.userId, o.level as Level]));
  return people
    .filter((p) => {
      if (p.userId === except) return false;
      if (p.role === "admin") return true;
      if (p.role !== "manager") return false;
      const role = p.role as Exclude<Role, "admin">;
      const lvl = ovMap.get(p.userId) ?? defaults[role]?.leave ?? DEFAULT_ROLE_LEVELS[role]?.leave ?? "none";
      return lvl === "edit";
    })
    .map((p) => p.userId);
}

/** Shapes rows for the client, adding names, day counts, permissions and roster clashes. */
async function present(me: Me, rows: Row[]) {
  if (!rows.length) return [];
  const uids = [...new Set(rows.flatMap((r) => [r.userId, r.decidedBy, r.createdBy].filter((x): x is string => !!x)))];
  const people = await db
    .select({ id: user.id, name: user.name, avatarColor: profiles.avatarColor, position: profiles.position, department: profiles.department, team: profiles.team })
    .from(user)
    .innerJoin(profiles, eq(profiles.userId, user.id))
    .where(inArray(user.id, uids));
  const pm = new Map(people.map((p) => [p.id, p]));
  const approver = isApprover(me);

  // Shifts that fall inside open requests — lets a manager see what needs covering.
  const clash = new Map<number, number>();
  const open = rows.filter((r) => approver && (r.status === "pending" || r.status === "approved"));
  if (open.length) {
    const lo = open.reduce((a, r) => (r.startDate < a ? r.startDate : a), open[0].startDate);
    const hi = open.reduce((a, r) => (r.endDate > a ? r.endDate : a), open[0].endDate);
    const sh = await db
      .select({ userId: shifts.userId, date: shifts.date })
      .from(shifts)
      .where(and(inArray(shifts.userId, [...new Set(open.map((r) => r.userId))]), gte(shifts.date, lo), lte(shifts.date, hi)));
    for (const r of open) clash.set(r.id, sh.filter((s) => s.userId === r.userId && s.date >= r.startDate && s.date <= r.endDate).length);
  }

  const t = today();
  return rows
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id - b.id)
    .map((r) => {
      const p = pm.get(r.userId);
      const mine = r.userId === me.id;
      // Approvers can tidy up requests at their venues, e.g. ones they added for staff.
      const manage = mine || (approver && me.venueIds.includes(r.venueId));
      const addedBy = r.createdBy && r.createdBy !== r.userId ? r.createdBy : null;
      return {
        id: r.id,
        userId: r.userId,
        name: p?.name ?? "Former staff",
        avatarColor: p?.avatarColor ?? "#B8924A",
        position: p?.position ?? "",
        team: profileTeam(p?.team, p?.department),
        venueId: r.venueId,
        type: r.type,
        label: r.label,
        typeLabel: leaveTypeLabel(r.type, r.label),
        startDate: r.startDate,
        endDate: r.endDate,
        days: leaveDays(r.startDate, r.endDate, r.type),
        reason: manage ? r.reason : "",
        status: r.status as "pending" | "approved" | "declined" | "cancelled",
        decidedBy: r.decidedBy ? (pm.get(r.decidedBy)?.name ?? "A manager") : null,
        decidedAt: r.decidedAt,
        decisionNote: manage ? r.decisionNote : null,
        createdAt: r.createdAt,
        addedBy: manage && addedBy ? (addedBy === me.id ? "you" : (pm.get(addedBy)?.name ?? "A manager")) : null,
        mine,
        canEdit: manage && r.status === "pending",
        canCancel: manage && (r.status === "pending" || (r.status === "approved" && r.endDate >= t)),
        canDecide: approver && r.status === "pending" && (!mine || me.role === "admin") && me.venueIds.includes(r.venueId),
        shifts: clash.get(r.id) ?? null,
      };
    });
}

/** View-only managers see pending/approved team leave, without reasons or decision notes. */
function visible(me: Me, venueId: number | null | undefined) {
  if (!canViewTeam(me)) return eq(lr.userId, me.id);
  const ids = scopeVenues(me, venueId ?? null);
  const team = and(inArray(lr.venueId, ids.length ? ids : [-1]), isApprover(me) ? undefined : inArray(lr.status, ["pending", "approved"]));
  return or(team, eq(lr.userId, me.id));
}

/** Checks the caller may act on someone else's request (approver at that venue). */
function assertManage(me: Me, r: Row, verb: string) {
  if (r.userId === me.id) return;
  if (!isApprover(me) || !me.venueIds.includes(r.venueId)) {
    throw new ORPCError("FORBIDDEN", { message: `You can only ${verb} your own requests.` });
  }
}

/** The staff member a request is for — must be active and work at the venue. */
async function assertStaffAt(userId: string, venueId: number) {
  const [p] = await db
    .select({ name: user.name, active: profiles.active })
    .from(user)
    .innerJoin(profiles, eq(profiles.userId, user.id))
    .innerJoin(userVenues, and(eq(userVenues.userId, user.id), eq(userVenues.venueId, venueId)))
    .where(eq(user.id, userId));
  if (!p || !p.active) throw new ORPCError("BAD_REQUEST", { message: "That team member doesn't work at this venue." });
  return p.name;
}

async function load(id: number) {
  const [r] = await db.select().from(lr).where(eq(lr.id, id));
  if (!r) throw new ORPCError("NOT_FOUND", { message: "Request not found." });
  return r;
}

export const leave = {
  /** Requests overlapping a date range (calendar). */
  range: member
    .input(z.object({ venueId: z.number().nullish(), from: DATE, to: DATE }))
    .handler(async ({ context, input }) => {
      const me = context.me;
      need(me, "leave", "view");
      const rows = await db
        .select()
        .from(lr)
        .where(and(visible(me, input.venueId), lte(lr.startDate, input.to), gte(lr.endDate, input.from), inArray(lr.status, ["pending", "approved"])));
      return { canApprove: isApprover(me), items: await present(me, rows) };
    }),

  /** Recent and upcoming requests, newest relevant first (list view). */
  list: member.input(z.object({ venueId: z.number().nullish() })).handler(async ({ context, input }) => {
    const me = context.me;
    need(me, "leave", "view");
    const since = addDays(today(), -120);
    const rows = await db.select().from(lr).where(and(visible(me, input.venueId), gte(lr.endDate, since)));
    return { canApprove: isApprover(me), today: today(), items: await present(me, rows) };
  }),

  /** One request (deep links from notifications). */
  get: member.input(z.object({ id: z.number() })).handler(async ({ context, input }) => {
    const me = context.me;
    need(me, "leave", "view");
    const [r] = await db.select().from(lr).where(and(eq(lr.id, input.id), visible(me, null)));
    if (!r) throw new ORPCError("NOT_FOUND", { message: "Request not found." });
    return (await present(me, [r]))[0];
  }),

  /** Pending requests this user can act on (nav badge). */
  pendingCount: member.handler(async ({ context }) => {
    const me = context.me;
    if (!isApprover(me) || !me.venueIds.length) return { count: 0 };
    const rows = await db
      .select({ userId: lr.userId })
      .from(lr)
      .where(and(eq(lr.status, "pending"), inArray(lr.venueId, me.venueIds)));
    return { count: rows.filter((r) => r.userId !== me.id || me.role === "admin").length };
  }),

  /** Active team at a venue — the "Staff member" picker when a manager adds leave for someone. */
  staff: member.input(z.object({ venueId: z.number() })).handler(async ({ context, input }) => {
    const me = context.me;
    needApprover(me);
    scopeVenues(me, input.venueId);
    const rows = await db
      .select({ id: user.id, name: user.name, position: profiles.position })
      .from(user)
      .innerJoin(profiles, eq(profiles.userId, user.id))
      .innerJoin(userVenues, and(eq(userVenues.userId, user.id), eq(userVenues.venueId, input.venueId)))
      .where(eq(profiles.active, true));
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  }),

  create: member.input(requestZ).handler(async ({ context, input }) => {
    const me = context.me;
    need(me, "leave", "view");
    scopeVenues(me, input.venueId);
    const { userId: forId, approveNow, ...fields } = input;
    const target = forId || me.id;
    const onBehalf = target !== me.id;
    let name = me.name;
    if (onBehalf) {
      if (!isApprover(me)) throw new ORPCError("FORBIDDEN", { message: "Only managers can add leave for other people." });
      name = await assertStaffAt(target, input.venueId);
    }
    // Pre-approving is for leave added on someone's behalf (admins may also approve their own).
    const approved = !!approveNow && isApprover(me) && (onBehalf || me.role === "admin");
    const [row] = await db
      .insert(lr)
      .values({
        ...fields,
        label: input.type === "other" ? (input.label ?? null) : null,
        userId: target,
        createdBy: me.id,
        status: approved ? "approved" : "pending",
        ...(approved ? { decidedBy: me.id, decidedAt: new Date() } : {}),
      })
      .returning();
    const [v] = await db.select({ shortName: venues.shortName }).from(venues).where(eq(venues.id, input.venueId));
    const what = leaveTypeLabel(input.type, input.label);
    const when = span(input.startDate, input.endDate);
    const push = (to: string[], title: string, body: string) =>
      sendPush(to, { title, body, url: `/leave?r=${row.id}`, tag: `leave-${row.id}` }).catch((e) => console.error("[leave] push", e));
    if (onBehalf) {
      await push([target], approved ? "Leave approved" : "Leave request added", `${first(me.name)} added ${what.toLowerCase()} for you · ${when}${approved ? " · approved" : " · awaiting approval"}`);
    }
    const others = (await approversFor(input.venueId, me.id)).filter((id) => id !== target);
    await push(
      others,
      approved ? "Leave added" : "Leave request",
      `${name} · ${what} · ${when}${v ? ` · ${v.shortName}` : ""}${onBehalf ? ` · added by ${first(me.name)}${approved ? ", approved" : ""}` : ""}`,
    );
    return { id: row.id, status: row.status };
  }),

  update: member.input(z.object({ id: z.number() }).and(requestZ)).handler(async ({ context, input }) => {
    const me = context.me;
    need(me, "leave", "view");
    const cur = await load(input.id);
    assertManage(me, cur, "edit");
    if (cur.status !== "pending") throw new ORPCError("BAD_REQUEST", { message: "Only pending requests can be edited." });
    scopeVenues(me, input.venueId);
    if (input.venueId !== cur.venueId && cur.userId !== me.id) await assertStaffAt(cur.userId, input.venueId);
    // The person a request is for never changes on edit.
    const { id, userId: _u, approveNow: _a, ...rest } = input;
    await db.update(lr).set({ ...rest, label: rest.type === "other" ? (rest.label ?? null) : null }).where(eq(lr.id, id));
    return { ok: true };
  }),

  cancel: member.input(z.object({ id: z.number() })).handler(async ({ context, input }) => {
    const me = context.me;
    const cur = await load(input.id);
    assertManage(me, cur, "cancel");
    const ok = cur.status === "pending" || (cur.status === "approved" && cur.endDate >= today());
    if (!ok) throw new ORPCError("BAD_REQUEST", { message: "This request can no longer be cancelled." });
    await db.update(lr).set({ status: "cancelled" }).where(eq(lr.id, cur.id));
    const what = `${leaveTypeLabel(cur.type, cur.label).toLowerCase()} · ${span(cur.startDate, cur.endDate)}`;
    const push = (to: string[], body: string) =>
      sendPush(to, { title: "Leave cancelled", body, url: `/leave?r=${cur.id}`, tag: `leave-${cur.id}` }).catch((e) => console.error("[leave] push", e));
    if (cur.userId !== me.id) await push([cur.userId], `${first(me.name)} cancelled your ${what}`);
    if (cur.status === "approved") {
      const [p] = await db.select({ name: user.name }).from(user).where(eq(user.id, cur.userId));
      const to = (await approversFor(cur.venueId, me.id)).filter((id) => id !== cur.userId);
      await push(to, cur.userId === me.id ? `${me.name} cancelled approved ${what}` : `${first(me.name)} cancelled ${p?.name ?? "a team member"}'s approved ${what}`);
    }
    return { ok: true };
  }),

  decide: member
    .input(z.object({ id: z.number(), decision: z.enum(["approved", "declined"]), note: z.string().trim().max(500).nullish() }))
    .handler(async ({ context, input }) => {
      const me = context.me;
      needApprover(me);
      const cur = await load(input.id);
      scopeVenues(me, cur.venueId);
      if (cur.userId === me.id && me.role !== "admin") {
        throw new ORPCError("FORBIDDEN", { message: "Another manager needs to approve your own leave." });
      }
      if (cur.status !== "pending") throw new ORPCError("BAD_REQUEST", { message: `This request is already ${cur.status}.` });
      await db
        .update(lr)
        .set({ status: input.decision, decidedBy: me.id, decidedAt: new Date(), decisionNote: input.note || null })
        .where(eq(lr.id, cur.id));
      await sendPush([cur.userId], {
        title: input.decision === "approved" ? "Leave approved" : "Leave declined",
        body: `${first(me.name)} ${input.decision} your ${leaveTypeLabel(cur.type, cur.label).toLowerCase()} · ${span(cur.startDate, cur.endDate)}${input.note ? ` — ${input.note}` : ""}`,
        url: `/leave?r=${cur.id}`,
        tag: `leave-${cur.id}`,
      }).catch((e) => console.error("[leave] push", e));
      return { ok: true };
    }),
};
