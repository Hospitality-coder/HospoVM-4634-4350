import { z } from "zod";
import { desc, eq, and, inArray } from "drizzle-orm";
import { member } from "../middleware/auth";
import { db } from "../database";
import { announcements as ann, announcementReads, user, userVenues, profiles, venues, onboardingAssignments } from "../database/schema";
import { need, can, computePerms } from "../lib/permissions";
import { sendPush } from "../lib/push";
import type { Role } from "../../shared/modules";
import { ORPCError } from "@orpc/server";
import { attachmentInput, validate, setAttachments, loadAttachments, deleteAttachments, attachmentKeys, kindOf } from "../lib/attachments";

/** Active people who can see an announcement for this venue (null = whole group). */
async function audienceFor(venueId: number | null, excludeId: string) {
  const people = await db.select({ userId: profiles.userId, role: profiles.role }).from(profiles).where(eq(profiles.active, true));
  const uv = await db.select().from(userVenues);
  const ob = await db.select().from(onboardingAssignments);
  const out: string[] = [];
  for (const p of people) {
    if (p.userId === excludeId) continue;
    const atVenue = p.role === "admin" || !venueId || uv.some((u) => u.userId === p.userId && u.venueId === venueId);
    if (!atVenue) continue;
    const a = ob.find((o) => o.userId === p.userId);
    const locked = p.role === "staff" && !!a?.isOnboarding && a.status !== "approved";
    const perms = await computePerms(p.userId, p.role as Role, locked);
    if (perms.announcements !== "none") out.push(p.userId);
  }
  return out;
}

export const announcements = {
  list: member.handler(async ({ context }) => {
    const me = context.me;
    need(me, "announcements", "view");
    const editor = can(me, "announcements", "edit");
    const rows = await db
      .select({ a: ann, author: user.name })
      .from(ann)
      .leftJoin(user, eq(user.id, ann.authorId))
      .orderBy(desc(ann.createdAt));
    const visible = rows.filter((r) => !r.a.venueId || me.venueIds.includes(r.a.venueId));
    const reads = await db.select().from(announcementReads);
    const uv = editor ? await db.select().from(userVenues) : [];
    const files = await loadAttachments("announcement", visible.map((r) => r.a.id));
    const activeIds = editor ? new Set((await db.select({ userId: profiles.userId }).from(profiles).where(eq(profiles.active, true))).map((p) => p.userId)) : new Set<string>();
    return {
      canEdit: editor,
      items: visible
        .sort((x, y) => Number(y.a.pinned) - Number(x.a.pinned))
        .map((r) => {
          const rr = reads.filter((x) => x.announcementId === r.a.id);
          const audience = editor
            ? new Set(uv.filter((u) => activeIds.has(u.userId) && (!r.a.venueId || u.venueId === r.a.venueId)).map((u) => u.userId)).size
            : null;
          return {
            ...r.a, author: r.author,
            attachments: files.get(r.a.id) ?? [],
            read: rr.some((x) => x.userId === me.id),
            readCount: editor ? rr.length : null,
            audience,
          };
        }),
    };
  }),

  readers: member.input(z.object({ id: z.number() })).handler(async ({ context, input }) => {
    need(context.me, "announcements", "edit");
    return db
      .select({ name: user.name, readAt: announcementReads.readAt })
      .from(announcementReads)
      .innerJoin(user, eq(user.id, announcementReads.userId))
      .where(eq(announcementReads.announcementId, input.id));
  }),

  markRead: member.input(z.object({ ids: z.array(z.number()) })).handler(async ({ context, input }) => {
    need(context.me, "announcements", "view");
    if (!input.ids.length) return { ok: true };
    const existing = await db
      .select()
      .from(announcementReads)
      .where(and(eq(announcementReads.userId, context.me.id), inArray(announcementReads.announcementId, input.ids)));
    const todo = input.ids.filter((id) => !existing.some((e) => e.announcementId === id));
    if (todo.length) await db.insert(announcementReads).values(todo.map((announcementId) => ({ announcementId, userId: context.me.id })));
    return { ok: true };
  }),

  save: member
    .input(z.object({
      id: z.number().optional(), title: z.string().min(1), body: z.string().default(""), venueId: z.number().nullish(), pinned: z.boolean().default(false),
      attachments: z.array(attachmentInput).max(8).default([]),
    }))
    .handler(async ({ context, input }) => {
      need(context.me, "announcements", "edit");
      const { id, attachments: files, ...rest } = input;
      rest.body = rest.body.trim();
      if (!rest.body && !files.length) throw new ORPCError("BAD_REQUEST", { message: "Write a message or attach something." });
      await validate(context.me, "announcement", files, id ? await attachmentKeys("announcement", id) : []);
      const data = { ...rest, venueId: rest.venueId ?? null };
      if (data.venueId && !context.me.venueIds.includes(data.venueId)) data.venueId = null;
      if (context.me.role !== "admin" && !data.venueId) data.venueId = context.me.venueIds[0] ?? null;
      if (id) {
        await db.update(ann).set(data).where(eq(ann.id, id));
        await setAttachments(context.me, "announcement", id, files);
        return { ok: true, id, venueId: data.venueId, notified: null };
      }
      const [row] = await db.insert(ann).values({ ...data, authorId: context.me.id }).returning();
      if (files.length) await setAttachments(context.me, "announcement", row.id, files);
      const kinds = files.map((f) => kindOf(f.mime));
      const tag = kinds.includes("image") ? " (photo)" : kinds.includes("video") ? " (video)" : kinds.includes("audio") ? " (voice note)" : "";
      // Every new announcement goes out as a phone notification to its audience.
      const people = await audienceFor(row.venueId, context.me.id);
      const [v] = row.venueId ? await db.select({ name: venues.shortName }).from(venues).where(eq(venues.id, row.venueId)) : [];
      const res = await sendPush(people, {
        title: `${row.pinned ? "Pinned · " : ""}${row.title}`,
        body: `${v ? `${v.name} · ` : ""}${row.body || "New announcement"}${tag}`,
        url: `/announcements#a${row.id}`,
        tag: `announcement-${row.id}`,
      });
      return { ok: true, id: row.id, venueId: row.venueId, notified: { people: people.length, devices: res.sent } };
    }),

  remove: member.input(z.object({ id: z.number() })).handler(async ({ context, input }) => {
    need(context.me, "announcements", "edit");
    await deleteAttachments("announcement", [input.id]);
    await db.delete(ann).where(eq(ann.id, input.id));
    return { ok: true };
  }),
};
