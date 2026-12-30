import { isManagementCourse } from "../../shared/training-audience";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { member } from "../middleware/auth";
import { db } from "../database";
import { onboardingJourneys, onboardingSteps, onboardingAssignments, onboardingHistory, courses } from "../database/schema";
import { JOURNEY_POSITIONS } from "../../shared/journey-position";
import { needAdmin, scopeVenues } from "../lib/permissions";

import { journeyFileInput, journeyFileMetadata, startJourneyUpload, verifyJourneyFile } from "../lib/journey-files";
import { correctJourneyAnswers, isJourneyLinkUrl } from "../../shared/journey-step";

const linkZ = z.object({ label: z.string().min(1), url: z.string().min(1) });
const quizZ = z.object({ q: z.string().trim().min(1), options: z.array(z.string()).min(2), answer: z.number().int().optional(), answers: z.array(z.number().int()).optional() })
  .refine((q) => {
    const ids = correctJourneyAnswers(q);
    return q.options.filter((o) => o.trim()).length >= 2 && ids.length > 0 && new Set(ids).size === ids.length && ids.every((i) => q.options[i]?.trim());
  }, "Tick at least one valid correct option for each question.")
  .transform(({ q, options, ...selection }) => ({ q, options, answers: correctJourneyAnswers({ q, options, ...selection }).slice().sort((a, b) => a - b) }));
const stepZ = z.object({
  id: z.number().optional(),
  journeyId: z.number(),
  type: z.enum(["document", "video", "course", "quiz", "acknowledge"]),
  title: z.string().min(1),
  body: z.string().default(""),
  links: z.array(z.union([journeyFileInput, linkZ])).default([]),
  videoUrl: z.string().nullish(),
  courseId: z.number().nullish(),
  quiz: z.array(quizZ).nullish(),
  passMark: z.number().min(0).max(100).default(80),
  required: z.boolean().default(true),
});

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Slot = Pick<typeof onboardingJourneys.$inferSelect, "venueId" | "position" | "stageOrder">;
const samePath = (a: Slot, b: Slot) => a.venueId === b.venueId && a.position === b.position;
async function ensureStageAvailable(tx: Tx, stage: Slot, except?: number) {
  const active = await tx.select().from(onboardingJourneys).where(eq(onboardingJourneys.active, true));
  if (active.some((j) => j.id !== except && samePath(j, stage) && j.stageOrder === stage.stageOrder)) {
    throw new ORPCError("CONFLICT", { message: stage.stageOrder === 1 ? "This venue and position already have an Onboarding start. Edit that journey or use a later stage number." : "This stage number is already used in this venue and position path." });
  }
}

