import { canSeeCourseAudience } from "../../shared/training-audience";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../database";
import { onboardingSteps, onboardingProgress, onboardingAssignments, onboardingStageAttempts, onboardingRetryModules, courses, courseModules, moduleCompletions, profiles, userVenues, user, onboardingJourneys } from "../database/schema";

import { computePerms } from "./permissions";
import { pushConfigured, sendPush } from "./push";

/** Returns steps for a journey with a user's state, auto-syncing course steps. */
type Store = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function latestStageRetry(userId: string, journeyId: number, store: Store = db) {
  const [row] = await store.select({ id: onboardingStageAttempts.id }).from(onboardingStageAttempts)
    .where(and(eq(onboardingStageAttempts.userId, userId), eq(onboardingStageAttempts.journeyId, journeyId)))
    .orderBy(desc(onboardingStageAttempts.restartedAt), desc(onboardingStageAttempts.id)).limit(1);
  return row?.id ?? null;
}

export async function scopedJourney(userId: string, journeyId: number, store: Store = db) {
  const allSteps = (await store.select().from(onboardingSteps).where(eq(onboardingSteps.journeyId, journeyId))).sort((a, b) => a.sortOrder - b.sortOrder);
  const linked = allSteps.flatMap((step) => step.courseId == null ? [] : [step.courseId]);
  const [person] = linked.length ? await store.select({ role: profiles.role }).from(profiles).where(eq(profiles.userId, userId)) : [];
  const catalog = linked.length && person?.role !== "admin" && person?.role !== "manager"
    ? await store.select({ id: courses.id, audience: courses.audience }).from(courses).where(inArray(courses.id, linked)) : [];
  const excluded = new Set(catalog.filter((c) => !canSeeCourseAudience(person?.role ?? "staff", c.audience)).map((c) => c.id));
  const steps = allSteps.filter((s) => s.courseId == null || !excluded.has(s.courseId));
  return { steps, excludedCount: allSteps.length - steps.length };
}

export async function journeyAccess(userId: string, journeyId: number, store: Store = db) {
  const { steps, excludedCount } = await scopedJourney(userId, journeyId, store);
  const prog = await store.select().from(onboardingProgress).where(eq(onboardingProgress.userId, userId));
  const courseIds = steps.map((s) => s.courseId).filter((x): x is number => !!x);
  const mods = courseIds.length ? await store.select().from(courseModules).where(inArray(courseModules.courseId, courseIds)) : [];
  const retry = courseIds.length ? await latestStageRetry(userId, journeyId, store) : null;
  const done = !courseIds.length ? [] : retry ? await store.select().from(onboardingRetryModules).where(eq(onboardingRetryModules.attemptId, retry))
    : await store.select().from(moduleCompletions).where(eq(moduleCompletions.userId, userId));
  const state = steps.map((s) => {
    const p = prog.find((x) => x.stepId === s.id);
    let courseProgress: { done: number; total: number } | null = null;
    if (s.type === "course" && s.courseId) {
      const cm = mods.filter((m) => m.courseId === s.courseId);
      courseProgress = { done: cm.filter((m) => done.some((d) => d.moduleId === m.id)).length, total: cm.length };
    }
    const courseDone = !!courseProgress && courseProgress.total > 0 && courseProgress.done === courseProgress.total;
    const status = p?.status === "returned" ? "returned" : p?.status === "done" || courseDone ? "done" : "todo";
    return { step: s, progress: p ?? null, status, courseProgress };
  });
  return { state, excludedCount };
}

export async function journeyState(userId: string, journeyId: number) {
  return (await journeyAccess(userId, journeyId)).state;
}

/** Notify once per transition. The persisted queue remains available without push. */
async function remindReviewers(userId: string, journeyId: number) {
  if (!pushConfigured) return;
  const [person] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId));
  const [journey] = await db.select({ name: onboardingJourneys.name }).from(onboardingJourneys).where(eq(onboardingJourneys.id, journeyId));
  const [assignee] = await db.select({ role: profiles.role, active: profiles.active }).from(profiles).where(eq(profiles.userId, userId));
  if (!assignee?.active) return;
  const [active, memberships] = await Promise.all([
    db.select({ userId: profiles.userId, role: profiles.role }).from(profiles).where(and(eq(profiles.active, true), inArray(profiles.role, ["admin", "manager"]))),
    db.select().from(userVenues),
  ]);
  const staffVenues = new Set(memberships.filter((v) => v.userId === userId).map((v) => v.venueId));
  const reviewers = await Promise.all(active.map(async (p) => {
    if (p.userId === userId || (p.role !== "admin" && (assignee.role === "admin" || !memberships.some((v) => v.userId === p.userId && staffVenues.has(v.venueId))))) return null;
    const perms = await computePerms(p.userId, p.role === "admin" ? "admin" : "manager", false);
    return perms.onboarding === "edit" ? p.userId : null;
  }));
  await sendPush(reviewers.filter((id): id is string => !!id), {
    title: "Journey ready for review",
    body: `${person?.name ?? "A team member"} finished ${journey?.name ?? "their journey"}. Review it in the Journey Tracker.`,
    url: "/onboarding/review",
    tag: `journey-review-${userId}-${journeyId}`,
  });
}

/** Moves the current assignment to awaiting approval once every required step is done. */
export async function refreshAssignment(userId: string, expectedJourneyId?: number) {
  const [a] = await db.select().from(onboardingAssignments).where(eq(onboardingAssignments.userId, userId));
  if (!a || a.status === "approved" || (expectedJourneyId !== undefined && a.journeyId !== expectedJourneyId)) return a?.status;
  const { state, excludedCount } = await journeyAccess(userId, a.journeyId);
  const complete = (state.length > 0 || excludedCount > 0) && state.every((s) => s.status === "done" || (!s.step.required && s.status !== "returned"));
  const next = complete ? "awaiting_approval" : "in_progress";
  if (next !== a.status) {
    const changed = await db.update(onboardingAssignments).set({ status: next }).where(and(eq(onboardingAssignments.userId, userId), eq(onboardingAssignments.journeyId, a.journeyId), eq(onboardingAssignments.status, a.status))).returning({ userId: onboardingAssignments.userId });
    if (changed.length && complete) await remindReviewers(userId, a.journeyId).catch(() => console.error("[journey] Review reminder failed; assignment remains in the queue."));
  }
  return next;
}
