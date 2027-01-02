import { PROFILE_TEAMS, profileTeam, type ProfileTeam } from "../../../shared/teams";
import { Link } from "wouter";
import { journeyPosition, matchingJourneyStages } from "../../../shared/journey-position";
import { useEffect, useMemo, useState } from "react";
import { KeyRound, Plus, Search, ShieldCheck, UserCog, UserX, UserCheck, Route as RouteIcon, Copy, Eye, EyeOff, BellRing, Mail } from "lucide-react";
import { useUsers, useUser, useCreateUser, useUpdateUser, useSetPermissions, useResetPassword, useSetActive, useSettings } from "@/queries/admin";
import { useChangeStaffStage, useJourneyOptions, useStageEditorOptions, useStageEditorStaff } from "@/queries/onboarding";
import { useVenue } from "@/lib/venue";
import { useMe } from "@/lib/me";
import { RunsheetAccessButton } from "@/components/event-runsheets";
import { toast } from "@/lib/toast";
import { emailDraftHref } from "@/lib/email-draft";
import { dayLabel, todayISO } from "@/lib/format";
import { cn } from "@/lib/utils";
import { MODULES, DEFAULT_ROLE_LEVELS, SENSITIVE, type Level, type ModuleKey, type Role } from "../../../shared/modules";
import { MIN_PASSWORD } from "../../../shared/passwords";
import { Avatar, Button, Card, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Pill, Reveal, Select, Tabs } from "@/components/ui/kit";

type U = NonNullable<ReturnType<typeof useUsers>["data"]>[number];
type DeactivationDetails = Pick<U, "name" | "position" | "role"> & { venues: string; date: string };
type UserSort = "role" | "name" | "longest" | "newest";
const ROLE_ORDER = ["admin", "manager", "staff"];

function compareUsers(a: U, b: U, sort: UserSort) {
  const byName = a.name.localeCompare(b.name);
  if (sort === "role") return ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || byName;
  if (sort === "name") return byName;
  // Missing employment start dates go last in both directions.
  if (!a.startDate) return b.startDate ? 1 : byName;
  if (!b.startDate) return -1;
  const byStart = a.startDate.localeCompare(b.startDate);
  return (sort === "longest" ? byStart : -byStart) || byName;
}

/** Easy to read out and type on a phone: word + 4 digits, e.g. "lotus4821". */
function simplePassword() {
  const words = ["jasmine", "oolong", "dumpling", "lantern", "bamboo", "lotus", "pearl", "dragon"];
  return `${words[Math.floor(Math.random() * words.length)]}${Math.floor(1000 + Math.random() * 9000)}`;
}

/** Password input with show/hide, copy and "make one up" buttons. */
function PasswordInput({ value, onChange, defaultPassword }: { value: string; onChange: (v: string) => void; defaultPassword?: string | null }) {
  const [show, setShow] = useState(true);
  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        <Input type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} className="font-mono" autoComplete="new-password" aria-label="Password" />
        <Button variant="secondary" icon={show ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />} onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} />
        <Button variant="secondary" icon={<Copy className="size-3.5" />} onClick={() => { navigator.clipboard?.writeText(value); toast("Copied"); }} aria-label="Copy password" />
      </div>
      <div className="flex flex-wrap gap-1.5 text-[11.5px]">
        {defaultPassword && value !== defaultPassword && (
          <button type="button" onClick={() => onChange(defaultPassword)} className="rounded-full border border-line px-2.5 py-0.5 text-mute hover:border-ink/40 hover:text-ink">Use group default</button>
        )}
        <button type="button" onClick={() => onChange(simplePassword())} className="rounded-full border border-line px-2.5 py-0.5 text-mute hover:border-ink/40 hover:text-ink">Suggest a simple one</button>
        {value.length > 0 && value.length < MIN_PASSWORD && <span className="py-0.5 text-cinnabar">At least {MIN_PASSWORD} characters</span>}
      </div>
    </div>
  );
}

