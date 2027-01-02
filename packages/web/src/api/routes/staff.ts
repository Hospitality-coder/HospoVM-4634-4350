import { matchesTeam, profileTeam } from "../../shared/teams";
import { teamViewsEnabled } from "../lib/team-views";
import { canSeeCourseAudience } from "../../shared/training-audience";
import { journeyState } from "../lib/onboarding";
import { z } from "zod";
import { publicEmail } from "../../shared/identity";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { member } from "../middleware/auth";
import { db } from "../database";
import { profileColumns } from "../lib/profile-columns";
import {
  user, profiles, userVenues, milestones, staffMilestones, certifications, courseAssignments, courses,
  courseModules, moduleCompletions, onboardingAssignments, onboardingJourneys, onboardingHistory, onboardingStageAttempts,
} from "../database/schema";
import { need, can, scopeVenues, type Me } from "../lib/permissions";
import { today, addDays } from "../lib/dates";

async function assertCanSee(me: Me, userId: string) {
  if (userId === me.id) return;
  need(me, "staff", "view");
  if (me.role === "admin") return;
  const uv = await db.select().from(userVenues).where(eq(userVenues.userId, userId));
  if (!uv.some((v) => me.venueIds.includes(v.venueId))) throw new ORPCError("FORBIDDEN", { message: "Not in your venues." });
}

async function trainingSummary(userIds: string[], viewer: Me, roles: Map<string, string>) {
  if (!userIds.length) return new Map<string, { assigned: number; completed: number }>();
  const assigns = await db.select({ userId: courseAssignments.userId, courseId: courses.id, audience: courses.audience })
    .from(courseAssignments).innerJoin(courses, eq(courses.id, courseAssignments.courseId)).where(inArray(courseAssignments.userId, userIds));
  const mods = await db.select({ id: courseModules.id, courseId: courseModules.courseId }).from(courseModules);
  const done = await db.select().from(moduleCompletions).where(inArray(moduleCompletions.userId, userIds));
  const out = new Map<string, { assigned: number; completed: number }>();
  for (const id of userIds) {
    const mine = assigns.filter((a) => a.userId === id && canSeeCourseAudience(viewer.role, a.audience) && canSeeCourseAudience(roles.get(id) ?? "staff", a.audience));
    let completed = 0;
    for (const a of mine) {
      const cm = mods.filter((m) => m.courseId === a.courseId);
      if (cm.length && cm.every((m) => done.some((d) => d.userId === id && d.moduleId === m.id))) completed++;
    }
    out.set(id, { assigned: mine.length, completed });
  }
  return out;
}

