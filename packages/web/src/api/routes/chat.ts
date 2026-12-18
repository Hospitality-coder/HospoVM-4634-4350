import { z } from "zod";
import { and, eq, gt, desc, inArray, ne } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { member } from "../middleware/auth";
import { db } from "../database";
import { chatGroups, chatMembers, messages, user, profiles, pushSubscriptions } from "../database/schema";
import { need, can, type Me } from "../lib/permissions";
import { sendPush } from "../lib/push";
import { attachmentInput, validate, setAttachments, loadAttachments, deleteAttachments, kindOf, type Kind } from "../lib/attachments";

/** "a photo" / "3 photos" / "a video" / "a voice message" */
function describeFiles(kinds: Kind[]) {
  if (!kinds.length) return "";
  if (kinds[0] === "video") return "a video";
  if (kinds[0] === "audio") return "a voice message";
  return kinds.length === 1 ? "a photo" : `${kinds.length} photos`;
}

async function assertMember(me: Me, groupId: number) {
  if (me.role === "admin") return;
  const [m] = await db.select().from(chatMembers).where(and(eq(chatMembers.groupId, groupId), eq(chatMembers.userId, me.id)));
  if (!m) throw new ORPCError("FORBIDDEN", { message: "You're not in this group." });
}

async function notifyGroup(groupId: number, sender: Me, body: string, kinds: Kind[] = []) {
  const [g] = await db.select({ name: chatGroups.name }).from(chatGroups).where(eq(chatGroups.id, groupId));
  if (!g) return;
  const rows = await db
    .select({ userId: chatMembers.userId })
    .from(chatMembers)
    .innerJoin(profiles, eq(profiles.userId, chatMembers.userId))
    .where(and(eq(chatMembers.groupId, groupId), eq(chatMembers.muted, false), ne(chatMembers.userId, sender.id), eq(profiles.active, true)));
  if (!rows.length) return;
  await sendPush(
    rows.map((r) => r.userId),
    {
      title: g.name,
      body: body
        ? `${sender.name.split(" ")[0]}: ${body}${kinds.length ? ` (${kinds[0] === "image" ? "photo" : kinds[0] === "video" ? "video" : "voice message"})` : ""}`
        : `${sender.name.split(" ")[0]} sent ${describeFiles(kinds)}`,
      url: `/chat?g=${groupId}`,
      tag: `chat-${groupId}`,
    },
  );
}

