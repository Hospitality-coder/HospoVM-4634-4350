import { useState } from "react";
import { FileText, LockKeyhole, Trash2 } from "lucide-react";
import { EVENT_FILE_LIMIT, RUNSHEET_TYPES } from "../../shared/event-import";
import { useAttachRunsheet, useOpenRunsheet, usePresignRunsheet, useRemoveRunsheet, useRunsheets, useRunsheetStaff, useSetRunsheetAccess } from "@/queries/event-tools";
import { useVenue } from "@/lib/venue";
import { Button, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Select } from "@/components/ui/kit";

type RunsheetType = typeof RUNSHEET_TYPES[number];
const contentType = (file: File) => file.type || ({ pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" })[file.name.split(".").at(-1)?.toLowerCase() ?? ""] || "";
const isRunsheetType = (t: string): t is RunsheetType => RUNSHEET_TYPES.some((v) => t === v);
export function validateRunsheet(file: File) {
  if (!isRunsheetType(contentType(file))) return "Choose a PDF, PNG, JPEG or WebP file.";
  if (!file.size || file.size > EVENT_FILE_LIMIT) return "Choose a non-empty file up to 10 MB.";
  if (file.name.length > 180) return "Use a filename under 181 characters.";
  return null;
}
export function useRunsheetUpload() {
  const sign = usePresignRunsheet();
  const attach = useAttachRunsheet();
  return async (eventId: number, file: File) => {
    const invalid = validateRunsheet(file);
    const mime = contentType(file);
    if (invalid || !isRunsheetType(mime)) throw new Error(invalid ?? "Unsupported file type.");
    const args = { eventId, filename: file.name, contentType: mime, size: file.size };
    const { url, id, venue } = await sign.mutateAsync(args);
    const response = await fetch(url, { method: "PUT", headers: { "Content-Type": mime }, body: file });
    if (!response.ok) throw new Error(`The upload didn’t finish (${response.status}). Try again.`);
    await attach.mutateAsync({ ...args, id, venue });
  };
}

export function RunsheetPicker({ disabled, onChange }: { disabled: boolean; onChange: (file: File | null) => void }) {
  const [error, setError] = useState<string | null>(null);
  return <div className="space-y-2">
    <Field label="Attach PDF or image" hint="Up to 10 MB. The file is attached when you save the event.">
      <Input type="file" className="pt-1.5" disabled={disabled} accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={(e) => {
        const file = e.target.files?.[0] ?? null;
        const invalid = file ? validateRunsheet(file) : null;
        setError(invalid); onChange(invalid ? null : file);
        if (invalid) e.target.value = "";
      }} />
    </Field>
    {error && <div role="alert" className="text-[12px] text-cinnabar">{error}</div>}
  </div>;
}

export function RunsheetList({ eventId, manage = false }: { eventId: number; manage?: boolean }) {
  const list = useRunsheets(eventId);
  const open = useOpenRunsheet();
  const remove = useRemoveRunsheet();
  const download = async (id: string) => {
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    try {
      const { url } = await open.mutateAsync({ eventId, id });
      if (tab) tab.location.replace(url);
      else window.location.assign(url);
    } catch { tab?.close(); }
  };
  if (list.isLoading) return <Loading label="Checking runsheet access…" />;
  if (list.error) return manage ? <ErrorNote error={list.error} /> : null;
  if (!list.data?.allowed || (!manage && !list.data.files.length)) return null;
  return <div className="mt-2 space-y-2">
    {!manage && <h3 className="flex items-center gap-2 text-[13px] font-semibold"><LockKeyhole className="size-4" /> Private runsheets</h3>}
    {!list.data.files.length && <p className="text-[12px] text-mute">No runsheets attached.</p>}
    {list.data.files.map((f) => <div key={f.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-white/70 px-2.5 py-2 text-[12px]">
      <FileText className="size-4 shrink-0 text-mute" /><span className="min-w-0 flex-1 break-all font-medium">{f.filename}</span>
      <Button size="sm" variant="secondary" disabled={open.isPending} loading={open.isPending && open.variables?.id === f.id} onClick={() => void download(f.id)}>Open</Button>
      {manage && <Button size="sm" variant="ghost" aria-label={`Remove ${f.filename}`} icon={<Trash2 className="size-3.5" />} disabled={remove.isPending} loading={remove.isPending && remove.variables?.id === f.id} onClick={() => {
        if (window.confirm(`Remove ${f.filename} from this event?`)) remove.mutate({ eventId, id: f.id });
      }} />}
    </div>)}
    {open.error && <ErrorNote error={open.error} />}
    {remove.error && <ErrorNote error={remove.error} />}
  </div>;
}

export function RunsheetAccessButton() {
  const [open, setOpen] = useState(false);
  return <>
    <Button variant="secondary" icon={<LockKeyhole className="size-4" />} onClick={() => setOpen(true)}>Runsheet access</Button>
    {open && <RunsheetAccessModal onClose={() => setOpen(false)} />}
  </>;
}
function RunsheetAccessModal({ onClose }: { onClose: () => void }) {
  const { venues, firstVenueId } = useVenue();
  const [venueId, setVenueId] = useState(firstVenueId);
  const [search, setSearch] = useState("");
  const staff = useRunsheetStaff(venueId);
  const change = useSetRunsheetAccess();
  const people = (staff.data?.people ?? []).filter((p) => `${p.name} ${p.position}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <Modal open eyebrow="Users & Access" title="Private runsheet access" onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>Done</Button>}>
    <div className="space-y-4">
      <p className="text-[13px] text-mute">Runsheets are hidden from staff by default. Allow individual staff to open them at the selected venue. They still need Events & Functions access and cannot manage attachments.</p>
      <Field label="Venue"><Select value={venueId} disabled={change.isPending} onChange={(e) => { setVenueId(Number(e.target.value)); change.reset(); }}>
        {!venues.length && <option value={0}>No available venues</option>}{venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
      </Select></Field>
      {staff.isLoading && <Loading label="Loading venue staff…" />}
      {staff.error && <ErrorNote error={staff.error} />}
      {staff.data && !staff.data.enabled && <p className="text-[13px] text-mute">Private runsheets are not enabled for this database yet.</p>}
      {staff.data?.enabled && <>
        {staff.data.people.length > 0 && <Field label="Find staff"><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or position" /></Field>}
        {!people.length && <Empty title={search ? "No staff match" : "No active staff at this venue"} />}
        {people.length > 0 && <div className="divide-y divide-line rounded-xl border border-line">{people.map((p) => <div key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
          <div className="min-w-0 flex-1"><div className="text-[13px] font-semibold">{p.name}</div><p className="text-[12px] text-mute">{p.position}</p></div>
          <Pill tone={p.granted ? "jade" : "mute"}>{p.granted ? "Can view" : "Hidden"}</Pill>
          <Button size="sm" variant="secondary" disabled={change.isPending || staff.isFetching} loading={change.isPending && change.variables?.userId === p.id} aria-label={`${p.granted ? "Hide from" : "Allow"} ${p.name}`} onClick={() => change.mutate({ userId: p.id, venueId, allowed: !p.granted })}>{p.granted ? "Hide" : "Allow"}</Button>
        </div>)}</div>}
      </>}
      {change.error && <ErrorNote error={change.error} />}
    </div>
  </Modal>;
}
