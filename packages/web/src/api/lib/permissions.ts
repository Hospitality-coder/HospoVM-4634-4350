import { profileTeam, type ProfileTeam } from "../../shared/teams";
import { ORPCError } from "@orpc/server";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "../database";
import { profiles, permissions, userVenues, settings, venues, onboardingAssignments, onboardingStageAttempts } from "../database/schema";
import {
  DEFAULT_ROLE_LEVELS, MODULE_KEYS, SENSITIVE, ONBOARDING_OPEN, atLeast,
  type Level, type ModuleKey, type Role,
} from "../../shared/modules";

export type Me = {
  id: string;
  name: string;
  email: string;
  role: Role;
  position: string;
  department: string;
  team: ProfileTeam;
  avatarColor: string;
  mustChangePassword: boolean;
  venueIds: number[];
  perms: Record<ModuleKey, Level>;
  onboarding: { status: string; journeyId: number } | null;
  onboardingLocked: boolean;
};

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const [row] = await db.select().from(settings).where(eq(settings.key, key));
  return (row?.value as T) ?? fallback;
}

export async function setSetting(key: string, value: unknown) {
  await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
}

export async function getRoleDefaults() {
  return getSetting("roleDefaults", DEFAULT_ROLE_LEVELS);
}

export async function getModulesEnabled(): Promise<Record<string, boolean>> {
  return getSetting<Record<string, boolean>>("modulesEnabled", {});
}

/** Computes the effective permission map for a user. */
export async function computePerms(
  userId: string,
  role: Role,
  locked: boolean,
): Promise<Record<ModuleKey, Level>> {
  const enabled = await getModulesEnabled();
  const out = {} as Record<ModuleKey, Level>;
  if (role === "admin") {
    for (const k of MODULE_KEYS) out[k] = enabled[k] === false ? "none" : "edit";
    return out;
  }
  const defaults = await getRoleDefaults();
  const overrides = await db.select().from(permissions).where(eq(permissions.userId, userId));
  const ov = Object.fromEntries(overrides.map((o) => [o.module, o.level as Level]));
  for (const k of MODULE_KEYS) {
    let lvl: Level = (ov[k] ?? defaults[role]?.[k] ?? DEFAULT_ROLE_LEVELS[role][k] ?? "none") as Level;
    if (role === "staff" && SENSITIVE.has(k) && lvl === "edit") lvl = "view";
    if (enabled[k] === false) lvl = "none";
    if (locked && !ONBOARDING_OPEN.includes(k)) lvl = "none";
    out[k] = lvl;
  }
  return out;
}

export async function loadMe(u: { id: string; name: string; email: string }): Promise<Me | null> {
  const [p] = await db.select({ active: profiles.active, role: profiles.role, position: profiles.position, department: profiles.department, team: profiles.team, avatarColor: profiles.avatarColor, mustChangePassword: profiles.mustChangePassword }).from(profiles).where(eq(profiles.userId, u.id));
  if (!p || !p.active) return null;
  const role = p.role as Role;
  let venueIds: number[];
  if (role === "admin") {
    venueIds = (await db.select({ id: venues.id }).from(venues)).map((v) => v.id);
  } else {
    venueIds = (await db.select().from(userVenues).where(eq(userVenues.userId, u.id))).map((v) => v.venueId);
  }
  const [ob] = await db.select().from(onboardingAssignments).where(eq(onboardingAssignments.userId, u.id));
  const mightLock = role === "staff" && !!ob?.isOnboarding && ob.status !== "approved";
  // A restart doesn't revoke access earned by approval of this same onboarding stage.
  const previouslyApproved = mightLock && await db.$count(onboardingStageAttempts, and(eq(onboardingStageAttempts.userId, u.id),
    eq(onboardingStageAttempts.journeyId, ob.journeyId), isNotNull(onboardingStageAttempts.approvedAt)));
  const onboardingLocked = mightLock && !previouslyApproved;
  const perms = await computePerms(u.id, role, onboardingLocked);
  return {
    id: u.id, name: u.name, email: u.email, role,
    position: p.position, department: p.department, team: profileTeam(p.team, p.department), avatarColor: p.avatarColor,
    mustChangePassword: p.mustChangePassword, venueIds, perms,
    onboarding: ob ? { status: ob.status, journeyId: ob.journeyId } : null,
    onboardingLocked,
  };
}

export function can(me: Me, mod: ModuleKey, level: Level = "view") {
  return atLeast(me.perms[mod], level);
}

export function need(me: Me, mod: ModuleKey, level: Level = "view") {
  if (!can(me, mod, level)) {
    throw new ORPCError("FORBIDDEN", { message: `You don't have ${level} access to this area.` });
  }
}

export function needAdmin(me: Me) {
  if (me.role !== "admin") throw new ORPCError("FORBIDDEN", { message: "Admin only." });
}

/** Resolve venue scope: a specific venue (checked) or all the user may see. */
export function scopeVenues(me: Me, venueId?: number | null): number[] {
  if (venueId) {
    if (!me.venueIds.includes(venueId)) throw new ORPCError("FORBIDDEN", { message: "Not your venue." });
    return [venueId];
  }
  return me.venueIds;
}
