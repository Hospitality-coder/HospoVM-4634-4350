import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { authed } from "../middleware/auth";
import { db } from "../database";
import { chatGroups, chatMembers, pushSubscriptions } from "../database/schema";
import { publicEmail } from "../../shared/identity";

/** The signed-in person's own account: connected devices, chat alert preferences. */
export const account = {
  get: authed.handler(async ({ context }) => {
    const me = context.me;
    const devices = await db
      .select({ id: pushSubscriptions.id, endpoint: pushSubscriptions.endpoint, device: pushSubscriptions.device, createdAt: pushSubscriptions.createdAt, lastUsedAt: pushSubscriptions.lastUsedAt })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, me.id))
      .orderBy(desc(pushSubscriptions.id));
    const groups = await db
      .select({ id: chatGroups.id, name: chatGroups.name, color: chatGroups.color, muted: chatMembers.muted })
      .from(chatMembers)
      .innerJoin(chatGroups, eq(chatGroups.id, chatMembers.groupId))
      .where(eq(chatMembers.userId, me.id));
    return {
      name: me.name,
      email: publicEmail(me.email),
      role: me.role,
      position: me.position,
      devices,
      groups: groups.sort((a, b) => a.name.localeCompare(b.name)),
    };
  }),

  /** Disconnect one of your own devices from phone alerts. */
  removeDevice: authed.input(z.object({ id: z.number() })).handler(async ({ context, input }) => {
    await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.id, input.id), eq(pushSubscriptions.userId, context.me.id)));
    return { ok: true };
  }),
};
