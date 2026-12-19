import { useState } from "react";
import { Check, RotateCcw, Undo2, ShieldCheck, Route as RouteIcon } from "lucide-react";
import { useApproveOnboarding, useAssignJourney, useOnboardingQueue, useOnboardingReview, useRestartOnboarding, useSendBack } from "@/queries/onboarding";
import { useCan } from "@/lib/me";
import { useVenue } from "@/lib/venue";
import { shortDate, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Avatar, Button, Card, Empty, ErrorNote, Field, Loading, Modal, PageHeader, Pill, Progress, Reveal, Select, Tabs, Textarea } from "@/components/ui/kit";

const STATUS = {
  awaiting_approval: { label: "Awaiting approval", tone: "gold" as const },
  in_progress: { label: "In progress", tone: "navy" as const },
  unassigned: { label: "Unassigned", tone: "mute" as const },
  approved: { label: "Approved", tone: "jade" as const },
};

export default function OnboardingReview() {
  const q = useOnboardingQueue();
  const { venues } = useVenue();
  const [tab, setTab] = useState<"open" | "approved" | "unassigned">("open");
  const [userId, setUserId] = useState<string | null>(null);
  const [venueFilter, setVenueFilter] = useState("");
  const groups = [...venues.map((v) => ({ id: v.id, name: v.name })), { id: null, name: "No primary venue shown" }];
  const inVenue = (q.data ?? []).filter((r) => !venueFilter || String(r.primaryVenueId ?? "unassigned") === venueFilter);
  const list = inVenue.filter((r) => (tab === "open" ? r.status === "in_progress" || r.status === "awaiting_approval" : r.status === tab));
  const awaiting = inVenue.filter((r) => r.status === "awaiting_approval").length;

  return (
    <div>
      <PageHeader
        eyebrow="People"
        title="Journey Tracker"
        subtitle="Review current journeys and manually assign the next stage after approval."
        actions={<Tabs value={tab} onChange={setTab} items={[{ value: "open", label: `Active${awaiting ? ` · ${awaiting} to approve` : ""}` }, { value: "approved", label: "Approved" }, { value: "unassigned", label: "Unassigned" }]} />}
      />
      <div className="mb-4 max-w-xs"><Field label="Primary venue"><Select aria-label="Primary venue" value={venueFilter} onChange={(e) => setVenueFilter(e.target.value)}><option value="">All venues</option>{venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}<option value="unassigned">No primary venue shown</option></Select></Field></div>
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {q.data && list.length === 0 && (
        <Card><Empty icon={<RouteIcon className="size-5" />} title={tab === "open" ? "No active journeys" : tab === "approved" ? "No approved journeys" : "No unassigned team members"} body="Change the primary venue filter to see more team members." /></Card>
      )}
      <div className="space-y-6">{groups.map((group) => {
        const rows = list.filter((r) => r.primaryVenueId === group.id);
        if (!rows.length) return null;
        return <section key={group.id ?? "unassigned"}>
          <h2 className="mb-2 flex items-center gap-2 font-display text-[24px] font-semibold">{group.name} <Pill>{rows.length}</Pill></h2>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((r, i) => {
          const s = STATUS[r.status as keyof typeof STATUS] ?? STATUS.in_progress;
          return (
            <Reveal key={r.userId} i={i}>
              <button onClick={() => setUserId(r.userId)} aria-label={`Review ${r.name}`} className="block w-full text-left">
                <Card className={cn("h-full p-5 transition hover:border-gold/60", r.status === "awaiting_approval" && "border-gold/60 bg-gold-soft/30")}>
                  <div className="flex items-start gap-3">
                    <Avatar name={r.name} color={r.avatarColor} size={42} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14.5px] font-semibold">{r.name}</div>
                      <div className="text-[12px] text-mute">
                        {r.position} · {r.venueIds.map((v) => venues.find((x) => x.id === v)?.shortName).filter(Boolean).join(", ")}
                      </div>
                    </div>
                    <Pill tone={s.tone}>{s.label}</Pill>
                  </div>
                  {r.journey && <>
                  <div className="mt-4 text-[11.5px] text-mute">Stage {r.stageOrder} · {r.journey}</div>
                  <div className="mt-1 flex items-center gap-3">
                    <Progress value={r.total ? (r.done / r.total) * 100 : 0} />
                    <span className="tnum text-[12px] font-medium">
                      {r.done}/{r.total}
                    </span>
                  </div>
                  <div className="mt-3 text-[12px] text-mute">
                    {r.status === "approved" ? `Approved ${shortDate(r.approvedAt)}` : r.current ? `Up next: ${r.current}` : "Required steps complete"} · started {timeAgo(r.startedAt)}
                  </div>
                  </>}
                </Card>
              </button>
            </Reveal>
          );
        })}
          </div>
        </section>;
      })}</div>
      {userId && <ReviewModal userId={userId} onClose={() => setUserId(null)} />}
    </div>
  );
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
