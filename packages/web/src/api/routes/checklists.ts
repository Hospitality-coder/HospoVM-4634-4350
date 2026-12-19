import { z } from "zod";
import { and, eq, desc } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { member } from "../middleware/auth";
import { db } from "../database";
import { checklists as cl, checklistRuns, user } from "../database/schema";
import { need, can, scopeVenues } from "../lib/permissions";
import { today } from "../lib/dates";

const itemZ = z.object({ id: z.string(), text: z.string().min(1), section: z.string().default("General") });
const answerZ = z.record(z.string(), z.enum(["yes", "no", "na"]));

export const checklists = {
  today: member.input(z.object({ venueId: z.number(), date: z.string().optional() })).handler(async ({ context, input }) => {
    need(context.me, "checklists", "view");
    scopeVenues(context.me, input.venueId);
    const d = input.date ?? today();
    const list = (await db.select().from(cl)).filter((c) => (c.active || can(context.me, "checklists", "edit")) && (!c.venueId || c.venueId === input.venueId));
    const runs = await db
      .select({ r: checklistRuns, name: user.name })
      .from(checklistRuns).leftJoin(user, eq(user.id, checklistRuns.userId))
      .where(and(eq(checklistRuns.venueId, input.venueId), eq(checklistRuns.date, d)));
    return {
      date: d,
      canEdit: can(context.me, "checklists", "edit"),
      items: list.sort((a, b) => a.dueTime.localeCompare(b.dueTime)).map((c) => {
        const run = runs.find((r) => r.r.checklistId === c.id);
        return { ...c, run: run ? { ...run.r, by: run.name } : null };
      }),
    };
  }),

  saveRun: member
    .input(z.object({ checklistId: z.number(), venueId: z.number(), date: z.string().optional(), answers: answerZ, submit: z.boolean().default(false) }))
    .handler(async ({ context, input }) => {
      need(context.me, "checklists", "view");
      scopeVenues(context.me, input.venueId);
      const d = input.date ?? today();
      const [c] = await db.select().from(cl).where(eq(cl.id, input.checklistId));
      if (!c) throw new ORPCError("NOT_FOUND");
      if (input.submit && c.items.some((i) => !input.answers[i.id])) {
        throw new ORPCError("BAD_REQUEST", { message: "Answer every item before submitting." });
      }
      const [existing] = await db.select().from(checklistRuns).where(and(eq(checklistRuns.checklistId, c.id), eq(checklistRuns.venueId, input.venueId), eq(checklistRuns.date, d)));
      if (existing?.status === "submitted" && !can(context.me, "checklists", "edit")) {
        throw new ORPCError("BAD_REQUEST", { message: "Already submitted." });
      }
      const data = { answers: input.answers, userId: context.me.id, status: input.submit ? "submitted" : "draft", submittedAt: input.submit ? new Date() : null };
      if (existing) await db.update(checklistRuns).set(data).where(eq(checklistRuns.id, existing.id));
      else await db.insert(checklistRuns).values({ ...data, checklistId: c.id, venueId: input.venueId, date: d });
      return { ok: true, date: d };
    }),

  history: member.input(z.object({ venueId: z.number() })).handler(async ({ context, input }) => {
    need(context.me, "checklists", "edit");
    scopeVenues(context.me, input.venueId);
    const rows = await db
      .select({ r: checklistRuns, name: user.name, checklist: cl.name, items: cl.items })
      .from(checklistRuns).innerJoin(cl, eq(cl.id, checklistRuns.checklistId)).leftJoin(user, eq(user.id, checklistRuns.userId))
      .where(eq(checklistRuns.venueId, input.venueId)).orderBy(desc(checklistRuns.date)).limit(60);
    return rows.map((r) => {
      const vals = Object.values(r.r.answers);
      return { id: r.r.id, date: r.r.date, checklist: r.checklist, by: r.name, status: r.r.status, total: r.items.length, yes: vals.filter((v) => v === "yes").length, no: vals.filter((v) => v === "no").length, na: vals.filter((v) => v === "na").length };
    });
  }),

  save: member
    .input(z.object({ id: z.number().optional(), name: z.string().min(1), venueId: z.number().nullish(), dueTime: z.string(), items: z.array(itemZ).min(1), active: z.boolean().default(true) }))
    .handler(async ({ context, input }) => {
      need(context.me, "checklists", "edit");
      const { id, ...rest } = input;
      const data = { ...rest, venueId: rest.venueId ?? null };
      const [row] = id ? await db.update(cl).set(data).where(eq(cl.id, id)).returning({ id: cl.id })
        : await db.insert(cl).values(data).returning({ id: cl.id });
      return { ok: true, id: row?.id, changed: !!row };
    }),

  remove: member.input(z.object({ id: z.number() })).handler(async ({ context, input }) => {
    need(context.me, "checklists", "edit");
    const [row] = await db.delete(cl).where(eq(cl.id, input.id)).returning({ venueId: cl.venueId });
    return { ok: true, venueId: row?.venueId, changed: !!row };
  }),
};
