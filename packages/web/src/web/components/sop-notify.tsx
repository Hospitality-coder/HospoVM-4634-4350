import { useMemo, useState } from "react";
import { BellRing, Building2, Check, Lock, Search, Send, UserRound, Users, Layers } from "lucide-react";
import { useNotifyDoc, useSopAudience, useSopNotices } from "@/queries/hub";
import { dateTime } from "@/lib/format";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { Avatar, Button, ErrorNote, Field, Input, Loading, Modal, Textarea } from "@/components/ui/kit";

type Mode = "everyone" | "venues" | "roles" | "people";
type Role = "admin" | "manager" | "staff";
const ROLE_LABEL: Record<Role, string> = { staff: "Staff", manager: "Managers", admin: "Admins" };
const MODES: { value: Mode; label: string; icon: typeof Users }[] = [
  { value: "everyone", label: "Everyone", icon: Users },
  { value: "venues", label: "Venues", icon: Building2 },
  { value: "roles", label: "Roles", icon: Layers },
  { value: "people", label: "People", icon: UserRound },
];

const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition", on ? "border-ink bg-ink text-[#f3ebdf]" : "border-line bg-card text-ink/80 hover:border-ink/40")}
    >
      {on && <Check className="size-3.5 text-gold" />}
      {children}
    </button>
  );
}

