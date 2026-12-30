import { useState } from "react";
import { Check, Mail, RotateCcw, Undo2, ShieldCheck, Route as RouteIcon } from "lucide-react";
import { useApproveOnboarding, useAssignJourney, useOnboardingQueue, useOnboardingReview, useRestartOnboarding, useSendBack } from "@/queries/onboarding";
import { useCan, useMe } from "@/lib/me";
import { useVenue } from "@/lib/venue";
import { shortDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Avatar, Button, Card, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Pill, Tabs, Textarea } from "@/components/ui/kit";

import { emailDraftHref } from "@/lib/email-draft";
import { DrillPath, DrillTiles } from "@/components/drilldown-tiles";
import { TeamTabs } from "@/components/team-tabs";
import { matchesTeam, type TeamView } from "../../shared/teams";

const STATUS = {
  active: { label: "Active", tone: "mute" as const },
  in_progress: { label: "In progress", tone: "navy" as const },
  awaiting_approval: { label: "Waiting to approve", tone: "gold" as const },
  approved: { label: "Approved", tone: "jade" as const },
  unassigned: { label: "Unassigned", tone: "mute" as const },
};
type Status = keyof typeof STATUS;
type Row = NonNullable<ReturnType<typeof useOnboardingQueue>["data"]>[number];
const statusOf = (r: Row): Status => r.status === "in_progress" ? (r.done ? "in_progress" : "active") : r.status in STATUS ? r.status as Status : "in_progress";
function teamOf(r: Row) {
  if (/^(kitchen|boh|back of house)$/i.test(r.department.trim())) return "BOH";
  if (/^(foh|front of house|bar|tea)$/i.test(r.department.trim())) return "FOH";
  return r.department.trim() || "Other";
}
const stageOf = (r: Row) => r.stageOrder == null ? "Not assigned" : r.stageOrder > 0 ? `Stage ${r.stageOrder}` : "Outside a stage";
const positionOf = (r: Row) => r.position.trim() || "No position set";

export default function OnboardingReview() {
  const q = useOnboardingQueue();
  const { venues } = useVenue();
  const [tab, setTab] = useState<Status>("active");
  const [userId, setUserId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [path, setPath] = useState<string[]>([]);
  const { teamViews } = useMe();
  const [team, setTeam] = useState<TeamView>("all");
  const all = (q.data ?? []).filter((r) => !teamViews || matchesTeam(r.team, team));
  const levels = ["Choose a venue", ...(!teamViews ? ["Choose FOH or BOH"] : []), "Choose a position", "Choose a stage"];
  const optionsFor = (r: Row, depth: number): string[] => {
    if (depth === 0) {
      const ids = venues.filter((v) => r.primaryVenueId === v.id || r.venueIds.includes(v.id)).map((v) => v.name);
      return ids.length ? ids : ["No venue in scope"];
    }
    return [depth === levels.length - 1 ? stageOf(r) : depth === levels.length - 2 ? positionOf(r) : teamOf(r)];
  };
  const scoped = all.filter((r) => statusOf(r) === tab && path.every((choice, depth) => optionsFor(r, depth).includes(choice)));
  const count = new Map<string, number>();
  if (path.length < levels.length) for (const r of scoped) for (const id of optionsFor(r, path.length)) count.set(id, (count.get(id) ?? 0) + 1);
  const terms = search.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const searching = terms.length > 0;
  const rows = searching ? all.filter((r) => terms.every((term) => `${r.name} ${r.position} ${optionsFor(r, 0).join(" ")}`.toLocaleLowerCase().includes(term))) : scoped;

  return <div>
    <PageHeader eyebrow="People" title="Journey Tracker" subtitle="Search for someone directly, or browse journeys by venue, team, position and stage." />
    <div className="mb-4 max-w-md"><Field label="Search staff"><Input aria-label="Search staff" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, position or venue" /></Field></div>
    {teamViews && <div className="mb-4"><TeamTabs value={team} onChange={(next) => { setTeam(next); setPath([]); }} /></div>}
    {q.isLoading && <Loading />}
    {q.error && <ErrorNote error={q.error} />}
    {q.data && <>
      {!searching && <>
        <div className="mb-4 overflow-x-auto"><Tabs value={tab} onChange={(next) => { setTab(next); setPath([]); }} items={(Object.keys(STATUS) as Status[]).map((value) => ({ value, label: `${STATUS[value].label} · ${all.filter((r) => statusOf(r) === value).length}` }))} /></div>
        <DrillPath root="Venues" path={path} onBack={(depth) => setPath(path.slice(0, depth))} />
        {path.length < levels.length && <DrillTiles title={levels[path.length]} variant={path.length === 0 ? "venue" : "compact"} choices={[...count].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([id, n]) => ({ id, label: id, count: n }))} onPick={(id) => setPath([...path, id])} />}
      </>}
      {(searching || path.length === levels.length || (teamViews && team !== "all")) && <section className="mt-4">
        <h2 className="mb-2 font-display text-[24px] font-semibold">{searching ? "Search results" : "Staff"} <span className="text-[15px] text-mute">{rows.length}</span></h2>
        {searching && <p className="mb-2 text-[12px] text-mute">Searching all accessible venues and statuses{teamViews && team !== "all" ? ` · ${team}` : ""}.</p>}
        {rows.length ? <Card className="divide-y divide-line">{rows.map((r) => {
          const status = STATUS[statusOf(r)];
          return <button key={r.userId} onClick={() => setUserId(r.userId)} aria-label={`Review ${r.name}`} className="flex w-full items-center gap-3 px-3 py-3 text-left transition first:rounded-t-[14px] last:rounded-b-[14px] hover:bg-paper-2 sm:px-4">
            <Avatar name={r.name} color={r.avatarColor} size={34} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14px] font-semibold">{r.name}</div>
              <div className="text-[12px] text-mute">{positionOf(r)} · {teamViews && `${r.team} · `}{optionsFor(r, 0).join(", ")}</div>
              {r.journey && <div className="mt-0.5 text-[12px] text-mute">{stageOf(r)} · {r.journey} · {r.done}/{r.total} steps</div>}
            </div>
            <Pill tone={status.tone}>{status.label}</Pill>
          </button>;
        })}</Card> : <Card><Empty icon={<RouteIcon className="size-5" />} title="No staff found" body="Try a different team, status or search." /></Card>}
      </section>}
    </>}
    {userId && <ReviewModal userId={userId} onClose={() => setUserId(null)} />}
  </div>;
}

