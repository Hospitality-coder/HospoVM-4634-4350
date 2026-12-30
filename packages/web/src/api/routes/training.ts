import { profileTeam } from "../../shared/teams";
import { canSeeCourseAudience, isManagementCourse } from "../../shared/training-audience";
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { member } from "../middleware/auth";
import { db } from "../database";
import { courses, hiddenCourses, courseModules, moduleCompletions, courseAssignments, certifications, user, profiles, userVenues, onboardingSteps, onboardingAssignments, onboardingRetryModules, attachments } from "../database/schema";
import { need, can, scopeVenues, type Me } from "../lib/permissions";
import { today, addDays } from "../lib/dates";
import { latestStageRetry, refreshAssignment } from "../lib/onboarding";
import { sendPush } from "../lib/push";
import { attachmentInput, validate, setAttachments, loadAttachments, deleteAttachments, attachmentKeys } from "../lib/attachments";
import { coursePdfChange, storeCoursePdf } from "../lib/course-pdf";
import { deleteObjects } from "../lib/s3";
import { computePerms } from "../lib/permissions";
import type { Role } from "../../shared/modules";

/** Managers may only manage certificates for people at their venues (admins: everyone). */
async function assertCertPerson(me: Me, userId: string) {
  if (me.role === "admin" || userId === me.id) return;
  const uv = await db.select().from(userVenues).where(eq(userVenues.userId, userId));
  if (!uv.some((v) => me.venueIds.includes(v.venueId))) throw new ORPCError("FORBIDDEN", { message: "That person isn't at your venue." });
}

/** Push to managers/admins who can verify certificates at the submitter's venues. */
async function notifyVerifiers(submitter: Me, type: string) {
  const people = await db.select({ userId: profiles.userId, role: profiles.role }).from(profiles).where(eq(profiles.active, true));
  const uv = await db.select().from(userVenues);
  const ids: string[] = [];
  for (const p of people) {
    if (p.userId === submitter.id || p.role === "staff") continue;
    const shares = p.role === "admin" || uv.some((u) => u.userId === p.userId && submitter.venueIds.includes(u.venueId));
    if (!shares) continue;
    const perms = await computePerms(p.userId, p.role as Role, false);
    if (perms.compliance === "edit") ids.push(p.userId);
  }
  if (!ids.length) return;
  await sendPush(ids, {
    title: "Certificate to verify",
    body: `${submitter.name} uploaded ${/^[aeiou]/i.test(type) ? "an" : "a"} ${type} certificate. Please verify.`,
    url: "/compliance?f=verify",
    tag: `cert-verify-${submitter.id}`,
  });
}

const catalog = () => db.select({ course: courses, hiddenId: hiddenCourses.courseId })
  .from(courses).leftJoin(hiddenCourses, eq(hiddenCourses.courseId, courses.id));

function canManageVisibility(me: Me, venueId: number | null) {
  return me.role !== "staff" && can(me, "training", "edit") && (venueId == null || me.venueIds.includes(venueId));
}

/** Hidden courses stay reachable by their managers and through a current journey. */
async function needCourse(me: Me, courseId: number) {
  const [row] = await catalog().where(eq(courses.id, courseId));
  if (!row || !canSeeCourseAudience(me.role, row.course.audience)) throw new ORPCError("NOT_FOUND");
  const hidden = row.hiddenId != null;
  if ((!hidden && can(me, "training", "view")) || (hidden && canManageVisibility(me, row.course.venueId))) return row.course;
  const journey = me.onboarding;
  if (journey && (!hidden || journey.status !== "approved")) {
    const [step] = await db.select({ id: onboardingSteps.id }).from(onboardingSteps).where(and(eq(onboardingSteps.journeyId, journey.journeyId), eq(onboardingSteps.courseId, courseId))).limit(1);
    if (step) return row.course;
  }
  throw new ORPCError("FORBIDDEN", { message: hidden ? "This course is hidden from Training Academy." : "You don't have view access to this area." });
}

