import { createContext, useContext, type ReactNode } from "react";
import type { useMeQuery } from "@/queries/me";
import { atLeast, type Level, type ModuleKey } from "../../shared/modules";

export type Me = NonNullable<ReturnType<typeof useMeQuery>["data"]>;

const MeCtx = createContext<Me | null>(null);

export function MeProvider({ me, children }: { me: Me; children: ReactNode }) {
  return <MeCtx.Provider value={me}>{children}</MeCtx.Provider>;
}

export function useMe() {
  const me = useContext(MeCtx);
  if (!me) throw new Error("useMe outside provider");
  return me;
}

/** Permission check helper for UI. */
export function useCan() {
  const me = useMe();
  return (mod: ModuleKey, level: Level = "view") => atLeast(me.perms[mod], level);
}

export function canOpenUsersAccess(me: Me) {
  return me.role === "admin" || (me.role === "manager" && (me.perms.onboarding === "edit" || me.perms.events === "edit"));
}
