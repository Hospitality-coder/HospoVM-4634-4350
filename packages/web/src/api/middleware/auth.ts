import { ORPCError } from "@orpc/server";
import { base } from "../__core/app";
import { auth } from "../auth";
import { loadMe } from "../lib/permissions";
import { workspaceAccess } from "../lib/billing";
import { prepareActivity } from "../lib/activity-log";

async function requireUser(headers: Headers) {
  const session = await auth.api.getSession({ headers });
  if (!session) throw new ORPCError("UNAUTHORIZED");
  const me = await loadMe(session.user);
  if (!me) throw new ORPCError("UNAUTHORIZED", { message: "Account inactive." });
  return { user: session.user, me };
}

async function requireWorkspace(me: Awaited<ReturnType<typeof requireUser>>["me"]) {
  const access = await workspaceAccess();
  if (!access.active) {
    throw new ORPCError("PAYMENT_REQUIRED", { status: 402, message: "Subscription inactive." });
  }
  if (me.mustChangePassword) {
    throw new ORPCError("PRECONDITION_FAILED", { status: 412, message: "Change your password first." });
  }
}

/** Also used by private file streams outside RPC. */
export async function requireMember(headers: Headers) {
  const { me } = await requireUser(headers);
  await requireWorkspace(me);
  return me;
}

/** Signed-in user with an active profile (no billing check). */
export const authed = base.use(async ({ context, next }) => next({ context: await requireUser(context.headers) }));

/** Signed in AND the group subscription / access code is active. */
export const member = authed.use(async ({ context, path, next }, input) => {
  await requireWorkspace(context.me);
  const record = await prepareActivity(context.me, path, input);
  const result = await next();
  await record?.(result.output);
  return result;
});