function RequireChangeBox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label aria-label="Ask them to choose their own password at next sign-in" className="flex cursor-pointer items-start gap-2.5 rounded-[10px] border border-line px-3 py-2.5 text-[12.5px]">
      <input type="checkbox" aria-label="Require password change" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 accent-[var(--cinnabar)]" />
      <span>
        <span className="font-medium text-ink">Ask them to choose their own password at next sign-in</span>
        <span className="block text-mute">Leave off to keep the password you set here — you stay in control of it.</span>
      </span>
    </label>
  );
}

export default function UsersAccessPage() {
  const me = useMe();
  return me.role === "admin" ? <AdminUsers /> : <div>
    <PageHeader eyebrow="People" title="Users & Access" subtitle={me.perms.onboarding === "edit" ? "Change the journey stage for staff at your venues." : "Manage who can view private runsheets at your venues."} actions={me.perms.events === "edit" && <RunsheetAccessButton />} />
    {me.perms.onboarding === "edit" && <ManagerUsers />}
  </div>;
}

function ManagerUsers() {
  const q = useStageEditorStaff();
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState<{ id: string; name: string } | null>(null);
  const list = (q.data ?? []).filter((u) => `${u.name} ${u.position}`.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <div>
      <div className="relative mb-4 w-full md:max-w-64">
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-mute" />
        <Input aria-label="Search staff" placeholder="Search staff" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
      </div>
      {q.isLoading && <Loading label="Loading staff…" />}
      {q.error && <ErrorNote error={q.error} />}
      {q.data && list.length === 0 && <Card><Empty title={search.trim() ? "No staff match" : "No active staff in your venues"} /></Card>}
      {list.length > 0 && (
        <Card className="divide-y divide-line/70">
          {list.map((u) => (
            <div key={u.id} className="flex flex-wrap items-center gap-3 px-4 py-3.5 md:flex-nowrap">
              <Avatar name={u.name} color={u.avatarColor} size={38} />
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-semibold">{u.name}</div>
                <div className="text-[12px] text-mute">{u.position}</div>
              </div>
              {u.journeyName && <Pill tone="mute">Stage {u.stageOrder} · {u.journeyName}</Pill>}
              <Button size="sm" variant="ghost" icon={<UserCog className="size-3.5" />} onClick={() => setEdit(u)}>Edit</Button>
            </div>
          ))}
        </Card>
      )}
      {edit && (
        <Modal open eyebrow="Edit account" title={edit.name} onClose={() => setEdit(null)} footer={<Button variant="secondary" onClick={() => setEdit(null)}>Close</Button>}>
          <JourneyStageEditor userId={edit.id} />
        </Modal>
      )}
    </div>
  );
}

