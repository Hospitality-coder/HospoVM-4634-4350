import { profileTeam } from "../../shared/teams";
import { canSeeCourseAudience } from "../../shared/training-audience";
import { z } from "zod";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { member } from "../middleware/auth";
import { db } from "../database";
import {
  onboardingAssignments, onboardingHistory, onboardingStageAttempts, onboardingRetryModules, onboardingJourneys, onboardingSteps, onboardingProgress, user, profiles, userVenues,
  milestones, staffMilestones, courses,
} from "../database/schema";
import { need, needAdmin, type Me } from "../lib/permissions";
import { journeyAccess, journeyState, latestStageRetry, refreshAssignment } from "../lib/onboarding";
import { correctJourneyAnswers, matchesJourneyAnswer } from "../../shared/journey-step";
import { journeyFileId, viewJourneyFile } from "../lib/journey-files";
import { publicEmail } from "../../shared/identity";
import { journeyPosition, matchingJourneyStages } from "../../shared/journey-position";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Store = Tx | typeof db;
type Assignment = typeof onboardingAssignments.$inferSelect;
const currentFor = (userId: string) => eq(onboardingAssignments.userId, userId);
const currentStage = (userId: string, journeyId: number) => and(currentFor(userId), eq(onboardingAssignments.journeyId, journeyId));
const target = z.object({ userId: z.string(), journeyId: z.number().int().positive() });
const staleStage = () => new ORPCError("CONFLICT", { message: "The current journey changed. Reopen the review and try again." });

async function nextJourney(store: Store, userId: string, current?: Assignment) {
  if (current && current.status !== "approved") return null;
  const [p] = await store.select({ active: profiles.active, primaryVenueId: profiles.primaryVenueId, role: profiles.role, position: profiles.position }).from(profiles).where(eq(profiles.userId, userId));
  if (!p?.active) return null;
  const [all, history] = await Promise.all([
    store.select().from(onboardingJourneys).where(eq(onboardingJourneys.active, true)),
    store.select({ journeyId: onboardingHistory.journeyId }).from(onboardingHistory).where(and(eq(onboardingHistory.userId, userId), isNotNull(onboardingHistory.approvedAt))),
  ]);
  const stages = matchingJourneyStages(all, p.primaryVenueId, journeyPosition(p.role, p.position));
  // After a backward placement, a shared fallback must not repeat an approved stage in this path.
  const approvedStages = new Set(stages.filter((j) => history.some((h) => h.journeyId === j.id)).map((j) => j.stageOrder));
  const next = current ? stages.find((j) => j.stageOrder > current.stageOrder && j.id !== current.journeyId && !approvedStages.has(j.stageOrder)) : stages.find((j) => j.stageOrder === 1);
  if (!next || !(await store.$count(onboardingSteps, eq(onboardingSteps.journeyId, next.id)))) return null;
  return { id: next.id, name: next.name, stageOrder: next.stageOrder };
}

function needStageEditor(me: Me) {
  if (me.role === "admin") return;
  if (me.role !== "manager") throw new ORPCError("FORBIDDEN");
  need(me, "onboarding", "edit");
}

function scopedStaff(store: Store, me: Me) {
  return and(eq(profiles.role, "staff"), eq(profiles.active, true), me.role === "admin" ? undefined : inArray(profiles.userId,
    store.select({ id: userVenues.userId }).from(userVenues).where(inArray(userVenues.venueId, me.venueIds)),
  ));
}

async function editableStages(store: Store, me: Me, userId: string) {
  const [p] = await store.select({ venueId: profiles.primaryVenueId, position: profiles.position }).from(profiles)
    .where(and(eq(profiles.userId, userId), scopedStaff(store, me)));
  if (!p) throw new ORPCError("NOT_FOUND", { message: "Active staff account not found in your scope." });
  const ready = store.selectDistinct({ id: onboardingSteps.journeyId }).from(onboardingSteps);
  const stages = matchingJourneyStages(await store.select({
    id: onboardingJourneys.id, name: onboardingJourneys.name, stageOrder: onboardingJourneys.stageOrder,
    venueId: onboardingJourneys.venueId, position: onboardingJourneys.position,
  }).from(onboardingJourneys).where(and(eq(onboardingJourneys.active, true), inArray(onboardingJourneys.id, ready))), p.venueId, journeyPosition("staff", p.position));
  // Only the most specific eligible template in each stage belongs in this person's picker.
  return stages.filter((stage, i) => stage.stageOrder > 0 && (i === 0 || stage.stageOrder !== stages[i - 1].stageOrder))
    .map(({ id, name, stageOrder }) => ({ id, name, stageOrder }));
}

