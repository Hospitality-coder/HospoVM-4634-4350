import { useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Camera, CheckCircle2, ChevronRight, Clock, FileText, MessageCircleReply, MessageSquareWarning, Plus, Upload } from "lucide-react";
import { COMPLAINT_LABEL, COMPLAINT_STATUSES, COMPLAINT_TONE, type ComplaintStatus } from "../../shared/complaints";
import { useComplaint, useComplaints, useCreateComplaint, useUpdateComplaint } from "@/queries/complaints";
import { useVenue } from "@/lib/venue";
import { shortDate, todayISO } from "@/lib/format";
import { AttachButton, AttachmentTray, AttachmentView, useAttachments } from "@/components/attachments";
import { Button, Card, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Pill, Reveal, Select, Stat, Tabs, Textarea } from "@/components/ui/kit";
import { VenueTabs } from "@/components/venue-tabs";

type Filter = "all" | "open" | ComplaintStatus;
type Complaint = NonNullable<ReturnType<typeof useComplaint>["data"]>;
const STATS = [
  { id: "all", label: "Complaint", sub: "On file", Icon: FileText },
  { id: "new", label: COMPLAINT_LABEL.new, sub: "Needs a reply", Icon: MessageSquareWarning },
  { id: "replied", label: COMPLAINT_LABEL.replied, sub: "Team reply recorded", Icon: MessageCircleReply },
  { id: "waiting", label: COMPLAINT_LABEL.waiting, sub: "Waiting on customer", Icon: Clock },
  { id: "resolved", label: COMPLAINT_LABEL.resolved, sub: "Resolved", Icon: CheckCircle2 },
] as const;

export default function Complaints({ id }: { id?: number }) {
  const { venues, venueId } = useVenue();
  const [, navigate] = useLocation();
  const search = useSearch();
  const initial = new URLSearchParams(search).get("f");
  const filter: Filter = initial === "open" || COMPLAINT_STATUSES.some((s) => s === initial) ? initial as Filter : "all";
  const q = useComplaints(venueId);
  const [adding, setAdding] = useState(false);
  const all = q.data ?? [];
  const matches = (status: ComplaintStatus, f: Filter) => f === "all" || (f === "open" ? status !== "resolved" : status === f);
  const shown = all.filter((r) => matches(r.status, filter));
  const path = filter === "all" ? "/complaints" : `/complaints?f=${filter}`;

  return (
    <div>
      <PageHeader eyebrow="Operations" title="Customer Complaint" subtitle="Log incidents, record replies and follow up until there’s a resolution."
        actions={<><VenueTabs allowAll /><Button icon={<Plus className="size-4" />} disabled={!venues.length} onClick={() => setAdding(true)}>Add complaint</Button></>} />
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {q.data && <>
        <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-5 [&>div:last-child]:col-span-2 xl:[&>div:last-child]:col-span-1">
          {STATS.map(({ id, label, sub, Icon }, i) => (
            <Reveal key={id} i={i}>
              <button type="button" className="block h-full w-full rounded-[14px] text-left hover:opacity-85 focus-visible:outline-2 focus-visible:outline-gold [&>div]:h-full" aria-pressed={filter === id} onClick={() => navigate(id === "all" ? "/complaints" : `/complaints?f=${id}`)}>
                <Stat label={label} value={all.filter((r) => matches(r.status, id)).length} sub={sub} tone={id === "resolved" ? "up" : id === "new" && all.some((r) => r.status === "new") ? "down" : "flat"} icon={<Icon className="size-4 shrink-0" />} />
              </button>
            </Reveal>
          ))}
        </div>
        <div className="-mx-1 mb-4 overflow-x-auto px-1 pb-1">
          <Tabs value={filter} onChange={(f: Filter) => navigate(f === "all" ? "/complaints" : `/complaints?f=${f}`)} items={[
            { value: "all", label: "All" }, { value: "open", label: "Open" },
            ...COMPLAINT_STATUSES.map((s) => ({ value: s, label: <span className="whitespace-nowrap">{COMPLAINT_LABEL[s]}</span> })),
          ]} />
        </div>
        {shown.length ? <Card className="divide-y divide-line/70">
          {shown.map((r, i) => <Reveal key={r.id} i={i}>
            <Link href={`/complaints/${r.id}${filter === "all" ? "" : `?f=${filter}`}`} className="flex flex-wrap items-center gap-3 px-4 py-3.5 hover:bg-paper-2/50 sm:flex-nowrap">
              <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-paper-2 text-mute"><MessageSquareWarning className="size-4" /></span>
              <span className="min-w-0 flex-1 basis-[70%] sm:basis-auto">
                <span className="block truncate text-[13.5px] font-medium">{r.complaint}</span>
                <span className="block text-[12px] text-mute">{venues.find((v) => v.id === r.venueId)?.shortName} · {shortDate(r.happenedOn)} · #{r.id}</span>
              </span>
              <Pill tone={COMPLAINT_TONE[r.status]}>{COMPLAINT_LABEL[r.status]}</Pill><ChevronRight className="ml-auto size-4 shrink-0 text-mute" />
            </Link>
          </Reveal>)}
        </Card> : <Card><Empty icon={<MessageSquareWarning className="size-5" />} title={all.length ? "No matching complaints" : "No complaints on file"} body={all.length ? "Choose another status to see more cases." : "Use Add complaint to log an incident at this venue."} /></Card>}
      </>}
      {adding && <AddComplaint onClose={() => setAdding(false)} />}
      {id != null && <ComplaintDetail key={id} id={id} onClose={() => navigate(path)} />}
    </div>
  );
}