function JourneyStageEditor({ userId, pathChanged = false }: { userId: string; pathChanged?: boolean }) {
  const q = useStageEditorOptions(userId);
  const change = useChangeStaffStage();
  const [draft, setDraft] = useState<{ id: number; currentId: number | null } | null>(null);
  if (q.isLoading) return <Loading label="Loading journey stages…" />;
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return null;
  const { current, stages } = q.data;
  const currentId = current?.id ?? null;
  const selected = draft?.currentId === currentId ? stages.find((s) => s.id === draft.id) : undefined;
  const changing = !!selected && selected.id !== currentId;
  const backward = !!selected && !!current && selected.stageOrder < current.stageOrder;
  return (
    <div className="space-y-2">
      <p className="text-[13px] text-mute">Current: {current ? `Stage ${current.stageOrder || "—"} · ${current.name}${current.status === "approved" ? " (approved)" : ""}` : "Not assigned"}</p>
      {stages.length ? (
        <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-end">
          <Field label="Journey stage" className="w-full min-w-0 flex-1">
            <Select aria-label="Journey stage" value={selected?.id ?? currentId ?? ""} disabled={change.isPending || pathChanged} onChange={(e) => setDraft({ id: Number(e.target.value), currentId })}>
              {!stages.some((s) => s.id === currentId) && <option value={currentId ?? ""} disabled>{current ? "Current stage is no longer in this path" : "Choose a stage"}</option>}
              {stages.map((s) => <option key={s.id} value={s.id}>Stage {s.stageOrder} · {s.name}{s.approved ? " (approved)" : ""}</option>)}
            </Select>
          </Field>
          <Button variant="secondary" disabled={!changing || pathChanged} loading={change.isPending} onClick={() => {
            if (!selected) return;
            change.mutate({ userId, journeyId: selected.id, expectedJourneyId: currentId }, { onSuccess: () => setDraft(null), onError: () => { void q.refetch(); } });
          }}>Save journey stage</Button>
        </div>
      ) : <p className="text-[13px] text-mute">No active stages with steps match this staff member’s primary venue and position.</p>}
      {pathChanged ? <p className="text-[11.5px] text-mute">Save the account changes first to choose a stage in the updated path.</p> : stages.length > 0 && <p className="text-[11.5px] text-mute">Moving back restarts only the selected stage. Earlier attempts and approvals stay in history. Skipped stages aren’t marked complete.</p>}
      {changing && backward && !pathChanged && <output className="block rounded-[10px] border border-line bg-paper-2 px-3 py-2 text-[12px] text-ink">Stage {selected.stageOrder} will start with blank quizzes and incomplete steps. All other stages are kept.</output>}
      {changing && selected?.stageOrder === 1 && !selected.approved && !selected.keepsAccess && !pathChanged && <output className="block rounded-[10px] border border-line bg-paper-2 px-3 py-2 text-[12px] text-ink">Moving to this Stage 1 restricts app access until it’s approved.</output>}
    </div>
  );
}