async function needCourseEditor(me: Me, courseId: number) {
  need(me, "training", "edit");
  const [course] = await db.select({ venueId: courses.venueId, audience: courses.audience }).from(courses).where(eq(courses.id, courseId));
  if (!course || !canSeeCourseAudience(me.role, course.audience)) throw new ORPCError("NOT_FOUND");
  if (course.venueId != null) scopeVenues(me, course.venueId);
  return course;
}

// Private copies follow the course's published/venue, editor, assignment and journey access.
async function canReadCoursePdf(me: Me, course: typeof courses.$inferSelect) {
  if (can(me, "training", "edit") && (course.venueId == null || me.venueIds.includes(course.venueId))) return true;
  if (me.onboarding) {
    const [step] = await db.select({ id: onboardingSteps.id }).from(onboardingSteps).where(and(eq(onboardingSteps.journeyId, me.onboarding.journeyId), eq(onboardingSteps.courseId, course.id))).limit(1);
    if (step) return true;
  }
  if (!course.published) return false;
  if (course.venueId == null || me.venueIds.includes(course.venueId)) return true;
  const [assignment] = await db.select({ courseId: courseAssignments.courseId }).from(courseAssignments).where(and(eq(courseAssignments.courseId, course.id), eq(courseAssignments.userId, me.id))).limit(1);
  return !!assignment;
}

const isModulePdf = (moduleId: number) => and(eq(attachments.ownerType, "course_module"), eq(attachments.ownerId, moduleId));

export async function authorizedCoursePdf(me: Me, moduleId: number, pdfId: number) {
  const [mod] = await db.select({ courseId: courseModules.courseId }).from(courseModules).where(eq(courseModules.id, moduleId));
  if (!mod) throw new ORPCError("NOT_FOUND");
  const course = await needCourse(me, mod.courseId);
  if (!(await canReadCoursePdf(me, course))) throw new ORPCError("FORBIDDEN");
  const [pdf] = await db.select({ key: attachments.key, name: attachments.name, size: attachments.size }).from(attachments).where(and(isModulePdf(moduleId), eq(attachments.id, pdfId)));
  if (!pdf) throw new ORPCError("NOT_FOUND");
  return pdf;
}

function discardCoursePdfs(files: { key: string }[]) {
  if (files.length) void deleteObjects(files.map((file) => file.key)).catch((e) => console.error("[course-pdf] cleanup failed", e));
}

const quizZ = z.array(z.object({ q: z.string(), options: z.array(z.string()).min(2), answer: z.number() })).nullish();

async function retryForCourse(userId: string, courseId: number) {
  const [a] = await db.select().from(onboardingAssignments).where(eq(onboardingAssignments.userId, userId));
  if (!a || !(await db.$count(onboardingSteps, and(eq(onboardingSteps.journeyId, a.journeyId), eq(onboardingSteps.courseId, courseId))))) return null;
  return latestStageRetry(userId, a.journeyId);
}