export const staff = {
  list: member.input(z.object({ venueId: z.number().nullish() })).handler(async ({ context, input }) => {
    const me = context.me;
    need(me, "staff", "view");
    const venueIds = scopeVenues(me, input.venueId);
    const uv = await db.select().from(userVenues).where(inArray(userVenues.venueId, venueIds.length ? venueIds : [-1]));
    const ids = [...new Set(uv.map((v) => v.userId))];
    if (!ids.length) return [];
    const rows = await db.select({ user, profiles: profileColumns }).from(user).innerJoin(profiles, eq(profiles.userId, user.id)).where(inArray(user.id, ids));
    const ms = await db.select().from(milestones);
    const sm = await db.select().from(staffMilestones).where(inArray(staffMilestones.userId, ids));
    const certs = await db.select().from(certifications).where(inArray(certifications.userId, ids));
    const tr = await trainingSummary(ids, me, new Map(rows.map((r) => [r.user.id, r.profiles.role])));
    const ob = await db.select().from(onboardingAssignments).where(inArray(onboardingAssignments.userId, ids));
    const soon = addDays(today(), 30);
    const showPay = can(me, "wages", "view");
    return rows
      .filter((r) => r.profiles.active && (!teamViewsEnabled() || me.role !== "staff" || me.team === "Both" || matchesTeam(profileTeam(r.profiles.team, r.profiles.department), me.team)))
      .map(({ user: u, profiles: p }) => {
        const relevant = ms.filter((m) => !m.department || m.department === p.department);
        const done = sm.filter((s) => s.userId === u.id && s.status === "completed" && relevant.some((m) => m.id === s.milestoneId)).length;
        const myCerts = certs.filter((c) => c.userId === u.id);
        return {
          id: u.id, name: u.name, email: publicEmail(u.email), role: p.role, position: p.position, department: p.department, team: profileTeam(p.team, p.department),
          avatarColor: p.avatarColor, employmentType: p.employmentType, startDate: p.startDate,
          hourlyRate: showPay ? p.hourlyRate : null,
          venueIds: uv.filter((v) => v.userId === u.id).map((v) => v.venueId),
          progress: { done, total: relevant.length },
          training: tr.get(u.id) ?? { assigned: 0, completed: 0 },
          certs: { total: myCerts.length, expiring: myCerts.filter((c) => c.expiresAt && c.expiresAt <= soon).length },
          onboarding: ob.find((o) => o.userId === u.id)?.status ?? null,
        };
      });
  }),

  get: member.input(z.object({ id: z.string() })).handler(async ({ context, input }) => {
    const me = context.me;
    const id = input.id === "me" ? me.id : input.id;
    await assertCanSee(me, id);
    const [row] = await db.select({ user, profiles: profileColumns }).from(user).innerJoin(profiles, eq(profiles.userId, user.id)).where(eq(user.id, id));
    if (!row) throw new ORPCError("NOT_FOUND");
    const p = row.profiles;
    const certs = await db.select().from(certifications).where(eq(certifications.userId, id));
    const uv = await db.select().from(userVenues).where(eq(userVenues.userId, id));
    const assigns = await db.select().from(courseAssignments).innerJoin(courses, eq(courses.id, courseAssignments.courseId)).where(eq(courseAssignments.userId, id));
    const mods = await db.select().from(courseModules);
    const done = await db.select().from(moduleCompletions).where(eq(moduleCompletions.userId, id));
    const [ob] = await db.select().from(onboardingAssignments).where(eq(onboardingAssignments.userId, id));
    const completedModules = new Map(done.map((d) => [d.moduleId, d.completedAt]));
    const relevantCourseIds = [...new Set(mods.filter((m) => completedModules.has(m.id)).map((m) => m.courseId))];
    const completionCourses = relevantCourseIds.length ? await db.select().from(courses).where(inArray(courses.id, relevantCourseIds)) : [];
    const visibleCourse = (c: typeof courses.$inferSelect) => canSeeCourseAudience(me.role, c.audience) && canSeeCourseAudience(p.role, c.audience);
    const completedCourses = completionCourses.filter((c) => visibleCourse(c) && (c.published || assigns.some((a) => a.courses.id === c.id) || (can(me, "training", "edit") && (c.venueId == null || me.venueIds.includes(c.venueId))))).flatMap((c) => {
      const cm = mods.filter((m) => m.courseId === c.id);
      if (!cm.length || !cm.every((m) => completedModules.has(m.id))) return [];
      const latest = Math.max(0, ...cm.map((m) => completedModules.get(m.id)?.getTime() ?? 0));
      return [{ id: c.id, title: c.title, completedAt: latest ? new Date(latest) : null }];
    }).sort((a, b) => (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0) || a.title.localeCompare(b.title));
    const [history, attempts] = await Promise.all([
      db.select({ id: onboardingHistory.journeyId, title: onboardingJourneys.name, stage: onboardingHistory.stageOrder, approvedAt: onboardingHistory.approvedAt })
        .from(onboardingHistory).innerJoin(onboardingJourneys, eq(onboardingJourneys.id, onboardingHistory.journeyId)).where(and(eq(onboardingHistory.userId, id), isNotNull(onboardingHistory.approvedAt))),
      db.select({ id: onboardingStageAttempts.journeyId, title: onboardingStageAttempts.name, stage: onboardingStageAttempts.stageOrder, approvedAt: onboardingStageAttempts.approvedAt })
        .from(onboardingStageAttempts).where(and(eq(onboardingStageAttempts.userId, id), isNotNull(onboardingStageAttempts.approvedAt))),
    ]);
    let onboarding = null;
    if (ob) {
      const [j] = await db.select().from(onboardingJourneys).where(eq(onboardingJourneys.id, ob.journeyId));
      const steps = await journeyState(id, ob.journeyId);
      onboarding = { status: ob.status, journey: j?.name, total: steps.length, done: steps.filter((s) => s.progress?.status === "done").length };
      if (ob.status === "approved" && j) history.push({ id: j.id, title: j.name, stage: ob.stageOrder, approvedAt: ob.approvedAt });
    }
    const latestApprovals = new Map<number, (typeof history)[number]>();
    for (const approval of [...history, ...attempts]) {
      const prior = latestApprovals.get(approval.id);
      if (!prior || (approval.approvedAt?.getTime() ?? 0) > (prior.approvedAt?.getTime() ?? 0)) latestApprovals.set(approval.id, approval);
    }
    const completedJourneys = [...latestApprovals.values()].sort((a, b) => (b.approvedAt?.getTime() ?? 0) - (a.approvedAt?.getTime() ?? 0) || a.title.localeCompare(b.title));
    return {
      id, name: row.user.name, email: publicEmail(row.user.email), role: p.role, position: p.position, department: p.department,
      employmentType: p.employmentType, startDate: p.startDate, avatarColor: p.avatarColor,
      hourlyRate: can(me, "wages", "view") ? p.hourlyRate : null,
      venueIds: uv.map((v) => v.venueId),
      isSelf: id === me.id,
      canEdit: id !== me.id && can(me, "staff", "edit"),
      completedCourses,
      completedJourneys,
      certifications: certs,
      courses: assigns.filter(({ courses: c }) => visibleCourse(c)).map(({ courses: c, course_assignments: a }) => {
        const cm = mods.filter((m) => m.courseId === c.id);
        const d = cm.filter((m) => done.some((x) => x.moduleId === m.id)).length;
        return { id: c.id, title: c.title, color: c.color, dueDate: a.dueDate, done: d, total: cm.length };
      }),
      onboarding,
    };
  }),

  updateMilestone: member
    .input(z.object({ userId: z.string(), milestoneId: z.number(), status: z.enum(["not_started", "in_progress", "completed"]), progress: z.number().min(0).max(100).optional(), note: z.string().nullish() }))
    .handler(async ({ context, input }) => {
      need(context.me, "staff", "edit");
      await assertCanSee(context.me, input.userId);
      if (input.status === "not_started") {
        await db.delete(staffMilestones).where(and(eq(staffMilestones.userId, input.userId), eq(staffMilestones.milestoneId, input.milestoneId)));
        return { ok: true };
      }
      const progress = input.status === "completed" ? 100 : (input.progress ?? 50);
      await db
        .insert(staffMilestones)
        .values({ userId: input.userId, milestoneId: input.milestoneId, status: input.status, progress, note: input.note ?? null, signedOffBy: context.me.id })
        .onConflictDoUpdate({
          target: [staffMilestones.userId, staffMilestones.milestoneId],
          set: { status: input.status, progress, note: input.note ?? null, signedOffBy: context.me.id, updatedAt: new Date() },
        });
      return { ok: true };
    }),

  updateProfile: member
    .input(z.object({ id: z.string(), position: z.string(), department: z.string(), employmentType: z.string(), hourlyRate: z.number().min(0).nullish() }))
    .handler(async ({ context, input }) => {
      need(context.me, "staff", "edit");
      await assertCanSee(context.me, input.id);
      const set: Record<string, unknown> = { position: input.position, department: input.department, employmentType: input.employmentType };
      if (input.hourlyRate !== undefined && can(context.me, "wages", "edit")) set.hourlyRate = input.hourlyRate;
      await db.update(profiles).set(set).where(eq(profiles.userId, input.id));
      return { ok: true };
    }),

  milestones: member.handler(async ({ context }) => {
    need(context.me, "staff", "view");
    return (await db.select().from(milestones)).sort((a, b) => a.sortOrder - b.sortOrder);
  }),

  saveMilestone: member
    .input(z.object({ id: z.number().optional(), title: z.string().min(1), description: z.string().nullish(), stage: z.string().min(1), department: z.string().nullish(), sortOrder: z.number(), icon: z.string() }))
    .handler(async ({ context, input }) => {
      need(context.me, "staff", "edit");
      const { id, ...rest } = input;
      if (id) await db.update(milestones).set(rest).where(eq(milestones.id, id));
      else await db.insert(milestones).values(rest);
      return { ok: true };
    }),

  deleteMilestone: member.input(z.object({ id: z.number() })).handler(async ({ context, input }) => {
    need(context.me, "staff", "edit");
    await db.delete(milestones).where(eq(milestones.id, input.id));
    return { ok: true };
  }),
};