/** Preserve both completed and paused placements; a stage lives in either the active row or history. */
async function placeStage(tx: Tx, userId: string, next: { id: number; stageOrder: number }, current?: Assignment) {
  const historyKey = and(eq(onboardingHistory.userId, userId), eq(onboardingHistory.journeyId, next.id));
  const [prior] = await tx.select().from(onboardingHistory).where(historyKey);
  if (current) {
    const { status: _status, ...snapshot } = current;
    await tx.insert(onboardingHistory).values(snapshot).onConflictDoUpdate({
      target: [onboardingHistory.userId, onboardingHistory.journeyId], set: snapshot,
    });
  }
  const backward = !!current && next.stageOrder < current.stageOrder;
  if (backward) {
    const [template] = await tx.select({ name: onboardingJourneys.name }).from(onboardingJourneys).where(eq(onboardingJourneys.id, next.id));
    const { state } = await journeyAccess(userId, next.id, tx);
    await tx.insert(onboardingStageAttempts).values({
      id: crypto.randomUUID(), userId, journeyId: next.id, stageOrder: next.stageOrder, name: template.name,
      startedAt: prior?.startedAt ?? null, approvedBy: prior?.approvedBy ?? null, approvedAt: prior?.approvedAt ?? null,
      note: prior?.note ?? null, restartedAt: new Date(),
      stepSnapshot: state.map(({ step, status, progress, courseProgress }) => ({
        id: step.id, title: step.title, status, score: progress?.score ?? null, signature: progress?.signature ?? null,
        reviewerNote: progress?.reviewerNote ?? null, completedAt: progress?.completedAt?.getTime() ?? null,
        modulesDone: courseProgress?.done, modulesTotal: courseProgress?.total,
      })),
    });
    const selectedSteps = tx.select({ id: onboardingSteps.id }).from(onboardingSteps).where(eq(onboardingSteps.journeyId, next.id));
    await tx.delete(onboardingProgress).where(and(eq(onboardingProgress.userId, userId), inArray(onboardingProgress.stepId, selectedSteps)));
  }
  const restored = backward ? undefined : prior;
  const stage = {
    journeyId: next.id, stageOrder: next.stageOrder, isOnboarding: next.stageOrder === 1,
    status: restored?.approvedAt != null ? "approved" : "in_progress",
    approvedBy: restored?.approvedBy ?? null, approvedAt: restored?.approvedAt ?? null,
    note: restored?.note ?? null, startedAt: restored ? restored.startedAt : new Date(),
  };
  if (current) await tx.update(onboardingAssignments).set(stage).where(currentStage(userId, current.journeyId));
  else await tx.insert(onboardingAssignments).values({ userId, ...stage });
  if (prior) await tx.delete(onboardingHistory).where(historyKey);
  return !!prior;
}

async function assertManages(me: Me, userId: string, level: "view" | "edit" = "view") {
  need(me, "onboarding", level);
  if (me.role === "staff" || me.id === userId) throw new ORPCError("FORBIDDEN");
  if (me.role === "admin") return;
  const [p] = await db.select({ role: profiles.role }).from(profiles).where(eq(profiles.userId, userId));
  if (!p || p.role === "admin") throw new ORPCError("FORBIDDEN");
  const uv = await db.select().from(userVenues).where(eq(userVenues.userId, userId));
  if (!uv.some((v) => me.venueIds.includes(v.venueId))) throw new ORPCError("FORBIDDEN", { message: "Not in your venues." });
}

function publicStep(s: typeof onboardingSteps.$inferSelect) {
  return { ...s, quiz: s.quiz?.map((q) => ({ q: q.q, options: q.options, answer: -1, multiple: correctJourneyAnswers(q).length > 1 })) ?? null };
}