function AddComplaint({ onClose }: { onClose: () => void }) {
  const { venues, venueId } = useVenue();
  const [selected, setSelected] = useState(venueId ?? (venues.length === 1 ? venues[0].id : 0));
  const [happenedOn, setDate] = useState(todayISO);
  const [complaint, setComplaint] = useState("");
  const files = useAttachments("complaint");
  const save = useCreateComplaint();
  return <Modal open onClose={onClose} eyebrow="Operations" title="Add complaint" footer={<>
    <Button variant="secondary" onClick={onClose}>Cancel</Button>
    <Button loading={save.isPending} disabled={!selected || !happenedOn || !complaint.trim() || files.busy || files.hasErrors}
      onClick={() => save.mutate({ venueId: selected, happenedOn, complaint, attachments: files.payload }, { onSuccess: onClose })}>Save complaint</Button>
  </>}>
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Date happened"><Input type="date" value={happenedOn} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Venue"><Select value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
          <option value={0} disabled>Choose a venue…</option>
          {venues.map((v) => <option key={v.id} value={v.id}>{v.shortName}</option>)}
        </Select></Field>
      </div>
      <Field label="Complaint"><Textarea rows={5} maxLength={12000} value={complaint} onChange={(e) => setComplaint(e.target.value)} placeholder="What happened?" /></Field>
      <div className="rounded-[10px] border border-dashed border-line bg-paper-2/50 p-3">
        <p className="mb-2 text-[12px] font-medium">Photos or screenshots <span className="font-normal text-mute">· optional, up to 6</span></p>
        <AttachmentTray state={files} className="mb-2" />
        {files.items.length < 6 && <div className="flex flex-wrap gap-2">
          <AttachButton state={files} label="Take a photo" icon={<Camera className="size-4" />} capture className="sm:hidden">Take photo</AttachButton>
          <AttachButton state={files} label="Upload photos or screenshots" icon={<Upload className="size-4" />}>Upload photos</AttachButton>
        </div>}
        {files.busy && <p className="mt-2 text-[12px] text-mute">Uploading…</p>}
        {files.hasErrors && <p className="mt-2 text-[12px] text-cinnabar">Remove the failed file to continue.</p>}
      </div>
      <p className="text-[12px] text-mute">Only managers at the selected venue and admins can see this complaint and its photos.</p>
    </div>
  </Modal>;
}

function ComplaintDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const q = useComplaint(id);
  if (q.data && !q.error) return <UpdateComplaint complaint={q.data} onClose={onClose} />;
  return <Modal open onClose={onClose} eyebrow="Operations" title={`Complaint #${id}`}>
    {q.isLoading && <Loading />}{q.error && <ErrorNote error={q.error} />}
  </Modal>;
}

const STATUS_GUIDE: Record<ComplaintStatus, string> = {
  new: "New incident. The team has not replied yet.",
  replied: "The team has replied to the customer.",
  waiting: "The team is waiting to hear back from the customer.",
  resolved: "The resolution and response have been recorded.",
};

function UpdateComplaint({ complaint, onClose }: { complaint: Complaint; onClose: () => void }) {
  const { venues } = useVenue();
  const [status, setStatus] = useState(complaint.status);
  const [response, setResponse] = useState(complaint.response ?? "");
  const update = useUpdateComplaint();
  return <Modal open onClose={onClose} eyebrow="Customer Complaint" title={`Complaint #${complaint.id}`} footer={<>
    <Button variant="secondary" onClick={onClose}>Close</Button>
    <Button loading={update.isPending} disabled={status !== "new" && !response.trim()}
      onClick={() => update.mutate({ id: complaint.id, status, response }, { onSuccess: onClose })}>Save response</Button>
  </>}>
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-mute">
        <span>{venues.find((v) => v.id === complaint.venueId)?.shortName} · {shortDate(complaint.happenedOn)}</span>
        <Pill tone={COMPLAINT_TONE[complaint.status]}>{COMPLAINT_LABEL[complaint.status]}</Pill>
      </div>
      <div className="whitespace-pre-wrap break-words rounded-[10px] bg-paper-2/70 p-3 text-[13px] leading-relaxed">{complaint.complaint}</div>
      <AttachmentView items={complaint.attachments} maxImageHeight={260} />
      <Field label="Status" hint={STATUS_GUIDE[status]}>
        <Select value={status} onChange={(e) => setStatus(e.target.value as ComplaintStatus)}>
          {COMPLAINT_STATUSES.map((s) => <option key={s} value={s}>{COMPLAINT_LABEL[s]}</option>)}
        </Select>
      </Field>
      <Field label="Team reply or solution" hint="Saved to this case only. This does not send a message to the customer.">
        <Textarea rows={5} maxLength={12000} value={response} onChange={(e) => setResponse(e.target.value)} placeholder="Record what the team said or how the complaint was resolved." />
      </Field>
    </div>
  </Modal>;
}