export const training = {
  courses: member.handler(async ({ context }) => {
    const me = context.me;
    need(me, "training", "view");
    const editor = can(me, "training", "edit");
    const list = (await catalog()).flatMap(({ course, hiddenId }) => {
      if (!canSeeCourseAudience(me.role, course.audience)) return [];
      const hidden = hiddenId != null;
      const manageVisibility = canManageVisibility(me, course.venueId);
      return hidden && !manageVisibility ? [] : [{ ...course, hidden, manageVisibility }];
    });
    const mods = await db.select().from(courseModules);
    const done = await db.select().from(moduleCompletions).where(eq(moduleCompletions.userId, me.id));
    const mine = await db.select().from(courseAssignments).where(eq(courseAssignments.userId, me.id));
    const allAssign = editor ? await db.select().from(courseAssignments) : [];
    return list
      .filter((c) => (c.published || editor) && (c.venueId == null || me.venueIds.includes(c.venueId) || mine.some((a) => a.courseId === c.id) || mods.some((m) => m.courseId === c.id && done.some((d) => d.moduleId === m.id))))
      .map((c) => {
        const cm = mods.filter((m) => m.courseId === c.id);
        const d = cm.filter((m) => done.some((x) => x.moduleId === m.id)).length;
        const a = mine.find((x) => x.courseId === c.id);
        return {
          ...c, modules: cm.length, done: d, assigned: !!a, dueDate: a?.dueDate ?? null,
          assignedCount: editor ? allAssign.filter((x) => x.courseId === c.id).length : null,
        };
      });
  }),

  course: member.input(z.object({ id: z.number(), fromOnboarding: z.boolean().optional() })).handler(async ({ context, input }) => {
    const c = await needCourse(context.me, input.id);
    const mods = (await db.select().from(courseModules).where(eq(courseModules.courseId, c.id))).sort((a, b) => a.sortOrder - b.sortOrder);
    const retryAttempt = input.fromOnboarding ? await retryForCourse(context.me.id, c.id) : null;
    const done = retryAttempt ? await db.select().from(onboardingRetryModules).where(eq(onboardingRetryModules.attemptId, retryAttempt))
      : await db.select().from(moduleCompletions).where(eq(moduleCompletions.userId, context.me.id));
    const editor = can(context.me, "training", "edit") && (c.venueId == null || context.me.venueIds.includes(c.venueId));
    const pdfRows = mods.length && await canReadCoursePdf(context.me, c) ? await db.select({ id: attachments.id, moduleId: attachments.ownerId, name: attachments.name })
      .from(attachments).where(and(eq(attachments.ownerType, "course_module"), inArray(attachments.ownerId, mods.map((m) => m.id)))) : [];
    const pdfs = new Map(pdfRows.map((pdf) => [pdf.moduleId, { name: pdf.name ?? "Course PDF", url: `/api/training/modules/${pdf.moduleId}/pdf/${pdf.id}` }]));
    return {
      ...c,
      canEdit: editor, retryAttempt,
      modules: mods.map((m) => ({
        ...m,
        pdf: pdfs.get(m.id) ?? null,
        // Hide answers from learners
        quiz: m.quiz?.map((q) => ({ q: q.q, options: q.options, answer: editor ? q.answer : -1 })) ?? null,
        completed: done.some((d) => d.moduleId === m.id),
        score: done.find((d) => d.moduleId === m.id)?.score ?? null,
      })),
    };
  }),

  completeModule: member
    .input(z.object({ moduleId: z.number(), answers: z.array(z.number()).optional(), retryAttempt: z.string().uuid().optional() }))
    .handler(async ({ context, input }) => {
      const [m] = await db.select().from(courseModules).where(eq(courseModules.id, input.moduleId));
      if (!m) throw new ORPCError("NOT_FOUND");
      await needCourse(context.me, m.courseId);
      const retry = input.retryAttempt ? await retryForCourse(context.me.id, m.courseId) : null;
      if (input.retryAttempt && retry !== input.retryAttempt) throw new ORPCError("CONFLICT", { message: "This journey changed. Reopen the course from My Journey." });
      let score: number | null = null;
      if (m.quiz?.length) {
        const a = input.answers ?? [];
        const right = m.quiz.filter((q, i) => a[i] === q.answer).length;
        score = Math.round((right / m.quiz.length) * 100);
        if (score < 80) return { passed: false, score, correct: m.quiz.map((q) => q.answer) };
      }
      if (retry) {
        const completedAt = new Date();
        await db.insert(onboardingRetryModules).values({ attemptId: retry, moduleId: m.id, score, completedAt })
          .onConflictDoUpdate({ target: [onboardingRetryModules.attemptId, onboardingRetryModules.moduleId], set: { score, completedAt } });
      } else await db
        .insert(moduleCompletions)
        .values({ userId: context.me.id, moduleId: m.id, score })
        .onConflictDoUpdate({ target: [moduleCompletions.userId, moduleCompletions.moduleId], set: { score, completedAt: new Date() } });
      await refreshAssignment(context.me.id);
      return { passed: true, score, correct: null };
    }),

  saveCourse: member
    .input(z.object({
      id: z.number().optional(), title: z.string().min(1), description: z.string().nullish(), category: z.string(),
      audience: z.string(), venueId: z.number().int().positive().nullish(), estMinutes: z.number(), required: z.boolean(), color: z.string(), published: z.boolean(),
    }))
    .handler(async ({ context, input }) => {
      need(context.me, "training", "edit");
      const { id, ...rest } = input;
      if (!canSeeCourseAudience(context.me.role, rest.audience)) throw new ORPCError("FORBIDDEN");
      if (rest.venueId != null) scopeVenues(context.me, rest.venueId);
      if (id) {
        await needCourseEditor(context.me, id);
        await db.update(courses).set(rest).where(eq(courses.id, id));
        return { id };
      }
      const [row] = await db.insert(courses).values(rest).returning();
      return { id: row.id };
    }),

  setHidden: member.input(z.object({ id: z.number().int().positive(), hidden: z.boolean() })).handler(async ({ context, input }) => {
    if (context.me.role === "staff") throw new ORPCError("FORBIDDEN");
    await needCourseEditor(context.me, input.id);
    if (input.hidden) await db.insert(hiddenCourses).values({ courseId: input.id }).onConflictDoNothing();
    else await db.delete(hiddenCourses).where(eq(hiddenCourses.courseId, input.id));
    return { ok: true };
  }),

  deleteCourse: member.input(z.object({ id: z.number() })).handler(async ({ context, input }) => {
    await needCourseEditor(context.me, input.id);
    const old = await db.transaction(async (tx) => {
      const modules = tx.select({ id: courseModules.id }).from(courseModules).where(eq(courseModules.courseId, input.id));
      const files = await tx.delete(attachments).where(and(eq(attachments.ownerType, "course_module"), inArray(attachments.ownerId, modules))).returning({ key: attachments.key });
      await tx.delete(courses).where(eq(courses.id, input.id));
      return files;
    });
    discardCoursePdfs(old);
    return { ok: true };
  }),

  saveModule: member
    .input(z.object({ id: z.number().optional(), courseId: z.number(), sortOrder: z.number(), title: z.string().min(1), content: z.string(), videoUrl: z.string().nullish(), quiz: quizZ, pdfChange: coursePdfChange.optional() }))
    .handler(async ({ context, input }) => {
      await needCourseEditor(context.me, input.courseId);
      const { id, pdfChange, ...rest } = input;
      const existing = id ? and(eq(courseModules.id, id), eq(courseModules.courseId, input.courseId)) : undefined;
      if (existing && !(await db.select({ id: courseModules.id }).from(courseModules).where(existing)).length) throw new ORPCError("NOT_FOUND");
      const pdf = pdfChange && pdfChange.kind !== "remove" ? await storeCoursePdf(pdfChange) : null;
      try {
        const old = await db.transaction(async (tx) => {
          const vals = { ...rest, videoUrl: rest.videoUrl || null, quiz: rest.quiz?.length ? rest.quiz : null };
          const [mod] = existing
            ? await tx.update(courseModules).set(vals).where(existing).returning({ id: courseModules.id })
            : await tx.insert(courseModules).values(vals).returning({ id: courseModules.id });
          if (!mod) throw new ORPCError("NOT_FOUND");
          if (!pdfChange) return [];
          const files = await tx.delete(attachments).where(isModulePdf(mod.id)).returning({ key: attachments.key });
          if (pdf) await tx.insert(attachments).values({ ...pdf, ownerType: "course_module", ownerId: mod.id, kind: "pdf", mime: "application/pdf", uploadedBy: context.me.id });
          return files;
        });
        discardCoursePdfs(old);
      } catch (e) {
        if (pdf) discardCoursePdfs([pdf]);
        throw e;
      }
      return { ok: true };
    }),

  deleteModule: member.input(z.object({ id: z.number() })).handler(async ({ context, input }) => {
    need(context.me, "training", "edit");
    const [module] = await db.select({ courseId: courseModules.courseId }).from(courseModules).where(eq(courseModules.id, input.id));
    if (!module) throw new ORPCError("NOT_FOUND");
    await needCourseEditor(context.me, module.courseId);
    const old = await db.transaction(async (tx) => {
      const files = await tx.delete(attachments).where(isModulePdf(input.id)).returning({ key: attachments.key });
      await tx.delete(courseModules).where(eq(courseModules.id, input.id));
      return files;
    });
    discardCoursePdfs(old);
    return { ok: true };
  }),

  assign: member
    .input(z.object({ courseId: z.number(), userIds: z.array(z.string()), dueDate: z.string().nullish() }))
    .handler(async ({ context, input }) => {
      const course = await needCourseEditor(context.me, input.courseId);
      if (isManagementCourse(course.audience) && input.userIds.length) {
        const ids = [...new Set(input.userIds)];
        const people = await db.select({ role: profiles.role }).from(profiles).where(inArray(profiles.userId, ids));
        if (people.length !== ids.length || people.some((p) => !canSeeCourseAudience(p.role, course.audience))) {
          throw new ORPCError("BAD_REQUEST", { message: "Management courses can only be assigned to managers or admins." });
        }
      }
      for (const userId of input.userIds) {
        await db
          .insert(courseAssignments)
          .values({ courseId: input.courseId, userId, dueDate: input.dueDate ?? null, assignedBy: context.me.id })
          .onConflictDoUpdate({ target: [courseAssignments.courseId, courseAssignments.userId], set: { dueDate: input.dueDate ?? null } });
      }
      return { ok: true };
    }),

  /** Manager matrix: staff × assigned courses. */
  matrix: member.input(z.object({ venueId: z.number().nullish() })).handler(async ({ context, input }) => {
    need(context.me, "training", "edit");
    const vids = scopeVenues(context.me, input.venueId);
    const uv = await db.select().from(userVenues).where(inArray(userVenues.venueId, vids.length ? vids : [-1]));
    const ids = [...new Set(uv.map((v) => v.userId))];
    if (!ids.length) return { people: [], courses: [] };
    const people = await db.select({ id: user.id, name: user.name, position: profiles.position, avatarColor: profiles.avatarColor, active: profiles.active, department: profiles.department, team: profiles.team }).from(user).innerJoin(profiles, eq(profiles.userId, user.id)).where(inArray(user.id, ids));
    const assigns = await db.select().from(courseAssignments).where(inArray(courseAssignments.userId, ids));
    const cs = (await catalog()).map(({ course, hiddenId }) => ({ ...course, hidden: hiddenId != null }))
      .filter((c) => canSeeCourseAudience(context.me.role, c.audience) && (c.venueId == null || vids.includes(c.venueId) || assigns.some((a) => a.courseId === c.id)));
    const mods = await db.select().from(courseModules);
    const done = await db.select().from(moduleCompletions).where(inArray(moduleCompletions.userId, ids));
    return {
      courses: cs.map((c) => ({ id: c.id, title: c.title, color: c.color, hidden: c.hidden, audience: c.audience })),
      people: people.filter((p) => p.active).map((p) => ({
        ...p, team: profileTeam(p.team, p.department),
        cells: Object.fromEntries(cs.map((c) => {
          const a = assigns.find((x) => x.userId === p.id && x.courseId === c.id);
          if (!a) return [c.id, null];
          const cm = mods.filter((m) => m.courseId === c.id);
          const d = cm.filter((m) => done.some((x) => x.userId === p.id && x.moduleId === m.id)).length;
          return [c.id, { done: d, total: cm.length, dueDate: a.dueDate }];
        })),
      })),
    };
  }),

  /* ── Compliance / certifications ── */
  certs: member.input(z.object({ venueId: z.number().nullish() })).handler(async ({ context, input }) => {
    const me = context.me;
    need(me, "compliance", "view");
    const soon = addDays(today(), 30);
    const t = today();
    let rows;
    const sel = { c: certifications, name: user.name, avatarColor: profiles.avatarColor };
    if (can(me, "compliance", "edit")) {
      const vids = input.venueId ? [input.venueId] : me.venueIds;
      const uv = await db.select().from(userVenues).where(inArray(userVenues.venueId, vids.length ? vids : [-1]));
      const ids = [...new Set(uv.map((v) => v.userId))];
      rows = ids.length
        ? await db.select(sel).from(certifications).innerJoin(user, eq(user.id, certifications.userId)).innerJoin(profiles, eq(profiles.userId, user.id)).where(inArray(certifications.userId, ids))
        : [];
    } else {
      rows = await db.select(sel).from(certifications).innerJoin(user, eq(user.id, certifications.userId)).innerJoin(profiles, eq(profiles.userId, user.id)).where(eq(certifications.userId, me.id));
    }
    const files = await loadAttachments("cert", rows.map((r) => r.c.id));
    const actorIds = [...new Set(rows.flatMap((r) => [r.c.submittedBy, r.c.verifiedBy]).filter(Boolean) as string[])];
    const actors = actorIds.length ? await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, actorIds)) : [];
    const nameOf = (id: string | null) => (id ? actors.find((a) => a.id === id)?.name ?? null : null);
    return {
      canEdit: can(me, "compliance", "edit"),
      meId: me.id,
      certs: rows.map((r) => ({
        ...r.c, name: r.name, avatarColor: r.avatarColor,
        attachments: files.get(r.c.id) ?? [],
        submittedByName: nameOf(r.c.submittedBy),
        verifiedByName: nameOf(r.c.verifiedBy),
        selfSubmitted: !!r.c.submittedBy && r.c.submittedBy === r.c.userId,
        state: !r.c.expiresAt ? "valid" : r.c.expiresAt < t ? "expired" : r.c.expiresAt <= soon ? "expiring" : "valid",
      })),
    };
  }),

  /** Managers/admins: add or edit anyone's certificate (in their venues). */
  saveCert: member
    .input(z.object({
      id: z.number().optional(), userId: z.string(), type: z.string().min(1), number: z.string().nullish(), issuedAt: z.string().nullish(), expiresAt: z.string().nullish(), verified: z.boolean(),
      attachments: z.array(attachmentInput).max(3).optional(),
    }))
    .handler(async ({ context, input }) => {
      const me = context.me;
      need(me, "compliance", "edit");
      await assertCertPerson(me, input.userId);
      const { id, attachments: files, ...rest } = input;
      const vals = { ...rest, number: rest.number || null, issuedAt: rest.issuedAt || null, expiresAt: rest.expiresAt || null };
      if (files) await validate(me, "cert", files, id ? await attachmentKeys("cert", id) : []);
      let certId = id;
      if (id) {
        const [before] = await db.select().from(certifications).where(eq(certifications.id, id));
        if (!before) throw new ORPCError("NOT_FOUND");
        await assertCertPerson(me, before.userId);
        const verifiedChange = vals.verified && !before.verified ? { verifiedBy: me.id, verifiedAt: new Date() } : !vals.verified ? { verifiedBy: null, verifiedAt: null } : {};
        await db.update(certifications).set({ ...vals, ...verifiedChange }).where(eq(certifications.id, id));
        if (vals.verified && !before.verified && before.userId !== me.id) {
          sendPush([before.userId], { title: "Certificate verified", body: `${me.name.split(" ")[0]} verified your ${vals.type}.`, url: "/compliance", tag: `cert-${id}` })
            .catch((e) => console.error("[compliance] push failed", e));
        }
      } else {
        const [row] = await db.insert(certifications).values({
          ...vals, submittedBy: me.id, submittedAt: new Date(),
          ...(vals.verified ? { verifiedBy: me.id, verifiedAt: new Date() } : {}),
        }).returning();
        certId = row.id;
      }
      if (files && certId) await setAttachments(me, "cert", certId, files);
      return { ok: true, id: certId };
    }),

  /** Anyone: add or update their own certificate. Always goes back to "awaiting verification". */
  submitMine: member
    .input(z.object({
      id: z.number().optional(), type: z.string().min(1).max(80), number: z.string().max(80).nullish(), issuedAt: z.string().nullish(), expiresAt: z.string().nullish(),
      attachments: z.array(attachmentInput).max(3).default([]),
    }))
    .handler(async ({ context, input }) => {
      const me = context.me;
      need(me, "compliance", "view");
      const { id, attachments: files, ...rest } = input;
      const vals = { ...rest, number: rest.number || null, issuedAt: rest.issuedAt || null, expiresAt: rest.expiresAt || null };
      let certId = id;
      if (id) {
        const [before] = await db.select().from(certifications).where(eq(certifications.id, id));
        if (!before || before.userId !== me.id) throw new ORPCError("FORBIDDEN", { message: "You can only edit your own certificates." });
      }
      if (!files.length) throw new ORPCError("BAD_REQUEST", { message: "Add a photo or PDF of the certificate so a manager can check it." });
      await validate(me, "cert", files, id ? await attachmentKeys("cert", id) : []);
      const pending = { verified: false, verifiedBy: null, verifiedAt: null, submittedBy: me.id, submittedAt: new Date() };
      if (id) await db.update(certifications).set({ ...vals, ...pending }).where(eq(certifications.id, id));
      else certId = (await db.insert(certifications).values({ ...vals, userId: me.id, ...pending }).returning())[0].id;
      await setAttachments(me, "cert", certId as number, files);
      notifyVerifiers(me, vals.type).catch((e) => console.error("[compliance] push failed", e));
      return { ok: true, id: certId };
    }),

  /** Managers: mark a certificate verified (or not) after checking the file. */
  verifyCert: member.input(z.object({ id: z.number(), verified: z.boolean() })).handler(async ({ context, input }) => {
    const me = context.me;
    need(me, "compliance", "edit");
    const [c] = await db.select().from(certifications).where(eq(certifications.id, input.id));
    if (!c) throw new ORPCError("NOT_FOUND");
    await assertCertPerson(me, c.userId);
    await db.update(certifications)
      .set(input.verified ? { verified: true, verifiedBy: me.id, verifiedAt: new Date() } : { verified: false, verifiedBy: null, verifiedAt: null })
      .where(eq(certifications.id, input.id));
    if (input.verified && c.userId !== me.id) {
      sendPush([c.userId], { title: "Certificate verified", body: `${me.name.split(" ")[0]} verified your ${c.type}.`, url: "/compliance", tag: `cert-${c.id}` })
        .catch((e) => console.error("[compliance] push failed", e));
    }
    return { ok: true };
  }),

  deleteCert: member.input(z.object({ id: z.number() })).handler(async ({ context, input }) => {
    const me = context.me;
    const [c] = await db.select().from(certifications).where(eq(certifications.id, input.id));
    if (!c) return { ok: true };
    // Staff may remove their own certificate while it's still awaiting verification.
    const ownPending = c.userId === me.id && !c.verified;
    if (!ownPending) {
      need(me, "compliance", "edit");
      await assertCertPerson(me, c.userId);
    }
    await deleteAttachments("cert", [input.id]);
    await db.delete(certifications).where(eq(certifications.id, input.id));
    return { ok: true };
  }),
};
