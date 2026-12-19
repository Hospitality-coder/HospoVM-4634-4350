import { useEffect, useState } from "react";
import { FileUp } from "lucide-react";
import { Button, ErrorNote, Field, Input, Loading, Modal, Pill, Select } from "@/components/ui/kit";
import { useEventImportScan, usePreviewEventImport, useSaveEventImport } from "@/queries/event-tools";
import { useVenue } from "@/lib/venue";
import { dayLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { BOOKING_LABEL, BOOKING_STATUSES, EVENT_FILE_LIMIT, EVENT_TIME, EVENT_TYPES, eventPeriod, validEventDate, type EventPeriod } from "../../shared/event-import";

type Scan = NonNullable<ReturnType<typeof useEventImportScan>["data"]>;
type Review = Extract<Scan, { status: "ready" }>["data"];
type Row = Review["rows"][number] & { selected: boolean };
type Range = NonNullable<ReturnType<typeof eventPeriod>>;
const fmt = (date: string) => dayLabel(date, { day: "numeric", month: "short", year: "numeric" });
const label = { function: "Function", private: "Private dining", event: "Event" };
const formatBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const read = new FileReader();
  read.onload = () => resolve(String(read.result).split(",", 2)[1] ?? "");
  read.onerror = () => reject(new Error("Can’t read this file on your device."));
  read.readAsDataURL(file);
});
function missing(r: Row, range: Range) {
  return [
    !r.title.trim() && "Booking name", (!validEventDate(r.date) || r.date < range.from || r.date > range.to) && "Date in period",
    !EVENT_TIME.test(r.start) && "Start", !EVENT_TIME.test(r.end) && "End", !/^\d{1,6}$/.test(r.guests) && "Guests", !r.venueId && "Venue", !r.status && "Status",
  ].filter(Boolean);
}
export function EventImportModal({ defaultDate, onClose, onSaved }: { defaultDate: string; onClose: () => void; onSaved: (date: string, venueIds: number[]) => void }) {
  const { venues, venueId } = useVenue();
  const [date, setDate] = useState(defaultDate);
  const [period, setPeriod] = useState<EventPeriod>("weekly");
  const [fallback, setFallback] = useState<number | null>(venueId);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [sending, setSending] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const request = usePreviewEventImport();
  const scan = useEventImportScan(jobId);
  const range = eventPeriod(period, date);
  const ready = scan.data?.status === "ready" ? scan.data.data : null;
  const scanning = !!jobId && !scan.error && (!scan.data || scan.data.status === "reading");
  const failed = scan.data?.status === "failed" ? new Error(scan.data.message) : null;
  const start = async () => {
    if (!file || !range || sending) return;
    setError(null);
    if (file.size === 0 || file.size > EVENT_FILE_LIMIT) { setError(new Error("Choose a non-empty file up to 10 MB.")); return; }
    setSending(true);
    try { setJobId((await request.mutateAsync({ period, date, fallback, filename: file.name, base64: await formatBase64(file) })).jobId); }
    catch (e) { setError(e); }
    finally { setSending(false); }
  };
  if (ready && range && jobId) return <EventReview key={jobId} review={ready} range={range} jobId={jobId} filename={file?.name ?? ""} onClose={onClose} onSaved={onSaved} onBack={() => { setJobId(null); setError(null); }} />;
  return <Modal open eyebrow="Events & Functions" title="Import bookings" onClose={sending ? () => {} : onClose} footer={<>
    <Button variant="secondary" disabled={sending} onClick={onClose}>Cancel</Button>
    <Button icon={<FileUp className="size-4" />} loading={sending || scanning} disabled={!file || !range} onClick={() => void start()}>Read bookings</Button>
  </>}>
    <div className="space-y-4">
      <p className="text-[13px] text-mute">Read a PDF, screenshot or Excel (.xlsx) booking report. Nothing goes on the calendar until you review and confirm.</p>
      <div className="flex flex-wrap gap-2"><Pill tone="jade">Green · Definite</Pill><Pill tone="navy">Blue · Tentative</Pill></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Import period"><Select disabled={scanning || sending} value={period} onChange={(e) => setPeriod(e.target.value as EventPeriod)}><option value="daily">Daily</option><option value="weekly">Weekly (Monday–Sunday)</option><option value="monthly">Monthly</option></Select></Field>
        <Field label={period === "daily" ? "Booking date" : period === "weekly" ? "Any date in the week" : "Any date in the month"}><Input disabled={scanning || sending} type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        {range && <p className="text-[12px] font-medium sm:col-span-2">{fmt(range.from)}{range.to !== range.from && ` – ${fmt(range.to)}`}</p>}
      </div>
      <Field label="Venue if missing from the file" hint="Printed venues take precedence. Unmatched venues are flagged for review.">
        <Select disabled={scanning || sending} value={fallback ?? ""} onChange={(e) => setFallback(e.target.value ? Number(e.target.value) : null)}>
          <option value="">Choose per booking during review</option>{venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </Select>
      </Field>
      <Field label="Booking file" hint="Up to 10 MB. Excel imports read booking fields only. For PDFs and screenshots, remove contact or payment details before using the AI reader.">
        <Input className="pt-1.5" type="file" disabled={scanning || sending} accept=".xlsx,.pdf,.png,.jpeg,.jpg,.webp" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setJobId(null); setError(null); }} />
      </Field>
      {scanning && <Loading label="Reading the report and checking the calendar…" />}
      {!!(error || scan.error || failed) && <ErrorNote error={error || scan.error || failed} />}
    </div>
  </Modal>;
}

