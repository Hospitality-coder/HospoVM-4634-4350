import { teamViewsEnabled } from "../lib/team-views";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { authed } from "../middleware/auth";
import { db } from "../database";
import { profiles, venues } from "../database/schema";
import { auth } from "../auth";
import { workspaceAccess, getWorkspace } from "../lib/billing";
import { getModulesEnabled } from "../lib/permissions";
import { publicEmail } from "../../shared/identity";
import { MIN_PASSWORD } from "../../shared/passwords";

export const me = {
  get: authed.handler(async ({ context }) => {
    const access = await workspaceAccess();
    const ws = await getWorkspace();
    const allVenues = await db.select().from(venues);
    return {
      ...context.me,
      teamViews: teamViewsEnabled(),
      email: publicEmail(context.me.email),
      workspace: { name: ws?.name ?? "Oriental Teahouse Group", active: access.active, mode: access.mode },
      venues: allVenues.filter((v) => context.me.venueIds.includes(v.id)),
      modulesEnabled: await getModulesEnabled(),
    };
  }),

  changePassword: authed
    .input(z.object({ currentPassword: z.string(), newPassword: z.string().min(MIN_PASSWORD) }))
    .handler(async ({ input, context }) => {
      try {
        await auth.api.changePassword({
          body: { currentPassword: input.currentPassword, newPassword: input.newPassword, revokeOtherSessions: false },
          headers: context.headers,
        });
      } catch {
        throw new ORPCError("BAD_REQUEST", { message: "Current password is incorrect." });
      }
      await db.update(profiles).set({ mustChangePassword: false }).where(eq(profiles.userId, context.me.id));
      return { ok: true };
    }),
};
