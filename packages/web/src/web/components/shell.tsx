import { useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { Lock, LogOut, Menu, X, ChevronDown, Building2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "@/lib/utils";
import { canOpenUsersAccess, useMe } from "@/lib/me";
import { useVenue } from "@/lib/venue";
import { signOut } from "@/lib/auth";
import { NAV, STAFF_LOCKED_PREVIEW, type NavItem } from "@/lib/nav";
import { Avatar } from "./ui/kit";
import { PushSync } from "./notifications";
import { useLeavePending } from "@/queries/leave";

function useVisibleNav() {
  const me = useMe();
  const enabled = me.modulesEnabled as Record<string, boolean>;
  const groups = NAV.map((g) => ({
    title: g.title,
    items: g.items
      .map((i): (NavItem & { locked?: boolean }) | null => {
        if (i.href === "/onboarding") return me.role === "staff" || me.onboarding ? i : null;
        if (i.href === "/onboarding/review" && me.role === "staff") return null;
        if (i.href === "/admin/users") return canOpenUsersAccess(me) ? i : null;
        if (i.managementOnly && me.role === "staff") return null;
        if (i.adminOnly) return me.role === "admin" ? i : null;
        if (!i.module) return i;
        if (i.alternateModule && enabled[i.alternateModule] !== false && me.perms[i.alternateModule] !== "none") return i;
        if (enabled[i.module] === false) return null;
        if (i.soon) return me.role === "staff" ? null : i;
        const lvl = me.perms[i.module];
        if (lvl !== "none") return i;
        if (me.onboardingLocked && STAFF_LOCKED_PREVIEW.includes(i.module)) return { ...i, locked: true };
        return null;
      })
      .filter((x): x is NavItem & { locked?: boolean } => !!x),
  })).filter((g) => g.items.length);

  return groups;
}

function VenueSwitcher() {
  const me = useMe();
  const { venues, venueId, setVenueId, venue } = useVenue();
  const [open, setOpen] = useState(false);
  const multi = venues.length > 1;
  return (
    <div className="relative px-4">
      <button
        disabled={!multi}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2.5 rounded-[10px] border border-white/10 bg-white/[0.04] px-3 py-2.5 text-left transition hover:bg-white/[0.07] disabled:cursor-default"
      >
        <span className="grid size-7 shrink-0 place-items-center rounded-md" style={{ background: venue?.brand === "davids" ? "#160F3F" : venue ? "#D7261E" : "#B8924A" }}>
          <Building2 className="size-3.5 text-white" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[10px] font-semibold uppercase tracking-[.14em] text-[#a89b8a]">Viewing</span>
          <span className="block truncate text-[13px] font-medium text-[#f3ebdf]">{venue ? venue.name : "Whole group"}</span>
        </span>
        {multi && <ChevronDown className={cn("size-4 text-[#a89b8a] transition", open && "rotate-180")} />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="absolute inset-x-4 top-full z-20 mt-1.5 overflow-hidden rounded-[10px] border border-white/10 bg-[#1d1713] shadow-2xl"
          >
            {(me.teamViews && me.role === "staff" ? venues : [{ id: null as number | null, name: "Whole group", brand: "group" }, ...venues]).map((v) => (
              <button
                key={v.id ?? "all"}
                onClick={() => {
                  setVenueId(v.id);
                  setOpen(false);
                }}
                className={cn("flex w-full items-center gap-2 px-3 py-2.5 text-left text-[13px] text-[#e8dfd2] hover:bg-white/5", v.id === venueId && "bg-white/[0.06] text-white")}
              >
                <span className="size-2 rounded-full" style={{ background: v.brand === "davids" ? "#7c74c9" : v.brand === "group" ? "#B8924A" : "#D7261E" }} />
                {v.name}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  const me = useMe();
  const groups = useVisibleNav();
  const [loc] = useLocation();
  const { venue } = useVenue();
  const isActive = (href: string) => (href === "/" ? loc === "/" : loc === href || loc.startsWith(href + "/"));
  const leavePending = useLeavePending(me.perms.leave === "edit" && !me.onboardingLocked).data?.count ?? 0;
  const badge = (href: string) => (href === "/leave" ? leavePending : 0);

  return (
    <div className="flex h-full flex-col bg-[var(--side)] text-[#e8dfd2] transition-colors duration-500">
      <div className="px-5 pt-6 pb-5">
        {venue?.brand === "davids" ? (
          <img src="/images/davids-logo.png" alt="David's" className="h-12 w-auto" />
        ) : (
          <img src="/images/ot-logo.png" alt="Oriental Teahouse" className="h-9 w-auto" />
        )}
        <div className="mt-3 flex items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[.2em] text-gold">Group Management</span>
          <span className="h-px flex-1 bg-gold/30" />
        </div>
      </div>
      <VenueSwitcher />
      <nav className="scroll-thin mt-4 flex-1 overflow-y-auto px-3 pb-4">
        {groups.map((g) => (
          <div key={g.title} className="mt-4 first:mt-0">
            <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[.16em] text-[#8a7d6d]">{g.title}</div>
            {g.items.map((i) => {
              const Icon = i.icon;
              const active = isActive(i.href);
              if (i.locked) {
                return (
                  <div key={i.href} title="Unlocks when onboarding is complete" className="group flex cursor-not-allowed items-center gap-3 rounded-[9px] px-3 py-2 text-[13px] text-[#6f6458]">
                    <Icon className="size-4" />
                    <span className="flex-1 truncate">{i.label}</span>
                    <Lock className="size-3.5" />
                  </div>
                );
              }
              return (
                <Link
                  key={i.href}
                  href={i.href}
                  onClick={onNavigate}
                  className={cn(
                    "relative flex items-center gap-3 rounded-[9px] px-3 py-2 text-[13px] transition",
                    active ? "bg-white/[0.07] text-white" : "text-[#cfc4b4] hover:bg-white/[0.04] hover:text-white",
                    i.soon && "text-[#8a7d6d]",
                  )}
                >
                  {active && <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-full bg-venue" style={{ background: venue?.brand === "davids" ? "#8b84d6" : undefined }} />}
                  <Icon className={cn("size-4", active ? "text-gold" : "")} />
                  <span className="flex-1 truncate">{i.label}</span>
                  {badge(i.href) > 0 && (
                    <span title="Awaiting your approval" className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-cinnabar px-1 text-[10.5px] font-semibold text-white tabular-nums">{badge(i.href)}</span>
                  )}
                  {i.soon && <span className="rounded-full border border-white/10 px-1.5 py-px text-[9.5px] uppercase tracking-wider text-[#8a7d6d]">Soon</span>}
                </Link>
              );
            })}
          </div>
        ))}
        {me.onboardingLocked && (
          <div className="mx-3 mt-5 rounded-[10px] border border-gold/25 bg-gold/[0.07] p-3 text-[11.5px] leading-relaxed text-[#d9c9a8]">
            <Lock className="mb-1 size-3.5 text-gold" />
            Locked areas unlock when your onboarding is complete and approved.
          </div>
        )}
      </nav>
      <div className="flex items-center gap-3 border-t border-white/[0.08] px-4 py-4">
        <Link href="/account" onClick={onNavigate} title="My account" className="flex min-w-0 flex-1 items-center gap-3 rounded-[10px] p-1 -m-1 hover:bg-white/[0.05]">
          <Avatar name={me.name} color={me.avatarColor} size={34} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium text-white">{me.name}</div>
            <div className="truncate text-[11px] text-[#a89b8a]">
              <span className="capitalize">{me.role}</span> · My account
            </div>
          </div>
        </Link>
        <button onClick={() => signOut()} title="Sign out" className="rounded-md p-2 text-[#a89b8a] hover:bg-white/5 hover:text-white">
          <LogOut className="size-4" />
        </button>
      </div>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { venue } = useVenue();
  return (
    <div className="paper-texture min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] lg:block">
        <SidebarBody />
      </aside>
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-paper/90 px-4 backdrop-blur lg:hidden">
        <button onClick={() => setOpen(true)} className="rounded-md p-2 text-ink hover:bg-paper-2">
          <Menu className="size-5" />
        </button>
        <div className="rounded-md bg-[var(--side)] px-2.5 py-1.5">
          {venue?.brand === "davids" ? <img src="/images/davids-logo.png" alt="David's" className="h-6 w-auto" /> : <img src="/images/ot-logo.png" alt="Oriental Teahouse" className="h-5 w-auto" />}
        </div>
        <span className="w-9" />
      </header>
      <AnimatePresence>
        {open && (
          <motion.div className="fixed inset-0 z-40 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <button type="button" aria-label="Close menu" className="absolute inset-0 cursor-default bg-ink/60" onClick={() => setOpen(false)} />
            <motion.div className="absolute inset-y-0 left-0 w-[280px]" initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }} transition={{ type: "spring", damping: 30, stiffness: 300 }}>
              <SidebarBody onNavigate={() => setOpen(false)} />
              <button onClick={() => setOpen(false)} className="absolute top-4 right-3 rounded-md p-1.5 text-[#a89b8a] hover:text-white">
                <X className="size-5" />
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <PushSync />
      <main className="lg:pl-[248px]">
        <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-7 sm:py-8">{children}</div>
      </main>
    </div>
  );
}