export const onboarding = {
  mine: member.handler(async ({ context }) => {
    await refreshAssignment(context.me.id);
    const [fresh] = await db.select().from(onboardingAssignments).where(eq(onboardingAssignments.userId, context.me.id));
    if (!fresh) return null;
    const [j] = await db.select().from(onboardingJourneys).where(eq(onboardingJourneys.id, fresh.journeyId));
    const state = await journeyState(context.me.id, fresh.journeyId);
    const courseList = await db.select({ id: courses.id, title: courses.title }).from(courses);
    let approver: string | null = null;
    if (fresh.approvedBy) {
      const rows = await db.select({ name: user.name }).from(user).where(eq(user.id, fresh.approvedBy));
      approver = rows[0]?.name ?? null;
    }
    return {
      journey: j, isOnboarding: fresh.isOnboarding, stageOrder: fresh.stageOrder, status: fresh.status, note: fresh.note, approvedAt: fresh.approvedAt, approver, startedAt: fresh.startedAt,
      steps: state.map((s) => ({
        ...publicStep(s.step), status: s.status, score: s.progress?.score ?? null,
        signature: s.progress?.signature ?? null, reviewerNote: s.progress?.reviewerNote ?? null,
        completedAt: s.progress?.completedAt ?? null, courseProgress: s.courseProgress,
        courseTitle: courseList.find((c) => c.id === s.step.courseId)?.title ?? null,
      })),
    };
  }),

  resourceView: member.input(z.object({ stepId: z.number().int().positive(), fileId: journeyFileId })).handler(async ({ context, input }) => {
    const me = context.me;
    const [step] = await db.select().from(onboardingSteps).where(eq(onboardingSteps.id, input.stepId));
    const file = step?.links.find((l) => "kind" in l && l.id === input.fileId);
    if (!file || !("kind" in file)) throw new ORPCError("NOT_FOUND");
    if (me.role !== "admin") {
      if (!(await db.$count(onboardingAssignments, currentStage(me.id, step.journeyId)))) throw new ORPCError("NOT_FOUND");
      if (step.courseId != null) {
        const [course] = await db.select({ audience: courses.audience }).from(courses).where(eq(courses.id, step.courseId));
        if (course && !canSeeCourseAudience(me.role, course.audience)) throw new ORPCError("NOT_FOUND");
      }
    }
    return { url: await viewJourneyFile(file) };
  }),

  completeStep: member
    .input(z.object({ stepId: z.number(), stageStartedAt: z.number().int().nullable().optional(), answers: z.array(z.union([z.number().int(), z.array(z.number().int())])).optional(), signature: z.string().optional() }))
    .handler(async ({ context, input }) => {
      const me = context.me;
      const result = await db.transaction(async (tx) => {
        const [a] = await tx.select().from(onboardingAssignments).where(eq(onboardingAssignments.userId, me.id));
        const [s] = await tx.select().from(onboardingSteps).where(eq(onboardingSteps.id, input.stepId));
        if (!a || !s || s.journeyId !== a.journeyId) throw new ORPCError("NOT_FOUND");
        if (s.courseId != null) {
          const [course] = await tx.select({ audience: courses.audience }).from(courses).where(eq(courses.id, s.courseId));
          if (course && !canSeeCourseAudience(me.role, course.audience)) throw new ORPCError("NOT_FOUND");
        }
        if (input.stageStartedAt !== undefined && input.stageStartedAt !== (a.startedAt?.getTime() ?? null)) throw staleStage();
        if (a.status === "approved") throw new ORPCError("BAD_REQUEST", { message: "Journey already approved." });
        let score: number | null = null;
        let signature: string | null = null;
        if (s.type === "quiz") {
          const qs = s.quiz ?? [];
          const ans = input.answers ?? [];
          const right = qs.filter((q, i) => matchesJourneyAnswer(q, ans[i])).length;
          score = qs.length ? Math.round((right / qs.length) * 100) : 100;
          if (score < s.passMark) return { passed: false as const, score, passMark: s.passMark, status: a.status, journeyId: a.journeyId };
        }
        if (s.type === "acknowledge") {
          signature = (input.signature ?? "").trim();
          if (signature.length < 3) throw new ORPCError("BAD_REQUEST", { message: "Type your full name to sign." });
        }
        if (s.type === "course") {
          const st = (await journeyAccess(me.id, a.journeyId, tx)).state.find((x) => x.step.id === s.id);
          if (!st?.courseProgress?.total || st.courseProgress.done < st.courseProgress.total) {
            throw new ORPCError("BAD_REQUEST", { message: "Finish every module of the course first." });
          }
        }
        await tx
          .insert(onboardingProgress)
          .values({ userId: me.id, stepId: s.id, status: "done", score, signature })
          .onConflictDoUpdate({
            target: [onboardingProgress.userId, onboardingProgress.stepId],
            set: { status: "done", score, signature, reviewerNote: null, completedAt: new Date() },
          });
        return { passed: true as const, score, passMark: s.passMark, status: a.status, journeyId: a.journeyId };
      });
      const status = result.passed ? await refreshAssignment(me.id, result.journeyId) : result.status;
      return { passed: result.passed, score: result.score, passMark: result.passMark, status };
    }),

  /* ── Manager / admin review ── */
  queue: member.handler(async ({ context }) => {
    const me = context.me;
    need(me, "onboarding", "view");
    if (me.role === "staff") throw new ORPCError("FORBIDDEN");
    const rows = await db
      .select({ a: onboardingAssignments, id: user.id, name: user.name, role: profiles.role, position: profiles.position, department: profiles.department, team: profiles.team, primaryVenueId: profiles.primaryVenueId, avatarColor: profiles.avatarColor, journey: onboardingJourneys.name })
      .from(profiles)
      .innerJoin(user, eq(user.id, profiles.userId))
      .leftJoin(onboardingAssignments, eq(onboardingAssignments.userId, user.id))
      .leftJoin(onboardingJourneys, eq(onboardingJourneys.id, onboardingAssignments.journeyId))
      .where(eq(profiles.active, true));
    const uv = await db.select().from(userVenues);
    const visible = rows.filter((r) => r.id !== me.id && (me.role === "admin" || r.role !== "admin" && uv.some((v) => v.userId === r.id && me.venueIds.includes(v.venueId))));
    const out = [];
    for (const r of visible) {
      const st = r.a ? await journeyState(r.id, r.a.journeyId) : [];
      const cur = st.find((s) => s.status !== "done");
      out.push({
        userId: r.id, name: r.name, position: r.position, department: r.department, team: profileTeam(r.team, r.department), primaryVenueId: r.primaryVenueId != null && me.venueIds.includes(r.primaryVenueId) ? r.primaryVenueId : null, avatarColor: r.avatarColor,
        journey: r.journey, status: r.a?.status ?? "unassigned", startedAt: r.a?.startedAt ?? null, approvedAt: r.a?.approvedAt ?? null, isOnboarding: r.a?.isOnboarding ?? false, stageOrder: r.a?.stageOrder ?? null,
        done: st.filter((s) => s.status === "done").length, total: st.length, current: cur?.step.title ?? null,
        venueIds: uv.filter((v) => v.userId === r.id).map((v) => v.venueId),
      });
    }
    const order = { awaiting_approval: 0, in_progress: 1, approved: 2 } as Record<string, number>;
    return out.sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3) || a.name.localeCompare(b.name));
  }),

  review: member.input(z.object({ userId: z.string() })).handler(async ({ context, input }) => {
    await assertManages(context.me, input.userId);
    const [u] = await db.select({ name: user.name, role: profiles.role }).from(user).innerJoin(profiles, eq(user.id, profiles.userId)).where(eq(user.id, input.userId));
    if (!u) throw new ORPCError("NOT_FOUND");
    const [a] = await db.select().from(onboardingAssignments).where(currentFor(input.userId));
    const history = await db.select({ id: onboardingHistory.journeyId, name: onboardingJourneys.name, stageOrder: onboardingHistory.stageOrder, approvedAt: onboardingHistory.approvedAt })
      .from(onboardingHistory).innerJoin(onboardingJourneys, eq(onboardingHistory.journeyId, onboardingJourneys.id)).where(and(eq(onboardingHistory.userId, input.userId), isNotNull(onboardingHistory.approvedAt)));
    const [j] = a ? await db.select().from(onboardingJourneys).where(eq(onboardingJourneys.id, a.journeyId)) : [];
    const { state: st, excludedCount } = a ? await journeyAccess(input.userId, a.journeyId) : { state: [], excludedCount: 0 };
    const attempts = await db.select().from(onboardingStageAttempts).where(eq(onboardingStageAttempts.userId, input.userId))
      .orderBy(desc(onboardingStageAttempts.restartedAt));
    const starter = a?.stageOrder === 1 && context.me.perms.onboarding === "edit"
      ? st.find(({ step }) => step.type === "acknowledge" && /\bwelcome\b.*\bstarter[\s-]+kit\b/i.test(step.title)) : undefined;
    const [contact] = starter ? await db.select({ email: user.email, position: profiles.position }).from(user)
      .innerJoin(profiles, eq(user.id, profiles.userId)).where(eq(user.id, input.userId)) : [];
    const previouslyUnlocked = attempts.some((x) => x.journeyId === a?.journeyId && x.approvedAt != null);
    return {
      excludedCount, attempts, starter: starter && contact ? { stepId: starter.step.id, email: publicEmail(contact.email) ?? "", position: contact.position } : null,
      user: u, journey: j ?? null, status: a?.status ?? "unassigned", stageOrder: a?.stageOrder ?? null, unlocksStaff: u.role === "staff" && !!a?.isOnboarding && !previouslyUnlocked, note: a?.note ?? null,
      next: await nextJourney(db, input.userId, a), history: history.sort((x, y) => x.stageOrder - y.stageOrder),
      steps: st.map((s) => ({ id: s.step.id, title: s.step.title, type: s.step.type, status: s.status, score: s.progress?.score ?? null, signature: s.progress?.signature ?? null, completedAt: s.progress?.completedAt ?? null, reviewerNote: s.progress?.reviewerNote ?? null, courseProgress: s.courseProgress })),
    };
  }),

  assign: member.input(target).handler(async ({ context, input }) => {
    await assertManages(context.me, input.userId, "edit");
    const resumed = await db.transaction(async (tx) => {
      const [a] = await tx.select().from(onboardingAssignments).where(currentFor(input.userId));
      const next = await nextJourney(tx, input.userId, a);
      if (next?.id !== input.journeyId) throw new ORPCError("CONFLICT", { message: "Only the next stage in this person's path can be assigned, after approval of their current stage." });
      return placeStage(tx, input.userId, next, a);
    });
    if (resumed) await refreshAssignment(input.userId, input.journeyId);
    return { ok: true };
  }),

  /** The journey-only directory for Users & Access, separate from admin account data. */
  stageEditorStaff: member.handler(async ({ context }) => {
    const me = context.me;
    needStageEditor(me);
    const rows = await db.select({
      id: user.id, name: user.name, position: profiles.position, avatarColor: profiles.avatarColor,
      journeyName: onboardingJourneys.name, stageOrder: onboardingAssignments.stageOrder,
    }).from(profiles).innerJoin(user, eq(user.id, profiles.userId))
      .leftJoin(onboardingAssignments, eq(onboardingAssignments.userId, user.id))
      .leftJoin(onboardingJourneys, eq(onboardingJourneys.id, onboardingAssignments.journeyId))
      .where(scopedStaff(db, me));
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  }),

  stageEditorOptions: member.input(target.pick({ userId: true })).handler(async ({ context, input }) => {
    needStageEditor(context.me);
    return db.transaction(async (tx) => {
      const stages = await editableStages(tx, context.me, input.userId);
      const [current] = await tx.select({
        id: onboardingAssignments.journeyId, name: onboardingJourneys.name,
        stageOrder: onboardingAssignments.stageOrder, status: onboardingAssignments.status,
      }).from(onboardingAssignments).innerJoin(onboardingJourneys, eq(onboardingJourneys.id, onboardingAssignments.journeyId))
        .where(currentFor(input.userId));
      const approved = await tx.select({ id: onboardingHistory.journeyId }).from(onboardingHistory)
        .where(and(eq(onboardingHistory.userId, input.userId), isNotNull(onboardingHistory.approvedAt)));
      const oldApproved = await tx.select({ id: onboardingStageAttempts.journeyId }).from(onboardingStageAttempts)
        .where(and(eq(onboardingStageAttempts.userId, input.userId), isNotNull(onboardingStageAttempts.approvedAt)));
      return { current: current ?? null, stages: stages.map((s) => ({ ...s,
        keepsAccess: oldApproved.some((a) => a.id === s.id) || approved.some((a) => a.id === s.id),
        approved: approved.some((a) => a.id === s.id) || (current?.id === s.id && current.status === "approved"),
      })) };
    });
  }),

  changeStaffStage: member.input(target.extend({ expectedJourneyId: target.shape.journeyId.nullable() })).handler(async ({ context, input }) => {
    needStageEditor(context.me);
    await db.transaction(async (tx) => {
      const stages = await editableStages(tx, context.me, input.userId);
      const [current] = await tx.select().from(onboardingAssignments).where(currentFor(input.userId));
      if ((current?.journeyId ?? null) !== input.expectedJourneyId) {
        throw new ORPCError("CONFLICT", { message: "The current stage changed. Refresh the account and try again." });
      }
      const next = stages.find((s) => s.id === input.journeyId);
      if (!next) throw new ORPCError("CONFLICT", { message: "Choose an active stage with steps in this staff member's current path." });
      if (current?.journeyId !== next.id) await placeStage(tx, input.userId, next, current);
    });
    await refreshAssignment(input.userId, input.journeyId);
    return { ok: true };
  }),

  approve: member.input(target.extend({ note: z.string().max(2000).nullish() })).handler(async ({ context, input }) => {
    await assertManages(context.me, input.userId, "edit");
    await db.transaction(async (tx) => {
      const [changed] = await tx.update(onboardingAssignments).set({ status: "approved", approvedBy: context.me.id, approvedAt: new Date(), note: input.note ?? null })
        .where(and(currentStage(input.userId, input.journeyId), eq(onboardingAssignments.status, "awaiting_approval"))).returning({ isOnboarding: onboardingAssignments.isOnboarding });
      if (!changed) throw staleStage();
      if (!changed.isOnboarding) return;
      const [m] = await tx.select().from(milestones).where(eq(milestones.title, "Onboarding complete"));
      if (m) {
        await tx.insert(staffMilestones).values({ userId: input.userId, milestoneId: m.id, status: "completed", progress: 100, signedOffBy: context.me.id })
          .onConflictDoUpdate({ target: [staffMilestones.userId, staffMilestones.milestoneId], set: { status: "completed", progress: 100, signedOffBy: context.me.id, updatedAt: new Date() } });
      }
    });
    return { ok: true };
  }),

  sendBack: member.input(target.extend({ stepId: z.number(), note: z.string().trim().min(1).max(2000) })).handler(async ({ context, input }) => {
    await assertManages(context.me, input.userId, "edit");
    await db.transaction(async (tx) => {
      const [step] = await tx.select().from(onboardingSteps).where(and(eq(onboardingSteps.id, input.stepId), eq(onboardingSteps.journeyId, input.journeyId)));
      const [a] = await tx.select().from(onboardingAssignments).where(currentStage(input.userId, input.journeyId));
      if (!step || !a || a.status === "approved") throw staleStage();
      await tx.insert(onboardingProgress).values({ userId: input.userId, stepId: input.stepId, status: "returned", reviewerNote: input.note })
        .onConflictDoUpdate({ target: [onboardingProgress.userId, onboardingProgress.stepId], set: { status: "returned", reviewerNote: input.note } });
      await tx.update(onboardingAssignments).set({ status: "in_progress" }).where(currentStage(input.userId, input.journeyId));
    });
    return { ok: true };
  }),

  restart: member.input(target).handler(async ({ context, input }) => {
    await assertManages(context.me, input.userId, "edit");
    await db.transaction(async (tx) => {
      const [a] = await tx.select().from(onboardingAssignments).where(currentStage(input.userId, input.journeyId));
      if (!a || a.status === "approved") throw staleStage();
      const ids = tx.select({ id: onboardingSteps.id }).from(onboardingSteps).where(eq(onboardingSteps.journeyId, input.journeyId));
      await tx.delete(onboardingProgress).where(and(eq(onboardingProgress.userId, input.userId), inArray(onboardingProgress.stepId, ids)));
      const retry = await latestStageRetry(input.userId, input.journeyId, tx);
      if (retry) await tx.delete(onboardingRetryModules).where(eq(onboardingRetryModules.attemptId, retry));
      await tx.update(onboardingAssignments).set({ status: "in_progress", startedAt: new Date() }).where(currentStage(input.userId, input.journeyId));
    });
    return { ok: true };
  }),

  /** Active starting journeys for the account-creation picker. */
  journeys: member.handler(async ({ context }) => {
    needAdmin(context.me);
    const js = await db.select().from(onboardingJourneys).where(and(eq(onboardingJourneys.active, true), eq(onboardingJourneys.stageOrder, 1)));
    const ids = js.map((j) => j.id);
    const steps = ids.length ? await db.select().from(onboardingSteps).where(inArray(onboardingSteps.journeyId, ids)) : [];
    return js.filter((j) => j.venueId == null || context.me.venueIds.includes(j.venueId)).map((j) => ({ ...j, steps: steps.filter((s) => s.journeyId === j.id).length }));
  }),
};
