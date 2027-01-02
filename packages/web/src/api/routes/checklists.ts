import { z } from "zod";
import { and, eq, desc, inArray } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { member } from "../middleware/auth";
import { db } from "../database";
import { checklists as cl, checklistRuns, checklistRunDetails, checklistProofUploads, user } from "../database/schema";
import { need, can, scopeVenues, type Me } from "../lib/permissions";
import { today } from "../lib/dates";
import { objectSize, presignGet, presignPut } from "../lib/s3";
import { validTakingsDate } from "../../shared/takings";

const itemZ = z.object({ id: z.string(), text: z.string().min(1), section: z.string().default("General") });
const answerZ = z.record(z.string(), z.enum(["yes", "no", "na"]));

const venueZ = z.number().int().positive();
const dayZ = z.string().refine(validTakingsDate);
const runKey = z.object({ checklistId: z.number().int().positive(), venueId: venueZ, date: dayZ.optional() });
const REVIEW_TTL = 90 * 24 * 60 * 60 * 1000;
const prefix = "private/checklist-proofs/";
const proofBucket = () => process.env.CHECKLIST_PROOF_BUCKET ?? "";
const proofReady = () => Boolean(proofBucket()) && process.env.CHECKLIST_PROOF_RETENTION_READY === "true";
const proofKey = (id: string) => `${prefix}${id}.jpg`;
const canReview = (me: Me) => me.role !== "staff" && can(me, "checklists", "edit");
const canDesign = (me: Me) => me.role === "admin";
const categoriesFor = (c: Pick<typeof cl.$inferSelect, "categories" | "items">) =>
  [...new Set([...(c.categories ?? []), ...c.items.map((i) => i.section || "General")])];
function needTemplateEditor(me: Me) {
  if (!canReview(me)) throw new ORPCError("FORBIDDEN");
}
const proofMsRemaining = (date: Date) => date.getTime() + REVIEW_TTL - Date.now();
const applies = (c: typeof cl.$inferSelect, venueId: number, me: Me) => (c.venueId == null || c.venueId === venueId) && (c.active || can(me, "checklists", "edit"));
function needReview(me: Me) {
  if (!canReview(me)) throw new ORPCError("FORBIDDEN");
}