export const onboardingAdmin = {
  list: member.handler(async ({ context }) => {
    needAdmin(context.me);
    const js = await db.select().from(onboardingJourneys);
    const steps = await db.select().from(onboardingSteps);
    const assigns = await db.select().from(onboardingAssignments);
    return js.sort((a, b) => (a.stageOrder || Infinity) - (b.stageOrder || Infinity) || a.name.localeCompare(b.name)).map((j) => ({
      ...j,
      steps: steps.filter((s) => s.journeyId === j.id).sort((a, b) => a.sortOrder - b.sortOrder),
      people: assigns.filter((a) => a.journeyId === j.id).length,
      awaiting: assigns.filter((a) => a.journeyId === j.id && a.status === "awaiting_approval").length,
    }));
  }),

  courses: member.handler(async ({ context }) => {
    needAdmin(context.me);
    const rows = await db.select({ id: courses.id, title: courses.title, audience: courses.audience }).from(courses);
    return rows.map(({ id, title, audience }) => ({ id, title, managementOnly: isManagementCourse(audience) }));
  }),

  saveJourney: member
    .input(z.object({ id: z.number().optional(), name: z.string().min(1), description: z.string().nullish(), color: z.string().default("#D7261E"), venueId: z.number().int().positive().nullish(), position: z.enum(JOURNEY_POSITIONS).nullish(), stageOrder: z.number().int().min(1).max(10000).optional() }))
    .handler(async ({ context, input }) => {
      needAdmin(context.me);
      if (input.venueId != null) scopeVenues(context.me, input.venueId);
      return db.transaction(async (tx) => {
        const { id, ...rest } = input;
        const [existing] = id ? await tx.select().from(onboardingJourneys).where(eq(onboardingJourneys.id, id)) : [];
        if (id && !existing) throw new ORPCError("NOT_FOUND");
        const stage = { venueId: rest.venueId === undefined ? existing?.venueId ?? null : rest.venueId, position: rest.position === undefined ? existing?.position ?? null : rest.position, stageOrder: rest.stageOrder ?? existing?.stageOrder ?? 1 };
        if (existing?.active !== false) await ensureStageAvailable(tx, stage, id);
        if (id) {
          await tx.update(onboardingJourneys).set({ ...rest, ...stage }).where(eq(onboardingJourneys.id, id));
          return { id };
        }
        const [row] = await tx.insert(onboardingJourneys).values({ ...rest, ...stage }).returning();
        return { id: row.id };
      });
    }),

  setActive: member.input(z.object({ id: z.number(), active: z.boolean() })).handler(async ({ context, input }) => {
    needAdmin(context.me);
    await db.transaction(async (tx) => {
      const [j] = await tx.select().from(onboardingJourneys).where(eq(onboardingJourneys.id, input.id));
      if (!j) throw new ORPCError("NOT_FOUND");
      if (input.active) await ensureStageAvailable(tx, j, j.id);
      await tx.update(onboardingJourneys).set({ active: input.active }).where(eq(onboardingJourneys.id, input.id));
    });
    return { ok: true };
  }),

  duplicate: member.input(z.object({ id: z.number() })).handler(async ({ context, input }) => {
    needAdmin(context.me);
    return db.transaction(async (tx) => {
      const all = await tx.select().from(onboardingJourneys);
      const j = all.find((row) => row.id === input.id);
      if (!j) throw new ORPCError("NOT_FOUND");
      const stageOrder = Math.max(1, ...all.filter((row) => samePath(j, row)).map((row) => row.stageOrder)) + 1;
      const [copy] = await tx.insert(onboardingJourneys).values({ name: `${j.name} (copy)`, description: j.description, color: j.color, venueId: j.venueId, position: j.position, stageOrder }).returning();
      const steps = await tx.select().from(onboardingSteps).where(eq(onboardingSteps.journeyId, j.id));
      if (steps.length) await tx.insert(onboardingSteps).values(steps.map(({ id: _id, ...step }) => ({ ...step, journeyId: copy.id })));
      return { id: copy.id };
    });
  }),

  deleteJourney: member.input(z.object({ id: z.number() })).handler(async ({ context, input }) => {
    needAdmin(context.me);
    const used = await db.select().from(onboardingAssignments).where(eq(onboardingAssignments.journeyId, input.id));
    const past = await db.$count(onboardingHistory, eq(onboardingHistory.journeyId, input.id));
    if (used.length || past) throw new ORPCError("BAD_REQUEST", { message: "Journey is assigned to staff — archive it instead." });
    await db.delete(onboardingJourneys).where(eq(onboardingJourneys.id, input.id));
    return { ok: true };
  }),

  resourceUpload: member.input(journeyFileMetadata.extend({ journeyId: z.number().int().positive() })).handler(async ({ context, input }) => {
    needAdmin(context.me);
    const { journeyId, ...file } = input;
    if (!(await db.$count(onboardingJourneys, eq(onboardingJourneys.id, journeyId)))) throw new ORPCError("NOT_FOUND");
    return startJourneyUpload(file, context.me.id, journeyId);
  }),

  saveStep: member.input(stepZ).handler(async ({ context, input }) => {
    needAdmin(context.me);
    const { id, links: resources, ...rest } = input;
    const [prior] = id ? await db.select().from(onboardingSteps).where(and(eq(onboardingSteps.id, id), eq(onboardingSteps.journeyId, input.journeyId))) : [];
    if (id && !prior) throw new ORPCError("NOT_FOUND");
    const stepVideos = resources.filter((r) => "kind" in r && r.purpose === "step-video");
    if (stepVideos.length > 1 || stepVideos.some((r) => !("kind" in r) || r.contentType !== "video/mp4") || (stepVideos.length > 0 && rest.type !== "video")) {
      throw new ORPCError("BAD_REQUEST", { message: "A Video step can have one main MP4 upload." });
    }
    const videoUrl = rest.videoUrl?.trim() || null;
    if (rest.type === "video" && ((!videoUrl && !stepVideos.length) || (videoUrl && !isJourneyLinkUrl(videoUrl) && videoUrl !== prior?.videoUrl))) {
      throw new ORPCError("BAD_REQUEST", { message: "Enter a video link starting with https:// or http://, or upload an MP4." });
    }
    const links = await Promise.all(resources.map(async (resource) => {
      if ("url" in resource) {
        if (!isJourneyLinkUrl(resource.url) && !prior?.links.some((l) => "url" in l && l.url === resource.url)) {
          throw new ORPCError("BAD_REQUEST", { message: "Extra links must start with https:// or http://." });
        }
        return resource;
      }
      const { receipt, ...file } = resource;
      if (!prior?.links.some((l) => "kind" in l && l.id === file.id && l.filename === file.filename && l.contentType === file.contentType && l.bytes === file.bytes)) {
        await verifyJourneyFile(file, receipt, context.me.id, input.journeyId);
      }
      return file;
    }));
    const data = { ...rest, links, videoUrl: rest.type === "video" ? videoUrl : null, courseId: rest.courseId ?? null, quiz: rest.quiz ?? null };
    if (id) {
      await db.update(onboardingSteps).set(data).where(and(eq(onboardingSteps.id, id), eq(onboardingSteps.journeyId, input.journeyId)));
      return { id };
    }
    const existing = await db.select().from(onboardingSteps).where(eq(onboardingSteps.journeyId, input.journeyId));
    const [row] = await db.insert(onboardingSteps).values({ ...data, sortOrder: existing.length }).returning();
    return { id: row.id };
  }),

  deleteStep: member.input(z.object({ id: z.number() })).handler(async ({ context, input }) => {
    needAdmin(context.me);
    await db.delete(onboardingSteps).where(eq(onboardingSteps.id, input.id));
    return { ok: true };
  }),

  reorder: member.input(z.object({ ids: z.array(z.number()) })).handler(async ({ context, input }) => {
    needAdmin(context.me);
    for (const [i, id] of input.ids.entries()) {
      await db.update(onboardingSteps).set({ sortOrder: i }).where(eq(onboardingSteps.id, id));
    }
    return { ok: true };
  }),
};