/** Manager sends a phone notification about one procedure to a chosen audience. */
export function NotifyModal({ doc, onClose }: { doc: { id: number; title: string }; onClose: () => void }) {
  const aud = useSopAudience(doc.id);
  const history = useSopNotices(doc.id);
  const notify = useNotifyDoc();
  const [mode, setMode] = useState<Mode>("everyone");
  const [venueIds, setVenueIds] = useState<number[]>([]);
  const [roles, setRoles] = useState<Role[]>(["staff"]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [userIds, setUserIds] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [message, setMessage] = useState(`Please read: ${doc.title}`);

  const people = useMemo(() => aud.data?.people ?? [], [aud.data]);
  const chosen = useMemo(() => {
    switch (mode) {
      case "everyone": return people;
      case "venues": return people.filter((p) => p.venueIds.some((v) => venueIds.includes(v)));
      case "roles": return people.filter((p) => roles.includes(p.role) && (!departments.length || departments.includes(p.department)));
      case "people": return people.filter((p) => userIds.includes(p.id));
    }
  }, [people, mode, venueIds, roles, departments, userIds]);
  const withPush = chosen.filter((p) => p.push).length;
  const rolesPresent = (["staff", "manager", "admin"] as Role[]).filter((r) => people.some((p) => p.role === r));
  const filtered = people.filter((p) => !q || `${p.name} ${p.position} ${p.department}`.toLowerCase().includes(q.toLowerCase()));

  const send = () =>
    notify.mutate(
      { docId: doc.id, message: message.trim(), audience: { mode, venueIds, roles, departments, userIds } },
      {
        onSuccess: (r) => {
          toast(r.devices ? `Sent to ${r.people} ${r.people === 1 ? "person" : "people"} — ${r.devices} device${r.devices === 1 ? "" : "s"} notified` : `Sent to ${r.people} ${r.people === 1 ? "person" : "people"} — it shows as New for them (no phones have notifications on)`);
          onClose();
        },
      },
    );

  return (
    <Modal
      open
      wide
      onClose={onClose}
      eyebrow="Notify staff"
      title={doc.title}
      footer={
        <>
          <div className="mr-auto text-[12.5px]">
            <span className="font-semibold tnum">{chosen.length}</span> {chosen.length === 1 ? "person" : "people"}
            <span className="text-mute"> · <span className="tnum">{withPush}</span> with notifications</span>
          </div>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button icon={<Send className="size-4" />} loading={notify.isPending} disabled={!chosen.length || !message.trim()} onClick={send}>Send</Button>
        </>
      }
    >
      {aud.isLoading && <Loading />}
      {aud.error && <ErrorNote error={aud.error} />}
      {aud.data && (
        <div className="grid gap-4">
          {aud.data.managersOnly && (
            <p className="flex items-start gap-2 rounded-[10px] bg-gold-soft px-3 py-2.5 text-[12.5px] text-[#6d531f]">
              <Lock className="mt-0.5 size-3.5 shrink-0" />
              This channel is managers-only, so only managers and admins can be notified.
            </p>
          )}
          <Field label="Send to">
            <div className="grid grid-cols-4 gap-1 rounded-[11px] border border-line bg-paper-2/70 p-1">
              {MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  aria-pressed={mode === m.value}
                  onClick={() => setMode(m.value)}
                  className={cn("flex flex-col items-center gap-0.5 rounded-[8px] px-1 py-2 text-[12px] font-medium transition sm:flex-row sm:justify-center sm:gap-1.5", mode === m.value ? "bg-card text-ink shadow-sm" : "text-mute hover:text-ink")}
                >
                  <m.icon className="size-4" /> {m.label}
                </button>
              ))}
            </div>
          </Field>

          {mode === "everyone" && <p className="-mt-1 text-[12.5px] text-mute">Everyone at your venues who can read procedures{aud.data.managersOnly ? " (managers and admins)" : ""}.</p>}

          {mode === "venues" && (
            <div className="flex flex-wrap gap-2">
              {aud.data.venues.map((v) => <Chip key={v.id} on={venueIds.includes(v.id)} onClick={() => setVenueIds(toggle(venueIds, v.id))}>{v.name}</Chip>)}
              {aud.data.venues.length === 0 && <p className="text-[12.5px] text-mute">No venues.</p>}
            </div>
          )}

          {mode === "roles" && (
            <div className="grid gap-3">
              <div className="flex flex-wrap gap-2">
                {rolesPresent.map((r) => <Chip key={r} on={roles.includes(r)} onClick={() => setRoles(toggle(roles, r))}>{ROLE_LABEL[r]}</Chip>)}
              </div>
              <div>
                <p className="mb-1.5 text-[12px] font-medium text-ink/80">Department <span className="font-normal text-mute">— optional, leave blank for all</span></p>
                <div className="flex flex-wrap gap-2">
                  {aud.data.departments.map((d) => <Chip key={d} on={departments.includes(d)} onClick={() => setDepartments(toggle(departments, d))}>{d}</Chip>)}
                </div>
              </div>
            </div>
          )}

          {mode === "people" && (
            <div>
              <div className="mb-2 flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-mute" />
                  <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, position or department" className="pl-9" aria-label="Search people" />
                </div>
                {userIds.length > 0 && <Button size="sm" variant="ghost" onClick={() => setUserIds([])}>Clear</Button>}
              </div>
              <div className="max-h-64 overflow-y-auto rounded-[10px] border border-line">
                {filtered.map((p) => {
                  const on = userIds.includes(p.id);
                  return (
                    <button key={p.id} type="button" aria-pressed={on} onClick={() => setUserIds(toggle(userIds, p.id))} className={cn("flex w-full items-center gap-3 border-b border-line/60 px-3 py-2 text-left last:border-0", on ? "bg-gold-soft/60" : "hover:bg-paper-2")}>
                      <span className={cn("grid size-5 shrink-0 place-items-center rounded-[5px] border", on ? "border-ink bg-ink text-gold" : "border-line bg-card")}>{on && <Check className="size-3.5" />}</span>
                      <Avatar name={p.name} color={p.avatarColor} size={28} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium">{p.name}</span>
                        <span className="block truncate text-[11.5px] text-mute">{p.position} · {p.department}</span>
                      </span>
                      {p.push ? <BellRing className="size-3.5 text-jade" aria-label="Notifications on" /> : <span className="text-[10.5px] text-mute/70">Alerts off</span>}
                    </button>
                  );
                })}
                {filtered.length === 0 && <p className="p-3 text-[12.5px] text-mute">No one matches.</p>}
              </div>
            </div>
          )}

          <Field label="Message" hint="Shows on their phone. Up to 200 characters.">
            <Textarea value={message} maxLength={200} onChange={(e) => setMessage(e.target.value)} className="min-h-[72px]" />
          </Field>

          <p className="text-[12px] text-mute">People without notifications turned on still see a <span className="font-medium text-cinnabar">New</span> badge on this procedure until they open it.</p>

          {(history.data?.length ?? 0) > 0 && (
            <div>
              <p className="mb-1.5 text-[12px] font-medium text-ink/80">Sent before</p>
              <div className="divide-y divide-line/60 rounded-[10px] border border-line text-[12.5px]">
                {history.data?.map((n) => (
                  <div key={n.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2">
                    <span className="font-medium">{n.audienceLabel}</span>
                    <span className="text-mute">{n.sender ?? "Someone"} · {dateTime(n.createdAt)}</span>
                    <span className="ml-auto text-mute tnum">{n.opened}/{n.recipientCount} opened · {n.pushDevices} device{n.pushDevices === 1 ? "" : "s"}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