function AdminUsers() {
  const q = useUsers();
  const me = useMe();
  const { venues } = useVenue();
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<"all" | Role>("all");
  const [venueFilter, setVenueFilter] = useState<number | null>(null);
  const [sort, setSort] = useState<UserSort>("role");
  const [showInactive, setShowInactive] = useState(false);
  const [edit, setEdit] = useState<U | "new" | null>(null);
  const [perms, setPerms] = useState<U | null>(null);
  const [reset, setReset] = useState<U | null>(null);
  const [deactivation, setDeactivation] = useState<DeactivationDetails | null>(null);

  const offerDeactivationEmail = (u: U) => setDeactivation({
    name: u.name,
    role: u.role,
    position: u.position,
    venues: u.venueIds.map((id) => venues.find((v) => v.id === id)?.name ?? `Venue #${id}`).join(", ") || "None assigned",
    date: dayLabel(todayISO(), { day: "numeric", month: "long", year: "numeric" }),
  });

  const list = useMemo(
    () =>
      (q.data ?? [])
        .filter((u) =>
          (venueFilter === null || u.venueIds.includes(venueFilter)) &&
          (role === "all" || u.role === role) &&
          (showInactive || u.active) &&
          (!search || `${u.name} ${u.email} ${u.position}`.toLowerCase().includes(search.toLowerCase())),
        )
        .sort((a, b) => compareUsers(a, b, sort)),
    [q.data, role, search, showInactive, venueFilter, sort],
  );

  return (
    <div>
      <PageHeader
        eyebrow="Admin"
        title="Users & Access"
        subtitle="Create accounts, pick venues and fine-tune what each person can see. There's no public sign-up."
        actions={<>{me.perms.events === "edit" && <RunsheetAccessButton />}<Button icon={<Plus className="size-4" />} onClick={() => setEdit("new")}>Create account</Button></>}
      />
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Tabs value={role} onChange={setRole} items={[{ value: "all", label: "Everyone" }, { value: "admin", label: "Admin" }, { value: "manager", label: "Managers" }, { value: "staff", label: "Staff" }]} />
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-[12.5px] text-mute"><input type="checkbox" aria-label="Show deactivated" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="accent-[var(--cinnabar)]" /> Show deactivated</label>
          <div className="relative w-full md:w-64">
            <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-mute" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search people" className="pl-9" />
          </div>
        </div>
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,12rem)]">
        <Field label="Venue" className="min-w-0">
          <Select value={venueFilter ?? ""} onChange={(e) => setVenueFilter(e.target.value === "" ? null : Number(e.target.value))}>
            <option value="">Whole group</option>
            {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </Select>
        </Field>
        <Field label="Sort by" className="min-w-0">
          <Select value={sort} onChange={(e) => setSort(e.target.value as UserSort)}>
            <option value="role">Role, then name</option>
            <option value="name">Name (A–Z)</option>
            <option value="longest">Longest-serving first</option>
            <option value="newest">Newest starters first</option>
          </Select>
        </Field>
      </div>
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {q.data && list.length === 0 && <Card><Empty title="No one matches" /></Card>}
      {list.length > 0 && (
        <Card className="divide-y divide-line/70">
          {list.map((u, i) => (
            <Reveal key={u.id} i={Math.min(i, 12)}>
              <div className={cn("flex flex-wrap items-center gap-3 px-4 py-3.5 md:flex-nowrap", !u.active && "opacity-55")}>
                <Avatar name={u.name} color={u.avatarColor} size={38} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[14px] font-semibold">{u.name}</span>
                    <Pill tone={u.role === "admin" ? "ink" : u.role === "manager" ? "gold" : "mute"}>{u.role}</Pill>
                    {!u.active && <Pill tone="red">Deactivated</Pill>}
                    {u.mustChangePassword && <Pill tone="amber">Must change password</Pill>}
                    {u.devices > 0 && <span title={`Phone alerts on · ${u.devices} device${u.devices === 1 ? "" : "s"}`}><BellRing className="size-3.5 text-jade" aria-label="Phone alerts on" /></span>}
                  </div>
                  <div className="truncate text-[12px] text-mute">
                    {u.position}
                    {u.email ? ` · ${u.email}` : ""}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {u.venueIds.map((v) => {
                    const vv = venues.find((x) => x.id === v);
                    return <Pill key={v} tone={vv?.brand === "davids" ? "navy" : "red"}>{vv?.shortName ?? v}</Pill>;
                  })}
                </div>
                {u.onboarding && (
                  <Pill tone={u.onboarding.status === "approved" ? "jade" : u.onboarding.status === "awaiting_approval" ? "gold" : "amber"}>
                    <RouteIcon className="size-3" /> {u.onboarding.status === "approved" ? "Journey approved" : u.onboarding.status === "awaiting_approval" ? "Awaiting approval" : `Stage ${u.onboarding.stageOrder} in progress`}
                  </Pill>
                )}
                <div className="flex gap-0.5">
                  <Button size="sm" variant="ghost" icon={<UserCog className="size-3.5" />} onClick={() => setEdit(u)}>Edit</Button>
                  {u.role !== "admin" && <Button size="sm" variant="ghost" icon={<ShieldCheck className="size-3.5" />} onClick={() => setPerms(u)}>Access</Button>}
                  <Button size="sm" variant="ghost" icon={<KeyRound className="size-3.5" />} onClick={() => setReset(u)} aria-label="Set password" title="Set password" />
                  <ActiveToggle u={u} onDeactivated={offerDeactivationEmail} />
                </div>
              </div>
            </Reveal>
          ))}
        </Card>
      )}
      {edit && <UserModal u={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
      {perms && <PermsModal u={perms} onClose={() => setPerms(null)} />}
      {reset && <ResetModal u={reset} onClose={() => setReset(null)} />}
      {deactivation && <DeactivationEmail details={deactivation} onClose={() => setDeactivation(null)} />}
    </div>
  );
}

function ActiveToggle({ u, onDeactivated }: { u: U; onDeactivated: (u: U) => void }) {
  const me = useMe();
  const m = useSetActive();
  if (u.id === me.id) return null;
  const toggle = async () => {
    try {
      await m.mutateAsync({ id: u.id, active: !u.active });
      // The row may be removed by the list refresh, so the parent owns the follow-up.
      if (u.active) onDeactivated(u);
    } catch {
      // The shared mutation already reports failures. Don't offer a draft on failure.
    }
  };
  return (
    <Button size="sm" variant="ghost" loading={m.isPending} icon={u.active ? <UserX className="size-3.5" /> : <UserCheck className="size-3.5" />} onClick={() => void toggle()} aria-label={u.active ? "Deactivate" : "Reactivate"} title={u.active ? "Deactivate" : "Reactivate"} />
  );
}

function DeactivationEmail({ details, onClose }: { details: DeactivationDetails; onClose: () => void }) {
  const rows = [
    ["Staff member", details.name],
    ["Role", details.role],
    ...(details.position ? [["Position", details.position]] : []),
    ["Venues", details.venues],
    ["Account status", "Deactivated"],
    ["Deactivation date", details.date],
  ];
  const body = ["Hi,", "", "This Oriental Teahouse Group app account has been deactivated.", "", ...rows.map(([label, value]) => `${label}: ${value}`), "", "Thanks"].join("\n");
  return (
    <Modal open onClose={onClose} eyebrow="Users & Access" title="Account deactivated" footer={<Button variant="secondary" onClick={onClose}>Done</Button>}>
      <div className="space-y-3 text-[13px]">
        <p>You can email these account details to the relevant department. Nothing is sent automatically.</p>
        <dl className="space-y-1.5 rounded-[12px] border border-line bg-paper/50 p-3">
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-wrap gap-x-2"><dt className="font-medium">{label}:</dt><dd className="min-w-0 break-words">{value}</dd></div>
          ))}
        </dl>
        <p className="text-[12px] text-mute">Enter the department’s address in To and choose a configured From account in your email app.</p>
        <a className="inline-flex items-center gap-1.5 font-medium underline" href={emailDraftHref("Staff account deactivated", body)}><Mail className="size-4" /> Email deactivation details</a>
      </div>
    </Modal>
  );
}