function EventReview({ review, range, jobId, filename, onClose, onBack, onSaved }: { review: Review; range: Range; jobId: string; filename: string; onClose: () => void; onBack: () => void; onSaved: (date: string, venueIds: number[]) => void }) {
  const { venues } = useVenue();
  const save = useSaveEventImport();
  const [rows, setRows] = useState<Row[]>(() => review.rows.map((r) => ({ ...r, selected: !r.excluded && !r.duplicate && !missing({ ...r, selected: true }, range).length })));
  const [result, setResult] = useState<Awaited<ReturnType<typeof save.mutateAsync>> | null>(null);
  const [visible, setVisible] = useState(15);
  const [reviewed, setReviewed] = useState(false);
  useEffect(() => { if (result) document.querySelector("#event-import-result")?.scrollIntoView({ block: "nearest" }); }, [result]);
  const change = (row: number, patch: Partial<Row>) => { setReviewed(false); setRows((rs) => rs.map((r) => r.row === row ? { ...r, ...patch } : r)); };
  const selected = rows.filter((r) => r.selected);
  const blocked = selected.some((r) => missing(r, range).length > 0);
  const commit = () => save.mutate({ jobId, rows: selected.flatMap((r) => !r.venueId || !r.status ? [] : [{ ...r, venueId: r.venueId, status: r.status, guests: Number(r.guests) }]) }, { onSuccess: setResult });
  return <Modal wide open eyebrow="Events & Functions" title={result ? "Import complete" : "Review bookings"} onClose={save.isPending && !result ? () => {} : onClose} footer={result ? <>
    <Button variant="secondary" onClick={onClose}>Close</Button>{result.first && <Button onClick={() => onSaved(result.first!, result.venues)}>View calendar</Button>}
  </> : <>
    <Button variant="secondary" disabled={save.isPending} onClick={onBack}>Back</Button>
    <Button disabled={blocked || !selected.length || !reviewed || rows.length > visible} loading={save.isPending} onClick={commit}>Add {selected.length} to calendar</Button>
  </>}>
    {result ? <div id="event-import-result" className="space-y-3 text-[13px]" aria-live="polite">
      <p><strong>{result.saved}</strong> added · <strong>{result.skipped.length}</strong> duplicate{result.skipped.length === 1 ? "" : "s"} skipped · <strong>{rows.length - selected.length}</strong> not selected.</p>
      <p className="text-mute">No existing bookings were changed.</p>
      {result.skipped.length > 0 && <ul className="list-disc pl-5">{result.skipped.map((r, i) => <li key={i}>{r.title} · {r.date} {r.start}</li>)}</ul>}
    </div> : <div className="space-y-4">
      <div>
        <div className="break-words text-[13px] font-semibold">{filename} · {rows.length} found</div>
        <p className="mt-1 text-[12px] text-mute">{fmt(range.from)}{range.from !== range.to && ` – ${fmt(range.to)}`} · Check the dates, names and colours against the source. Incomplete and possible duplicate bookings aren’t selected by default.</p>
      </div>
      {review.warnings.map((warning, i) => <p key={i} className="text-[12px] text-cinnabar">{warning}</p>)}
      <div className="space-y-3">
        {rows.slice(0, visible).map((r) => {
          const needs = missing(r, range);
          const status = r.status && BOOKING_LABEL[r.status];
          const check = r.duplicate || r.warning || needs.length > 0 || !r.functionType || r.usedFallback;
          return <section key={r.row} aria-label={`Booking ${r.row + 1}`} className={cn("rounded-xl border p-3 sm:p-4", check ? "border-gold/55 bg-paper-2/40" : "border-line")}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-[13px] font-semibold"><input type="checkbox" aria-label={`Include booking ${r.row + 1}`} checked={r.selected} disabled={r.excluded || save.isPending} onChange={(e) => change(r.row, { selected: e.target.checked })} className="accent-[var(--cinnabar)]" /> Include booking {r.row + 1}</label>
              {status ? <Pill tone={r.status === "definite" ? "jade" : "navy"}>{status}</Pill> : <Pill tone="amber">Check status</Pill>}
            </div>
            <p className="mb-3 text-[12px] text-mute">{r.source || `Source booking ${r.row + 1}`}{r.venue && ` · Printed venue: ${r.venue}`}{r.usedFallback && " · Using fallback venue"}</p>
            <fieldset disabled={r.excluded || save.isPending} className="grid gap-3 sm:grid-cols-2">
              <Field label="Booking name" className="sm:col-span-2"><Input value={r.title} maxLength={160} onChange={(e) => change(r.row, { title: e.target.value })} /></Field>
              <Field label="Date"><Input type="date" min={range.from} max={range.to} value={r.date} onChange={(e) => change(r.row, { date: e.target.value })} /></Field>
              <div className="grid grid-cols-2 gap-2"><Field label="Start"><Input className="px-1.5 sm:px-3" type="time" value={r.start} onChange={(e) => change(r.row, { start: e.target.value })} /></Field><Field label="End"><Input className="px-1.5 sm:px-3" type="time" value={r.end} onChange={(e) => change(r.row, { end: e.target.value })} /></Field></div>
              <Field label="Venue"><Select value={r.venueId ?? ""} onChange={(e) => change(r.row, { venueId: Number(e.target.value) || null, usedFallback: false })}><option value="">Choose venue</option>{venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Field>
              <Field label="Area / space"><Input value={r.area} maxLength={160} onChange={(e) => change(r.row, { area: e.target.value })} /></Field>
              <Field label="Function type (as listed)"><Input placeholder="e.g. Birthday lunch" value={r.functionType} maxLength={160} onChange={(e) => change(r.row, { functionType: e.target.value })} /></Field>
              <Field label="Calendar category"><Select value={r.type} onChange={(e) => change(r.row, { type: e.target.value as Row["type"] })}>{EVENT_TYPES.map((t) => <option key={t} value={t}>{label[t]}</option>)}</Select></Field>
              <Field label="Guests"><Input type="number" min={0} max={999999} value={r.guests} onChange={(e) => change(r.row, { guests: e.target.value })} /></Field>
              <Field label="Booking status"><Select value={r.status} onChange={(e) => change(r.row, { status: e.target.value as Row["status"] })}><option value="">Choose status</option>{BOOKING_STATUSES.map((s) => <option key={s} value={s}>{BOOKING_LABEL[s]}</option>)}</Select></Field>
            </fieldset>
            {(r.warning || r.duplicate || needs.length > 0 || !r.functionType) && <p className="mt-3 text-[12px] text-[#82521b]">{[r.warning, r.duplicate, needs.length && `Check: ${needs.join(", ")}.`, !r.functionType && "No function type listed; check the calendar category."].filter(Boolean).join(" ")}</p>}
          </section>;
        })}
      </div>
      {rows.length > visible && <Button variant="secondary" onClick={() => { setReviewed(false); setVisible((n) => n + 15); }}>Show more bookings ({rows.length - visible} left)</Button>}
      <label className="flex items-start gap-2 rounded-xl border border-line bg-paper-2/40 p-3 text-[13px]"><input type="checkbox" aria-label="I’ve checked the selected bookings against the source" className="mt-0.5 accent-[var(--cinnabar)]" checked={reviewed} disabled={save.isPending || rows.length > visible} onChange={(e) => setReviewed(e.target.checked)} />I’ve checked the selected bookings against the source.</label>
      <div className="text-[12px] text-mute" aria-live="polite">{selected.length} selected{blocked && " · Fill in the flagged fields or unselect those bookings."}</div>
      {save.error && <ErrorNote error={save.error} />}
    </div>}
  </Modal>;
}