function ReviewModal({ userId, onClose }: { userId: string; onClose: () => void }) {
  const q = useOnboardingReview(userId);
  const can = useCan();
  const approve = useApproveOnboarding();
  const assign = useAssignJourney();
  const sendBack = useSendBack();
  const restart = useRestartOnboarding();
  const [backStep, setBackStep] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const editor = can("onboarding", "edit");
  const d = q.data;
  const target = d?.journey ? { userId, journeyId: d.journey.id } : null;
  const next = d?.next;
  const busy = approve.isPending || sendBack.isPending || restart.isPending || assign.isPending;

  return (
    <Modal
      open
      onClose={onClose}
      wide
      eyebrow={d?.journey ? `Stage ${d.stageOrder} · ${d.journey.name}` : "Journey Tracker"}
      title={d?.user?.name ?? "Review"}
      footer={
        d ? (
          <>
            {editor && target && d.status !== "approved" && (
              <Button variant="ghost" className="mr-auto" icon={<RotateCcw className="size-4" />} loading={restart.isPending} disabled={busy} onClick={() => confirm("Restart the current journey? Only this journey’s step progress is cleared. Earlier stages and training course progress are kept.") && restart.mutate(target, { onSuccess: onClose })}>
                Restart
              </Button>
            )}
            <Button variant="ghost" onClick={onClose}>Close</Button>
            {editor && target && d.status !== "approved" && (
              <Button variant="jade" icon={<ShieldCheck className="size-4" />} loading={approve.isPending} disabled={busy || d.status !== "awaiting_approval"} onClick={() => approve.mutate(target)}>
                {d.unlocksStaff ? "Approve & unlock" : "Approve"}
              </Button>
            )}
            {editor && next && (
              <Button loading={assign.isPending} disabled={busy} onClick={() => assign.mutate({ userId, journeyId: next.id }, { onSuccess: onClose })}>
                {d.status === "unassigned" ? "Assign onboarding" : `Assign stage ${next.stageOrder}`}
              </Button>
            )}
          </>
        ) : undefined
      }
    >
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {d && (
        <div className="space-y-2">
          {d.status === "in_progress" && <p className="mb-3 text-[12.5px] text-mute">Approval is available once every required step is complete.</p>}
          {d.history.length > 0 && (
            <div className="rounded-[12px] border border-line p-3.5">
              <div className="eyebrow mb-1.5">Previously approved</div>
              {d.history.map((h) => <div key={h.id} className="text-[12.5px] text-mute">Stage {h.stageOrder} · {h.name}{h.approvedAt ? ` · ${shortDate(h.approvedAt)}` : ""}</div>)}
            </div>
          )}
          {d.attempts.length > 0 && <section className="rounded-[12px] border border-line p-3.5">
            <div className="eyebrow mb-1.5">Previous stage attempts</div>
            {d.attempts.map((a) => <details key={a.id} className="border-t border-line/70 py-1.5 text-[13px]">
              <summary className="cursor-pointer font-medium">Stage {a.stageOrder} · {a.name} · {a.approvedAt ? `Approved ${shortDate(a.approvedAt)}` : `Restarted ${shortDate(a.restartedAt)}`}</summary>
              <div className="space-y-1 pt-2 text-[12px] text-mute">
                {a.note && <p>Approval note: {a.note}</p>}
                {a.stepSnapshot.map((step) => <div key={step.id}>{step.title} · {step.status === "done" ? "Complete" : step.status === "returned" ? "Sent back" : "Incomplete"}{step.score != null ? ` · scored ${step.score}%` : ""}{step.modulesTotal != null ? ` · ${step.modulesDone}/${step.modulesTotal} modules` : ""}{step.completedAt ? ` · ${shortDate(new Date(step.completedAt))}` : ""}{step.signature ? ` · Signed: ${step.signature}` : ""}{step.reviewerNote ? ` · ${step.reviewerNote}` : ""}</div>)}
              </div>
            </details>)}
          </section>}
          {(d.status === "unassigned" || d.status === "approved") && (
            <div className="rounded-[12px] border border-line bg-paper-2/50 p-3.5">
              <div className="eyebrow mb-1.5">{d.status === "unassigned" ? "Onboarding start" : "Next stage"}</div>
              <div className="text-[13.5px] font-medium">{next ? `Stage ${next.stageOrder} · ${next.name}` : "No matching stage ready to assign"}</div>
              {next && <p className="mt-1 text-[12px] text-mute">{next.stageOrder === 1 ? "For staff, access stays restricted until onboarding is approved." : "This career stage won't restrict app access."}</p>}
            </div>
          )}
          {d.excludedCount > 0 && <p className="mb-3 rounded-[10px] bg-paper-2 p-3 text-[12px] text-mute">{d.excludedCount} Management-only {d.excludedCount === 1 ? "step was" : "steps were"} skipped for this staff member. Review the applicable steps before approving.</p>}
          {d.steps.map((s, i) => (
            <div key={s.id} className="rounded-[12px] border border-line p-3.5">
              <div className="flex items-center gap-3">
                <span className={cn("grid size-8 shrink-0 place-items-center rounded-full text-[12px] font-semibold", s.status === "done" ? "bg-jade text-white" : s.status === "returned" ? "bg-cinnabar-soft text-cinnabar" : "bg-paper-2 text-mute")}>
                  {s.status === "done" ? <Check className="size-4" /> : i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-medium">{s.title}</div>
                  <div className="text-[11.5px] capitalize text-mute">
                    {s.type}
                    {s.score != null && ` · scored ${s.score}%`}
                    {s.courseProgress && ` · ${s.courseProgress.done}/${s.courseProgress.total} modules`}
                    {s.completedAt && ` · ${shortDate(s.completedAt)}`}
                  </div>
                  {s.signature && <div className="font-display mt-0.5 text-[17px] italic">Signed: {s.signature}</div>}
                  {s.reviewerNote && <div className="mt-1 text-[12px] text-cinnabar">Sent back: {s.reviewerNote}</div>}
                </div>
                {editor && s.status === "done" && d.status !== "approved" && (
                  <Button size="sm" variant="danger" icon={<Undo2 className="size-3.5" />} onClick={() => { setBackStep(s.id); setNote(""); }}>
                    Send back
                  </Button>
                )}
              </div>
              {editor && d.starter?.stepId === s.id && <StarterDraft email={d.starter.email} position={d.starter.position} />}
              {backStep === s.id && (
                <div className="mt-3 space-y-2">
                  <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="What needs redoing? They'll see this note on the step." className="min-h-[70px]" />
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setBackStep(null)}>Cancel</Button>
                    <Button size="sm" loading={sendBack.isPending} disabled={busy || !note.trim()} onClick={() => target && sendBack.mutate({ ...target, stepId: s.id, note }, { onSuccess: () => setBackStep(null) })}>
                      Send back with note
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

function StarterDraft({ email, position }: { email: string; position: string }) {
  const [fields, setFields] = useState({ "Legal first name": "", "Legal last name": "", Phone: "", Email: email, "Offered position": position, Level: "" });
  const body = ["Hi,", "", "Could you please send the Employment Onboarding link for the new starter below?", "", ...Object.entries(fields).map(([name, value]) => `${name}: ${value.trim()}`), "", "Thanks"].join("\n");
  return <div className="mt-3 rounded-[10px] border border-line bg-paper-2/40 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-[13px] font-semibold">Employment Onboarding link request</p>
      <a className="inline-flex min-h-9 items-center gap-2 rounded-[10px] border border-line bg-card px-3 text-[13px] font-medium hover:border-gold" href={emailDraftHref("Employment Onboarding link request", body)}><Mail className="size-4" />Open email draft</a>
    </div>
    <details className="mt-1.5">
      <summary className="cursor-pointer text-[12px] font-medium text-mute">Edit draft details</summary>
      <p className="my-2 text-[12px] text-mute">Finish the details and add the recipient in your email app. Nothing is sent automatically.</p>
      <div className="grid gap-2 sm:grid-cols-2">{(Object.keys(fields) as (keyof typeof fields)[]).map((label) => <Field key={label} label={label}><Input aria-label={label} type={label === "Email" ? "email" : label === "Phone" ? "tel" : "text"} value={fields[label]} onChange={(e) => setFields({ ...fields, [label]: e.target.value })} /></Field>)}</div>
    </details>
  </div>;
}