function UserModal({ u, onClose }: { u: U | null; onClose: () => void }) {
  const { teamViews } = useMe();
  const { venues } = useVenue();
  const journeys = useJourneyOptions(!u);
  const [includeJourney, setIncludeJourney] = useState(true);
  const create = useCreateUser();
  const update = useUpdateUser();
  const settings = useSettings();
  const policy = settings.data?.passwordPolicy;
  const [requireChange, setRequireChange] = useState(false);
  const [f, setF] = useState({
    name: u?.name ?? "",
    email: u?.email ?? "",
    password: simplePassword(),
    role: (u?.role ?? "staff") as Role,
    position: u?.position ?? "Team Member",
    department: u?.department ?? "FOH",
    team: u?.team ?? null as ProfileTeam | null,
    hourlyRate: u?.hourlyRate ?? "",
    employmentType: u?.employmentType ?? "Casual",
    startDate: u?.startDate ?? "",
    venueIds: u?.venueIds ?? (venues[0] ? [venues[0].id] : []),
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  // Pre-fill the group default password + change rule once settings load (new accounts only).
  const [seeded, setSeeded] = useState(false);
  useEffect(() => {
    if (u || seeded || !policy) return;
    if (policy.defaultPassword) set("password", policy.defaultPassword);
    setRequireChange(policy.requireChange);
    setSeeded(true);
  }, [policy, u, seeded]);
  const [start] = matchingJourneyStages(journeys.data ?? [], f.venueIds[0] ?? null, journeyPosition(f.role, f.position));
  const availableStart = start?.steps ? start : null;
  const toggleVenue = (id: number) => set("venueIds", f.venueIds.includes(id) ? f.venueIds.filter((x) => x !== id) : [...f.venueIds, id]);
  const payload = {
    ...(teamViews ? { team: profileTeam(f.team, f.department) } : {}),
    name: f.name, role: f.role, position: f.position, department: f.department, hourlyRate: f.hourlyRate === "" ? null : f.hourlyRate,
    employmentType: f.employmentType, startDate: f.startDate || null, venueIds: f.role === "admin" ? venues.map((v) => v.id) : f.venueIds,
  };
  const pending = create.isPending || update.isPending;
  const submit = () => {
    if (u) update.mutate({ id: u.id, ...payload, email: f.email.trim() }, { onSuccess: onClose });
    else
      create.mutate(
        { ...payload, email: f.email.trim(), password: f.password, requireChange, journeyId: f.role !== "admin" && includeJourney ? availableStart?.id ?? null : null },
        {
          onSuccess: (r) => {
            navigator.clipboard?.writeText(`Name: ${r.login}\nPassword: ${f.password}`).catch(() => {});
            toast("Login copied — they sign in with their full name and this password");
            onClose();
          },
        },
      );
  };

  return (
    <Modal
      open
      wide
      onClose={onClose}
      eyebrow={u ? "Edit account" : "New account"}
      title={u ? u.name : "Create account"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={pending} disabled={f.name.trim().length < 3 || (!u && (f.password.length < MIN_PASSWORD || (f.role !== "admin" && includeJourney && !journeys.data))) || (f.role !== "admin" && !f.venueIds.length)} onClick={submit}>
            {u ? "Save changes" : "Create account"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full legal name" hint="This is their sign-in name. Must be unique — add a middle name if two people share one.">
          <Input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Grace Mei Liu" autoCapitalize="words" />
        </Field>
        <Field label="Email (optional)" hint="Not used to sign in. Leave blank if they don't have one.">
          <Input type="email" value={f.email} onChange={(e) => set("email", e.target.value)} />
        </Field>
        {!u && (
          <div className="space-y-2 sm:col-span-2">
            <Field label="Password" hint={policy?.defaultPassword ? "Pre-filled with your group default. Type anything you like instead." : `You choose it — anything with ${MIN_PASSWORD}+ characters. Set a group default under Settings → Passwords.`}>
              <PasswordInput value={f.password} onChange={(v) => set("password", v)} defaultPassword={policy?.defaultPassword} />
            </Field>
            <RequireChangeBox checked={requireChange} onChange={setRequireChange} />
          </div>
        )}
        <Field label={teamViews ? "Access level" : "Role"}>
          <Select value={f.role} onChange={(e) => set("role", e.target.value as Role)}>
            <option value="staff">Staff</option><option value="manager">{teamViews ? "Management" : "Venue manager"}</option><option value="admin">{teamViews ? "Admin" : "Administrator"}</option>
          </Select>
        </Field>
        <Field label="Position"><Input value={f.position} onChange={(e) => set("position", e.target.value)} /></Field>
        {teamViews && <Field label="Team" hint="Team views only; this does not grant permissions."><Select aria-label="Team" value={profileTeam(f.team, f.department)} onChange={(e) => set("team", e.target.value as ProfileTeam)}>{PROFILE_TEAMS.map((team) => <option key={team}>{team}</option>)}</Select></Field>}
        <Field label="Department">
          <Select value={f.department} onChange={(e) => set("department", e.target.value)}>
            {["FOH", "Kitchen", "Bar", "Tea", "Management"].map((d) => <option key={d}>{d}</option>)}
          </Select>
        </Field>
        <Field label="Employment">
          <Select value={f.employmentType} onChange={(e) => set("employmentType", e.target.value)}>
            {["Casual", "Part-time", "Full-time", "Salaried"].map((d) => <option key={d}>{d}</option>)}
          </Select>
        </Field>
        <Field label="Hourly rate (AUD)"><Input type="number" min={0} step="0.01" value={f.hourlyRate} onChange={(e) => set("hourlyRate", e.target.value === "" ? "" : Number(e.target.value))} /></Field>
        <Field label="Start date"><Input type="date" value={f.startDate} onChange={(e) => set("startDate", e.target.value)} /></Field>
        {f.role !== "admin" && (
          <Field label={f.role === "manager" ? "Venues they manage" : "Venues they work at"} className="sm:col-span-2">
            <div className="flex flex-wrap gap-2">
              {venues.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => toggleVenue(v.id)}
                  className={cn("rounded-[10px] border px-3 py-2 text-[12.5px] font-medium transition", f.venueIds.includes(v.id) ? (v.brand === "davids" ? "border-navy bg-navy text-white" : "border-cinnabar bg-cinnabar text-white") : "border-line text-mute hover:border-ink/40")}
                >
                  {v.name}
                </button>
              ))}
            </div>
          </Field>
        )}
        {u?.active && u.role === "staff" ? (
          <div className="space-y-2 border-t border-line pt-4 sm:col-span-2">
            <JourneyStageEditor userId={u.id} pathChanged={f.role !== u.role || journeyPosition(f.role, f.position) !== journeyPosition(u.role, u.position) || (f.venueIds[0] ?? null) !== (u.venueIds[0] ?? null)} />
            <Link href="/onboarding/review" className="text-[12px] font-semibold text-cinnabar underline" onClick={onClose}>Open Journey Tracker</Link>
          </div>
        ) : u && (u.role !== "admin" || u.onboarding) ? (
          <Field label="Current journey" className="sm:col-span-2">
            <p className="text-[13px]">{u.onboarding ? `Stage ${u.onboarding.stageOrder} · ${u.onboarding.journeyName}` : "Not assigned"}. <Link href="/onboarding/review" className="font-semibold text-cinnabar underline" onClick={onClose}>Open Journey Tracker</Link> to manage journeys.</p>
          </Field>
        ) : !u && f.role !== "admin" ? (
          <Field label="Onboarding start" hint={f.role === "staff" ? "If assigned, staff access unlocks after approval. Matched by primary venue and position." : "Matched by primary venue and position. It won't restrict manager access."} className="sm:col-span-2">
            {journeys.isLoading ? <Loading /> : journeys.error ? <><ErrorNote error={journeys.error} /><span className="flex items-center gap-2 text-[13px]"><input aria-label="Create without an onboarding journey" type="checkbox" checked={!includeJourney} onChange={(e) => setIncludeJourney(!e.target.checked)} /> Create without an onboarding journey</span></> : availableStart ? (
              <Select aria-label="Onboarding start" value={includeJourney ? "assign" : "none"} onChange={(e) => setIncludeJourney(e.target.value === "assign")}>
                <option value="assign">{availableStart.name} · {availableStart.steps} steps</option>
                <option value="none">No onboarding</option>
              </Select>
            ) : <p className="text-[13px] text-mute">No onboarding start with steps matches this primary venue and position.</p>}
          </Field>
        ) : null}
      </div>
    </Modal>
  );
}

const LEVELS: { v: Level; label: string }[] = [{ v: "none", label: "Hidden" }, { v: "view", label: "View" }, { v: "edit", label: "Edit" }];

function PermsModal({ u, onClose }: { u: U; onClose: () => void }) {
  const q = useUser(u.id);
  const settings = useSettings();
  const save = useSetPermissions();
  const [ov, setOv] = useState<Record<string, Level | null> | null>(null);
  useEffect(() => {
    if (q.data && !ov) setOv(q.data.overrides as Record<string, Level>);
  }, [q.data, ov]);
  const role = u.role as "manager" | "staff";
  const defaults = (settings.data?.roleDefaults?.[role] ?? DEFAULT_ROLE_LEVELS[role]) as Record<ModuleKey, Level>;
  const groups = [...new Set(MODULES.map((m) => m.group))];

  return (
    <Modal
      open
      wide
      onClose={onClose}
      eyebrow={`Access · ${role}`}
      title={u.name}
      footer={
        <>
          <Button variant="ghost" className="mr-auto" onClick={() => setOv({})}>Reset to role defaults</Button>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} disabled={!ov} onClick={() => ov && save.mutate({ id: u.id, overrides: ov }, { onSuccess: onClose })}>Save access</Button>
        </>
      }
    >
      {(q.isLoading || settings.isLoading || !ov) && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {ov && (
        <div className="space-y-5">
          <p className="text-[12.5px] text-mute">Areas follow the {role} defaults unless you override them. Sensitive areas (sales, wages, stock costs) can never be edited by staff.</p>
          {groups.map((g) => (
            <div key={g}>
              <div className="mb-2 flex items-center gap-3"><span className="eyebrow">{g}</span><span className="gold-rule" /></div>
              <div className="divide-y divide-line/60 rounded-[12px] border border-line">
                {MODULES.filter((m) => m.group === g).map((m) => {
                  const cur = ov[m.key] ?? null;
                  const eff = cur ?? defaults[m.key];
                  return (
                    <div key={m.key} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-[13px] font-medium">
                          {m.label}
                          {m.sensitive && <Pill tone="red" className="!px-1.5 !py-0 text-[10px]">$</Pill>}
                          {cur && <Pill tone="gold" className="!px-1.5 !py-0 text-[10px]">Override</Pill>}
                        </div>
                        <div className="text-[11.5px] text-mute">{m.key === "leave" && u.role === "manager" && eff !== "none" ? (eff === "edit" ? "View team calendar and edit or approve requests at assigned venues" : "View team calendar at assigned venues; cannot edit or approve team leave") : eff === "edit" ? m.editMeans : eff === "view" ? m.viewMeans : "Hidden from menu"}</div>
                      </div>
                      <div className="inline-flex rounded-[9px] border border-line bg-paper-2/60 p-0.5">
                        {LEVELS.map((l) => {
                          const disabled = role === "staff" && SENSITIVE.has(m.key) && l.v === "edit";
                          return (
                            <button
                              key={l.v}
                              disabled={disabled}
                              onClick={() => setOv({ ...ov, [m.key]: l.v === defaults[m.key] ? null : l.v })}
                              className={cn(
                                "rounded-[7px] px-2.5 py-1 text-[11.5px] font-medium transition disabled:cursor-not-allowed disabled:opacity-30",
                                eff === l.v ? (l.v === "none" ? "bg-ink text-white" : l.v === "view" ? "bg-gold text-white" : "bg-jade text-white") : "text-mute hover:text-ink",
                              )}
                            >
                              {l.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

function ResetModal({ u, onClose }: { u: U; onClose: () => void }) {
  const m = useResetPassword();
  const settings = useSettings();
  const def = settings.data?.passwordPolicy.defaultPassword ?? null;
  const [pw, setPw] = useState("");
  const [requireChange, setRequireChange] = useState(false);
  const me = useMe();
  return (
    <Modal
      open
      onClose={onClose}
      eyebrow="Set password"
      title={u.name}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            loading={m.isPending}
            disabled={pw.length < MIN_PASSWORD}
            onClick={() =>
              m.mutate(
                { id: u.id, password: pw, requireChange },
                { onSuccess: () => { navigator.clipboard?.writeText(`Name: ${u.name}\nPassword: ${pw}`).catch(() => {}); onClose(); } },
              )
            }
          >
            Save password
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="New password" hint={u.id === me.id ? "This is your own account — you'll stay signed in here." : "They'll be signed out on other devices and sign in again with this password. It's copied for you to pass on."}>
          <PasswordInput value={pw} onChange={setPw} defaultPassword={def} />
        </Field>
        <RequireChangeBox checked={requireChange} onChange={setRequireChange} />
      </div>
    </Modal>
  );
}