export const checklists = {
  today: member.input(z.object({ venueId: venueZ, date: dayZ.optional() })).handler(async ({ context, input }) => {
    need(context.me, "checklists", "view");
    scopeVenues(context.me, input.venueId);
    const d = input.date ?? today();
    const list = (await db.select().from(cl)).filter((c) => (c.active || can(context.me, "checklists", "edit")) && (!c.venueId || c.venueId === input.venueId));
    const runs = await db
      .select({ r: checklistRuns, name: user.name })
      .from(checklistRuns).leftJoin(user, eq(user.id, checklistRuns.userId))
      .where(and(eq(checklistRuns.venueId, input.venueId), eq(checklistRuns.date, d)));
    const runIds = runs.map(({ r }) => r.id);
    const details = runIds.length ? await db.select().from(checklistRunDetails).where(inArray(checklistRunDetails.runId, runIds)) : [];
    const proofIds = details.flatMap((x) => Object.values(x.proofIds));
    const proofRows = proofIds.length ? await db.select().from(checklistProofUploads).where(inArray(checklistProofUploads.id, proofIds)) : [];
    const proofLookup = new Map(proofRows.map((p) => [p.id, p]));
    return {
      date: d, canReview: canReview(context.me),
      proofEnabled: proofReady(),
      canEdit: can(context.me, "checklists", "edit"),
      canCreate: canReview(context.me),
      canDesign: canDesign(context.me),
      items: list.sort((a, b) => a.dueTime.localeCompare(b.dueTime)).map((c) => {
        const run = runs.find((r) => r.r.checklistId === c.id);
        const detail = details.find((x) => x.runId === run?.r.id);
        const photoItems = Object.entries(detail?.proofIds ?? {}).flatMap(([itemId, id]) => {
          const proof = proofLookup.get(id);
          return proof && (canReview(context.me) || proof.userId === context.me.id) && proofMsRemaining(proof.createdAt) > 1000 ? [itemId] : [];
        });
        return { ...c, categories: categoriesFor(c), canEditTemplate: canDesign(context.me) || (canReview(context.me) && c.venueId !== null), run: run ? { ...run.r, by: run.name, answeredAt: detail?.answeredAt ?? {}, photoItems } : null };
      }),
    };
  }),

  proofUpload: member.input(runKey.extend({ itemId: z.string().min(1).max(200), bytes: z.number().int().positive().max(4 * 1024 * 1024) }))
    .handler(async ({ context, input }) => {
      const me = context.me;
      need(me, "checklists", "view");
      scopeVenues(me, input.venueId);
      if (!proofReady()) throw new ORPCError("SERVICE_UNAVAILABLE", { message: "Shared photo storage is not available yet." });
      const date = input.date ?? today();
      if (date > today()) throw new ORPCError("BAD_REQUEST", { message: "Choose today or an earlier checklist date." });
      const [c] = await db.select().from(cl).where(eq(cl.id, input.checklistId));
      if (!c || !applies(c, input.venueId, me) || !c.items.some((x) => x.id === input.itemId)) throw new ORPCError("NOT_FOUND");
      const [run] = await db.select({ status: checklistRuns.status }).from(checklistRuns).where(and(eq(checklistRuns.checklistId, c.id), eq(checklistRuns.venueId, input.venueId), eq(checklistRuns.date, date)));
      if (run?.status === "submitted" && !can(me, "checklists", "edit")) throw new ORPCError("BAD_REQUEST", { message: "Already submitted." });
      const id = crypto.randomUUID();
      const url = await presignPut(proofKey(id), "image/jpeg", input.bytes, false, proofBucket());
      await db.insert(checklistProofUploads).values({ id, userId: me.id, venueId: input.venueId, checklistId: c.id, date, itemId: input.itemId, bytes: input.bytes, createdAt: new Date() });
      return { id, url };
    }),

  proofView: member.input(z.object({ runId: z.number().int().positive(), venueId: venueZ, itemId: z.string().min(1).max(200) }))
    .handler(async ({ context, input }) => {
      const me = context.me;
      need(me, "checklists", "view");
      scopeVenues(me, input.venueId);
      const [r] = await db.select({ proofIds: checklistRunDetails.proofIds }).from(checklistRuns)
        .innerJoin(checklistRunDetails, eq(checklistRuns.id, checklistRunDetails.runId))
        .where(and(eq(checklistRuns.id, input.runId), eq(checklistRuns.venueId, input.venueId)));
      const id = r && Object.hasOwn(r.proofIds, input.itemId) ? r.proofIds[input.itemId] : null;
      const [proof] = id ? await db.select().from(checklistProofUploads).where(eq(checklistProofUploads.id, id)) : [];
      if (!proofBucket() || !proof || (!canReview(me) && proof.userId !== me.id)) throw new ORPCError("NOT_FOUND");
      const expiresIn = Math.min(300, Math.floor(proofMsRemaining(proof.createdAt) / 1000));
      if (expiresIn < 1) throw new ORPCError("NOT_FOUND", { message: "The photo has expired." });
      return { url: await presignGet(proofKey(proof.id), "checklist-proof.jpg", { expiresIn, cacheControl: "private, no-store", bucket: proofBucket() }) };
    }),

  saveRun: member.input(runKey.extend({ answers: answerZ, submit: z.boolean().default(false),
    answeredAt: z.record(z.string(), z.number().int().positive()).optional(),
    proofChanges: z.record(z.string(), z.string().uuid().nullable()).optional(),
  })).handler(async ({ context, input }) => {
    const me = context.me;
    need(me, "checklists", "view");
    scopeVenues(me, input.venueId);
    const d = input.date ?? today();
    const [c] = await db.select().from(cl).where(eq(cl.id, input.checklistId));
    if (!c || !applies(c, input.venueId, me)) throw new ORPCError("NOT_FOUND");
    const submittedAt = input.submit ? new Date() : null;
    const itemIds = new Set(c.items.map((i) => i.id));
    const answers = Object.fromEntries(Object.entries(input.answers).filter(([id]) => itemIds.has(id)));
    if (input.submit && c.items.some((i) => !Object.hasOwn(answers, i.id))) {
      throw new ORPCError("BAD_REQUEST", { message: "Answer every item before submitting." });
    }
    const changes = Object.entries(input.proofChanges ?? {});
    if (changes.some(([id]) => !itemIds.has(id))) throw new ORPCError("BAD_REQUEST", { message: "This checklist changed. Reopen it and try again." });
    const ids = changes.flatMap(([, id]) => id ? [id] : []);
    const proofRows = ids.length ? await db.select().from(checklistProofUploads).where(inArray(checklistProofUploads.id, ids)) : [];
    await Promise.all(changes.flatMap(([itemId, id]) => id ? [(async () => {
      const p = proofRows.find((x) => x.id === id);
      if (!p || p.userId !== me.id || p.checklistId !== c.id || p.venueId !== input.venueId || p.date !== d || p.itemId !== itemId || proofMsRemaining(p.createdAt) <= 0
          || !proofBucket() || await objectSize(proofKey(id), proofBucket()) !== p.bytes) throw new ORPCError("BAD_REQUEST", { message: "A proof photo wasn’t uploaded for this task. Reattach it and try again." });
    })()] : []));
    await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(checklistRuns).where(and(eq(checklistRuns.checklistId, c.id), eq(checklistRuns.venueId, input.venueId), eq(checklistRuns.date, d)));
      if (existing?.status === "submitted" && !can(me, "checklists", "edit")) throw new ORPCError("BAD_REQUEST", { message: "Already submitted." });
      const [detail] = existing ? await tx.select().from(checklistRunDetails).where(eq(checklistRunDetails.runId, existing.id)) : [];
      const proofIds = new Map(Object.entries(detail?.proofIds ?? {}).filter(([id]) => itemIds.has(id)));
      const removalIds = changes.flatMap(([itemId, id]) => !id && proofIds.has(itemId) ? [proofIds.get(itemId)!] : []);
      const removals = removalIds.length && !canReview(me) ? await tx.select().from(checklistProofUploads).where(inArray(checklistProofUploads.id, removalIds)) : [];
      for (const [itemId, id] of changes) {
        if (id) proofIds.set(itemId, id);
        else if (canReview(me) || removals.some((p) => p.id === proofIds.get(itemId) && p.userId === me.id)) proofIds.delete(itemId);
      }
      const now = Date.now();
      const answeredAt = Object.fromEntries(Object.entries(answers).flatMap(([id, answer]) => {
        const clickedAt = Object.hasOwn(input.answeredAt ?? {}, id) ? input.answeredAt?.[id] : undefined;
        if (existing?.answers[id] === answer && detail?.answeredAt[id]) return [[id, detail.answeredAt[id]]];
        if (!clickedAt && existing?.answers[id] === answer) return []; // legacy answer with no recorded time
        return [[id, clickedAt && clickedAt <= now && clickedAt >= now - REVIEW_TTL ? clickedAt : now]];
      }));
      const data = { answers, userId: me.id, status: input.submit ? "submitted" : "draft", submittedAt };
      const [saved] = existing ? await tx.update(checklistRuns).set(data).where(eq(checklistRuns.id, existing.id)).returning({ id: checklistRuns.id })
        : await tx.insert(checklistRuns).values({ ...data, checklistId: c.id, venueId: input.venueId, date: d }).returning({ id: checklistRuns.id });
      const metadata = { checklistName: c.name, items: c.items, proofIds: Object.fromEntries(proofIds), answeredAt };
      await tx.insert(checklistRunDetails).values({ runId: saved.id, ...metadata }).onConflictDoUpdate({ target: checklistRunDetails.runId, set: metadata });
    });
    return { ok: true, date: d };
  }),

  history: member.input(z.object({ venueId: venueZ })).handler(async ({ context, input }) => {
    needReview(context.me);
    scopeVenues(context.me, input.venueId);
    const rows = await db
      .select({ r: checklistRuns, name: user.name, checklist: cl.name, items: cl.items, detail: checklistRunDetails })
      .from(checklistRuns).innerJoin(cl, eq(cl.id, checklistRuns.checklistId)).leftJoin(user, eq(user.id, checklistRuns.userId))
      .leftJoin(checklistRunDetails, eq(checklistRunDetails.runId, checklistRuns.id))
      .where(eq(checklistRuns.venueId, input.venueId)).orderBy(desc(checklistRuns.date), desc(checklistRuns.id)).limit(60);
    return rows.map((r) => {
      const vals = Object.values(r.r.answers);
      return { id: r.r.id, date: r.r.date, checklist: r.detail?.checklistName ?? r.checklist, by: r.name, status: r.r.status, submittedAt: r.r.submittedAt, total: (r.detail?.items ?? r.items).length, yes: vals.filter((v) => v === "yes").length, no: vals.filter((v) => v === "no").length, na: vals.filter((v) => v === "na").length };
    });
  }),

  historyDetail: member.input(z.object({ venueId: venueZ, id: z.number().int().positive() })).handler(async ({ context, input }) => {
    needReview(context.me);
    scopeVenues(context.me, input.venueId);
    const [r] = await db.select({ run: checklistRuns, name: cl.name, items: cl.items, detail: checklistRunDetails, by: user.name })
      .from(checklistRuns).innerJoin(cl, eq(cl.id, checklistRuns.checklistId))
      .leftJoin(checklistRunDetails, eq(checklistRunDetails.runId, checklistRuns.id)).leftJoin(user, eq(user.id, checklistRuns.userId))
      .where(and(eq(checklistRuns.id, input.id), eq(checklistRuns.venueId, input.venueId), eq(checklistRuns.status, "submitted")));
    if (!r) throw new ORPCError("NOT_FOUND");
    const proofIds = new Map(Object.entries(r.detail?.proofIds ?? {}));
    const ids = [...proofIds.values()];
    const proofRows = ids.length ? await db.select().from(checklistProofUploads).where(inArray(checklistProofUploads.id, ids)) : [];
    const lookup = new Map(proofRows.map((x) => [x.id, x]));
    const items = [...(r.detail?.items ?? r.items)];
    if (!r.detail) for (const id of Object.keys(r.run.answers).filter((id) => !items.some((i) => i.id === id))) items.push({ id, text: "Task removed from template", section: "Older answers" });
    return { checklist: r.detail?.checklistName ?? r.name, checklistId: r.run.checklistId, date: r.run.date, by: r.by, submittedAt: r.run.submittedAt,
      items: items.map((i) => {
        const id = proofIds.get(i.id);
        const proof = id ? lookup.get(id) : null;
        return { ...i, answer: Object.hasOwn(r.run.answers, i.id) ? r.run.answers[i.id] : null,
          answeredAt: r.detail?.answeredAt[i.id] ? new Date(r.detail.answeredAt[i.id]) : null,
          photo: id ? proof && proofMsRemaining(proof.createdAt) > 1000 ? "available" as const : "expired" as const : null };
      }),
    };
  }),

  save: member
    .input(z.object({ id: venueZ.optional(), name: z.string().trim().min(1), venueId: venueZ.nullish(), dueTime: z.string(),
      categories: z.array(z.string().trim().min(1)).min(1), items: z.array(itemZ).min(1), active: z.boolean().default(true) }))
    .handler(async ({ context: { me }, input }) => {
      needTemplateEditor(me);
      return db.transaction(async (tx) => {
        const old = input.id ? (await tx.select().from(cl).where(eq(cl.id, input.id)))[0] : undefined;
        if (input.id && !old) throw new ORPCError("NOT_FOUND");
        const venueId = input.venueId ?? null;
        if (old ? venueId !== old.venueId : !venueId) throw new ORPCError("BAD_REQUEST", { message: "New checklists need a venue. Existing templates stay at their original venue." });
        if (venueId) scopeVenues(me, venueId);
        else if (!canDesign(me)) throw new ORPCError("FORBIDDEN", { message: "Only admins can edit shared checklists." });
        const { name, dueTime, active, categories } = input;
        const items = input.items.map((item) => ({ ...item, text: item.text.trim(), section: item.section || "General" }));
        const categorySet = new Set(categories.map((label) => label.toLowerCase()));
        if (categorySet.size !== categories.length || new Set(items.map((i) => i.id)).size !== items.length || items.some((i) => !i.id || !i.text || !categories.includes(i.section))) {
          throw new ORPCError("BAD_REQUEST", { message: "Use unique category names and assign each task to a category." });
        }
        if (!canDesign(me)) {
          const before = old ? categoriesFor(old) : ["General"];
          const oldIds = new Set(old?.items.map((i) => i.id));
          const same = (a: unknown[], b: unknown[]) => JSON.stringify(a) === JSON.stringify(b);
          const taskStructureUnchanged = before.every((label) => {
            const existing = old?.items.filter((i) => (i.section || "General") === label).map((i) => i.id) ?? [];
            return same(existing, items.filter((i) => i.section === label).slice(0, existing.length).map((i) => i.id));
          }) && items.filter((i) => oldIds.has(i.id)).length === oldIds.size;
          if (!same(before, categories) || !taskStructureUnchanged || (old && (old.name !== name || old.dueTime !== dueTime || old.active !== active))) {
            throw new ORPCError("FORBIDDEN", { message: "Managers can edit task text and add tasks; only admins can change the template layout or settings." });
          }
        }
        const orderedItems = categories.flatMap((label) => items.filter((i) => i.section === label));
        const data = { name, dueTime, active, categories, items: orderedItems, venueId };
        const [row] = input.id ? await tx.update(cl).set(data).where(eq(cl.id, input.id)).returning({ id: cl.id })
          : await tx.insert(cl).values(data).returning({ id: cl.id });
        return { ok: true, id: row?.id, changed: !!row };
      });
    }),

  remove: member.input(z.object({ id: z.number() })).handler(async ({ context: { me }, input }) => {
    if (!canDesign(me)) throw new ORPCError("FORBIDDEN");
    return db.transaction(async (tx) => {
      const [existingRun] = await tx.select({ id: checklistRuns.id }).from(checklistRuns).where(eq(checklistRuns.checklistId, input.id)).limit(1);
      if (existingRun) throw new ORPCError("CONFLICT", { message: "This checklist has run history. Turn off Active to archive it instead." });
      const [row] = await tx.delete(cl).where(eq(cl.id, input.id)).returning({ venueId: cl.venueId });
      return { ok: true, venueId: row?.venueId, changed: !!row };
    });
  }),
};
