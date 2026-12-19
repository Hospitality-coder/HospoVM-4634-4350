import { useState } from "react";
import { ChevronLeft, ChevronRight, History, RefreshCw } from "lucide-react";
import { Button, Card, Empty, ErrorNote, Field, Input, Loading, PageHeader, Pill, Select } from "@/components/ui/kit";
import { useActivityLog, type ActivityFilters } from "@/queries/activity-log";
import { ACTIVITY_AREAS, ACTIVITY_TIME_ZONE } from "../../../shared/activity-log";

const dateFormat = new Intl.DateTimeFormat("en-AU", { timeZone: ACTIVITY_TIME_ZONE, day: "numeric", month: "short", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("en-AU", { timeZone: ACTIVITY_TIME_ZONE, hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" });
const columns = "md:grid-cols-[minmax(9rem,1fr)_minmax(7rem,.9fr)_minmax(7rem,.9fr)_minmax(9rem,1.5fr)]";
const initial = { manager: "", area: "", from: "", to: "" } as const;

function tone(action: string) {
  if (["Approved", "Created and approved", "Verified", "Published", "Granted"].includes(action)) return "jade";
  if (["Declined", "Sent back", "Cancelled", "Removed", "Revoked", "Verification removed"].includes(action)) return "amber";
  return "mute";
}

export default function ActivityLog() {
  const [draft, setDraft] = useState<{ manager: string; area: NonNullable<ActivityFilters["area"]> | ""; from: string; to: string }>(initial);
  const [filters, setFilters] = useState<ActivityFilters>({});
  const [pages, setPages] = useState<number[]>([]);
  const q = useActivityLog({ ...filters, before: pages.at(-1) });
  const filtered = Boolean(filters.manager || filters.from || filters.to || filters.area);
  const badDates = !!(draft.from && draft.to && draft.from > draft.to);

  return <>
    <PageHeader eyebrow="Admin · Read only" title="Activity Log"
      subtitle="See who made manager edits, changed settings or approved requests across the group. All times are in Melbourne."
      actions={<Button variant="secondary" disabled={q.isFetching} icon={<RefreshCw className="size-4" />} onClick={() => {
        if (pages.length) setPages([]);
        else void q.refetch();
      }}>Refresh</Button>} />
    <Card className="mb-4 p-4">
      <form onSubmit={(e) => {
        e.preventDefault();
        if (badDates) return;
        setFilters({ manager: draft.manager.trim() || undefined, area: draft.area || undefined, from: draft.from || undefined, to: draft.to || undefined });
        setPages([]);
      }}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Field label="Manager"><Input className="w-full" value={draft.manager} maxLength={120} placeholder="Account name" onChange={(e) => setDraft({ ...draft, manager: e.target.value })} /></Field>
          <Field label="Area"><Select aria-label="Area" className="w-full" value={draft.area} onChange={(e) => setDraft({ ...draft, area: e.target.value as typeof draft.area })}>
            <option value="">All areas</option>{ACTIVITY_AREAS.map((area) => <option key={area}>{area}</option>)}
          </Select></Field>
          <Field label="From date"><Input className="w-full min-w-0" type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></Field>
          <Field label="To date"><Input className="w-full min-w-0" type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></Field>
        </div>
        {badDates && <p role="alert" className="mt-2 text-[12px] text-cinnabar">The end date must be on or after the start date.</p>}
        <div className="mt-3 flex gap-2">
          <Button type="submit" size="sm" disabled={badDates}>Apply filters</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setDraft(initial); setFilters({}); setPages([]); }}>Clear filters</Button>
        </div>
      </form>
    </Card>
    {q.isLoading ? <Loading /> : q.error ? <ErrorNote error={q.error} /> : q.data && <Card className="overflow-hidden">
      {q.data.entries.length === 0 ? <Empty icon={<History className="size-5" />}
        title={filtered ? "No matching activity" : "No manager activity yet"}
        body={filtered ? "Try a different name, area or date range." : "New manager edits, setup changes and approvals will appear here. Earlier activity isn’t included."} /> : <>
        <div aria-hidden className={`hidden border-b border-line bg-paper-2 px-4 py-3 text-[11.5px] font-medium tracking-wide text-mute uppercase md:grid md:gap-4 ${columns}`}>
          <span>Melbourne date & time</span><span>Manager</span><span>Action</span><span>Record / venue</span>
        </div>
        <ul aria-label="Manager activity" className="divide-y divide-line/60">
          {q.data.entries.map((entry) => {
            const when = new Date(entry.occurredAt);
            const venue = entry.venue ?? (entry.venueId ? `Venue #${entry.venueId}` : null);
            return <li key={entry.id} className={`grid gap-2.5 px-4 py-3.5 text-[13px] md:items-start md:gap-4 ${columns}`}>
              <time className="min-w-0 text-mute" dateTime={when.toISOString()}>
                <span className="mr-2 text-ink md:mr-0 md:block">{dateFormat.format(when)}</span>{timeFormat.format(when)}
              </time>
              <div className="min-w-0 break-words font-medium"><span className="mr-2 text-mute md:sr-only">By</span>{entry.manager}</div>
              <div className="min-w-0"><Pill tone={tone(entry.action)}>{entry.action}</Pill></div>
              <div className="min-w-0 break-words">
                <div className="font-medium">{entry.record}</div>
                <div className="text-[12px] text-mute">{venue ? `${entry.area} · ${venue}` : entry.area}</div>
              </div>
            </li>;
          })}
        </ul>
      </>}
      {(pages.length > 0 || q.data.next !== null) && <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-3">
        <Button size="sm" variant="secondary" disabled={!pages.length} onClick={() => setPages(pages.slice(0, -1))} icon={<ChevronLeft className="size-4" />}>Newer</Button>
        <span className="text-[12px] text-mute">Page {pages.length + 1}</span>
        <Button size="sm" variant="secondary" disabled={q.data.next === null} onClick={() => {
          if (q.data.next !== null) setPages([...pages, q.data.next]);
        }}>Older <ChevronRight className="size-4" /></Button>
      </div>}
    </Card>}
  </>;
}