export const chat = {
  groups: member.handler(async ({ context }) => {
    const me = context.me;
    need(me, "chat", "view");
    const all = await db.select().from(chatGroups);
    const mem = await db.select().from(chatMembers);
    const mine = me.role === "admin" ? all : all.filter((g) => mem.some((m) => m.groupId === g.id && m.userId === me.id));
    const out = [];
    for (const g of mine) {
      const [last] = await db
        .select({ id: messages.id, body: messages.body, createdAt: messages.createdAt, name: user.name })
        .from(messages).innerJoin(user, eq(user.id, messages.userId))
        .where(eq(messages.groupId, g.id)).orderBy(desc(messages.id)).limit(1);
      const gm = mem.filter((m) => m.groupId === g.id);
      if (last && !last.body) {
        const files = (await loadAttachments("message", [last.id])).get(last.id) ?? [];
        last.body = files.length ? describeFiles(files.map((f) => f.kind)).replace(/^a /, "").replace(/^./, (c) => c.toUpperCase()) : "";
      }
      out.push({
        ...g,
        members: gm.map((m) => m.userId),
        isMember: gm.some((m) => m.userId === me.id),
        muted: gm.find((m) => m.userId === me.id)?.muted ?? false,
        last: last ?? null,
      });
    }
    return {
      canManage: can(me, "chat", "edit"),
      groups: out.sort((a, b) => (b.last?.createdAt?.getTime() ?? 0) - (a.last?.createdAt?.getTime() ?? 0)),
    };
  }),

  messages: member
    .input(z.object({ groupId: z.number(), afterId: z.number().optional() }))
    .handler(async ({ context, input }) => {
      need(context.me, "chat", "view");
      await assertMember(context.me, input.groupId);
      const conds = [eq(messages.groupId, input.groupId)];
      if (input.afterId) conds.push(gt(messages.id, input.afterId));
      const rows = await db
        .select({ m: messages, name: user.name, avatarColor: profiles.avatarColor, position: profiles.position })
        .from(messages).innerJoin(user, eq(user.id, messages.userId)).innerJoin(profiles, eq(profiles.userId, messages.userId))
        .where(and(...conds)).orderBy(desc(messages.id)).limit(200);
      const files = await loadAttachments("message", rows.map((r) => r.m.id));
      return rows.reverse().map((r) => ({
        ...r.m, name: r.name, avatarColor: r.avatarColor, position: r.position, mine: r.m.userId === context.me.id,
        attachments: files.get(r.m.id) ?? [],
      }));
    }),

  send: member
    .input(z.object({ groupId: z.number(), body: z.string().max(4000).default(""), attachments: z.array(attachmentInput).max(8).default([]) }))
    .handler(async ({ context, input }) => {
      need(context.me, "chat", "view");
      await assertMember(context.me, input.groupId);
      const body = input.body.trim();
      if (!body && !input.attachments.length) throw new ORPCError("BAD_REQUEST", { message: "Type a message or attach something." });
      await validate(context.me, "message", input.attachments);
      const [row] = await db.insert(messages).values({ groupId: input.groupId, userId: context.me.id, body }).returning();
      if (input.attachments.length) await setAttachments(context.me, "message", row.id, input.attachments);
      const kinds = input.attachments.map((a) => kindOf(a.mime) as Kind);
      // Phone alert for everyone else in the group who hasn't muted it. Fire-and-forget so sending stays instant.
      notifyGroup(input.groupId, context.me, row.body, kinds).catch((e) => console.error("[chat] push failed", e));
      return row;
    }),

  /** Turn phone alerts for one group on/off for the caller. */
  setMute: member.input(z.object({ groupId: z.number(), muted: z.boolean() })).handler(async ({ context, input }) => {
    need(context.me, "chat", "view");
    const res = await db
      .update(chatMembers)
      .set({ muted: input.muted })
      .where(and(eq(chatMembers.groupId, input.groupId), eq(chatMembers.userId, context.me.id)))
      .returning();
    if (!res.length) throw new ORPCError("BAD_REQUEST", { message: "You're not a member of this group." });
    return { ok: true };
  }),

  /** Who's in a group and whether their device alerts are on. */
  members: member.input(z.object({ groupId: z.number() })).handler(async ({ context, input }) => {
    need(context.me, "chat", "view");
    await assertMember(context.me, input.groupId);
    const rows = await db
      .select({ id: user.id, name: user.name, position: profiles.position, avatarColor: profiles.avatarColor, muted: chatMembers.muted })
      .from(chatMembers)
      .innerJoin(user, eq(user.id, chatMembers.userId))
      .innerJoin(profiles, eq(profiles.userId, chatMembers.userId))
      .where(and(eq(chatMembers.groupId, input.groupId), eq(profiles.active, true)));
    const ids = rows.map((r) => r.id);
    const subs = ids.length ? await db.select({ userId: pushSubscriptions.userId }).from(pushSubscriptions).where(inArray(pushSubscriptions.userId, ids)) : [];
    return rows
      .map((r) => ({ ...r, alerts: !r.muted && subs.some((s) => s.userId === r.id), me: r.id === context.me.id }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }),

  saveGroup: member
    .input(z.object({ id: z.number().optional(), name: z.string().min(1), description: z.string().nullish(), color: z.string().default("#D7261E"), memberIds: z.array(z.string()) }))
    .handler(async ({ context, input }) => {
      need(context.me, "chat", "edit");
      const { id, memberIds, ...rest } = input;
      let gid = id;
      if (gid) await db.update(chatGroups).set(rest).where(eq(chatGroups.id, gid));
      else gid = (await db.insert(chatGroups).values({ ...rest, createdBy: context.me.id }).returning())[0].id;
      const ids = [...new Set([...memberIds, context.me.id])];
      // Keep each member's mute choice when the group is edited.
      const before = await db.select().from(chatMembers).where(eq(chatMembers.groupId, gid));
      await db.delete(chatMembers).where(eq(chatMembers.groupId, gid));
      const valid = ids.length ? await db.select({ id: user.id }).from(user).where(inArray(user.id, ids)) : [];
      if (valid.length) {
        await db.insert(chatMembers).values(valid.map((u) => ({ groupId: gid as number, userId: u.id, muted: before.find((b) => b.userId === u.id)?.muted ?? false })));
      }
      return { id: gid };
    }),

  deleteGroup: member.input(z.object({ id: z.number() })).handler(async ({ context, input }) => {
    need(context.me, "chat", "edit");
    const ids = (await db.select({ id: messages.id }).from(messages).where(eq(messages.groupId, input.id))).map((m) => m.id);
    await deleteAttachments("message", ids);
    await db.delete(chatGroups).where(eq(chatGroups.id, input.id));
    return { ok: true };
  }),

  people: member.handler(async ({ context }) => {
    need(context.me, "chat", "edit");
    return db
      .select({ id: user.id, name: user.name, position: profiles.position, avatarColor: profiles.avatarColor })
      .from(user).innerJoin(profiles, eq(profiles.userId, user.id)).where(eq(profiles.active, true));
  }),
};
