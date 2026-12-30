import { TeamTabs } from "@/components/team-tabs";
import { matchesTeam, type TeamView } from "../../shared/teams";
import { PostedRosterPdfs } from "@/components/posted-roster-pdfs";
import { useEffect, useRef, useState } from "react";
import { Link, useSearch } from "wouter";
import { AlertTriangle, ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Copy, Eye, EyeOff, ListOrdered, Plus, Send, Trash2, CalendarDays, FileSpreadsheet, Plane } from "lucide-react";
import { useArrangeLane, useCopyWeek, useCreateShift, useMyShifts, usePublishWeek, useRemoveShift, useRosterWeek, useUpdateShift } from "@/queries/roster";
import { useVenue } from "@/lib/venue";
import { useMe } from "@/lib/me";
import { addDays, aud, dayLabel, num, todayISO, weekStart } from "@/lib/format";
import { toast } from "@/lib/toast";
import { validTakingsDate } from "../../shared/takings";
import { isHalfDayLeave, shiftOverlapsService } from "../../shared/leave";
import { cn } from "@/lib/utils";
import { Avatar, Button, Card, CardHeader, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Pill, Reveal, Select, Textarea } from "@/components/ui/kit";
import { VenueTabs } from "@/components/venue-tabs";
import { DUTIES, DUTY_LABEL, type Duty } from "../../shared/roster-duty";
import { RosterDuty } from "@/components/roster-duty";
import { RosterImportModal } from "@/components/roster-import";

const STATIONS = ["Floor", "Bar", "Host", "Wok", "Dim Sum", "Prep", "Dish", "Manager", "Tea Bar"];
const STATION_TINT: Record<string, string> = {
  Floor: "#F7DDD6", Bar: "#F1E6CF", Host: "#DEDBF0", Wok: "#F6E8C8", "Dim Sum": "#DCEBE3", Prep: "#EBE3D4", Dish: "#E7E2DA", Manager: "#E3D7F0", "Tea Bar": "#E5EEDC",
};

type Week = NonNullable<ReturnType<typeof useRosterWeek>["data"]>;
type Shift = Week["shifts"][number];
type Draft = { id?: number; userId: string; date: string; start: string; end: string; breakMins: number; station: string; notes: string; duty?: string | null };

export default function Roster() {
  const search = useSearch();
  return <RosterPage key={search} search={search} />;
}

function RosterPage({ search }: { search: string }) {
  const me = useMe();
  const { firstVenueId, venues, setVenueId } = useVenue();
  const params = new URLSearchParams(search);
  const linkedVenue = Number(params.get("venue"));
  const validVenue = venues.some((v) => v.id === linkedVenue);
  const openedLink = useRef(false);
  useEffect(() => { if (!openedLink.current && linkedVenue && validVenue) { openedLink.current = true; setVenueId(linkedVenue); } }, [linkedVenue, validVenue, setVenueId]);
  const [importing, setImporting] = useState(false);
  const [ws, setWs] = useState(() => { const week = params.get("week") ?? ""; return weekStart(validTakingsDate(week) ? week : todayISO()); });
  const [teamTab, setTeamTab] = useState<TeamView>("all");
  const rosterTeam = me.role === "staff" && me.team !== "Both" ? me.team : undefined;
  const view = me.teamViews ? rosterTeam ?? teamTab : "all";
  const q = useRosterWeek(firstVenueId, ws);
  const arrangeLane = useArrangeLane();
  const publish = usePublishWeek();
  const layoutSaving = arrangeLane.isPending || publish.isPending;
  const copy = useCopyWeek();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [arrangingKey, setArrangingKey] = useState<string | null>(null);
  const [hiddenListKey, setHiddenListKey] = useState<string | null>(null);
  const layoutKey = `${firstVenueId}:${ws}`;
  const arranging = arrangingKey === layoutKey;
  const showHidden = hiddenListKey === layoutKey;
  const layout = q.data?.planningLanes;
  const activeStaff = (q.data?.staff ?? []).filter((person) => matchesTeam(person.team, view));
  const staffById = new Map(activeStaff.map((s) => [s.id, s]));
  const hiddenIds = new Set(layout?.hiddenStaff);
  const orderedStaff = [...new Set([...(layout?.staffOrder ?? []), ...staffById.keys()])].flatMap((id) => staffById.get(id) ?? []);
  const visibleStaff = orderedStaff.filter((s) => !hiddenIds.has(s.id));
  const hiddenStaff = orderedStaff.filter((s) => hiddenIds.has(s.id));
  const changeLane = (userId: string, action: "up" | "down" | "hide" | "restore") => arrangeLane.mutate({ venueId: firstVenueId, weekStart: ws, userId, action });
  const today = todayISO();

  return (
    <div>
      <PageHeader
        eyebrow="People"
        title="Roster"
        subtitle={`Week of ${dayLabel(ws, { day: "numeric", month: "long", year: "numeric" })}`}
        actions={
          <>
            <VenueTabs />
            <div className="flex items-center rounded-[10px] border border-line bg-card">
              <button className="p-2 text-mute hover:text-ink" onClick={() => setWs(addDays(ws, -7))}>
                <ChevronLeft className="size-4" />
              </button>
              <button className="px-2 text-[12.5px] font-medium" onClick={() => setWs(weekStart(todayISO()))}>
                This week
              </button>
              <button className="p-2 text-mute hover:text-ink" onClick={() => setWs(addDays(ws, 7))}>
                <ChevronRight className="size-4" />
              </button>
            </div>
            {q.data?.canEdit && (
              <>
                <Button variant="secondary" icon={<FileSpreadsheet className="size-4" />} onClick={() => setImporting(true)}>
                  Import
                </Button>
                <Button variant="secondary" icon={<Copy className="size-4" />} loading={copy.isPending} onClick={() => confirm("Replace this week with a copy of last week?") && copy.mutate({ venueId: firstVenueId, weekStart: ws })}>
                  Copy last week
                </Button>
                <Button icon={<Send className="size-4" />} loading={publish.isPending} disabled={arrangeLane.isPending || (!q.data.totals.unpublished && !q.data.visibilityPending)} onClick={() => publish.mutate({ venueId: firstVenueId, weekStart: ws }, { onSuccess: (result) => { if (result.deliveryFailed) toast("Roster published, but some alerts could not be delivered."); } })}>
                  Publish{q.data.totals.unpublished ? ` (${q.data.totals.unpublished})` : ""}
                </Button>
              </>
            )}
          </>
        }
      />
      {me.teamViews && firstVenueId > 0 && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-3"><TeamTabs value={view} onChange={setTeamTab} restrictedTo={rosterTeam} />{view !== "all" && q.data?.canEdit && <span className="text-xs text-mute">Shift import, copy and publish still apply to the venue roster.</span>}</div>
          <PostedRosterPdfs key={`${firstVenueId}:${ws}`} venueId={firstVenueId} venueName={venues.find((v) => v.id === firstVenueId)?.shortName ?? "Venue"} week={ws} view={view} />
        </>
      )}
      {me.onboardingLocked || me.role === "staff" ? <MyShifts /> : null}
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {q.data && (
        <Reveal>
          <div className="mb-4 flex flex-wrap gap-3">
            <Pill tone="mute">{num(q.data.totals.hours, 1)} hours</Pill>
            {q.data.totals.cost != null && <Pill tone="gold">{aud(q.data.totals.cost)} wages</Pill>}
            {q.data.canEdit && q.data.totals.unpublished > 0 && <Pill tone="amber">{q.data.totals.unpublished} unpublished</Pill>}
            {q.data.visibilityPending && <Pill tone="amber">Lane visibility changes not yet published</Pill>}
          </div>
          {layout && activeStaff.length > 0 && (
            <div className="mb-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" aria-pressed={arranging} icon={<ListOrdered className="size-4" />} onClick={() => setArrangingKey(arranging ? null : layoutKey)}>
                  {arranging ? "Done arranging" : "Arrange staff"}
                </Button>
                {hiddenStaff.length > 0 && <Button size="sm" variant="secondary" aria-expanded={showHidden} icon={<EyeOff className="size-4" />} onClick={() => setHiddenListKey(showHidden ? null : layoutKey)}>Hidden staff ({hiddenStaff.length})</Button>}
                {(arranging || hiddenStaff.length > 0 || q.data.visibilityPending) && <span className="text-[12px] text-mute">Publish applies hidden or restored rows to the staff roster. Lane order stays planning-only, and staff can still see their shifts under My shifts.</span>}
                {arrangeLane.isPending && <output className="text-[12px] text-mute">Saving layout…</output>}
              </div>
              {showHidden && hiddenStaff.length > 0 && (
                <Card className="mt-2 divide-y divide-line px-3" aria-label="Hidden staff lanes">
                  {hiddenStaff.map((s) => (
                    <div key={s.id} className="flex items-center justify-between gap-2 py-1.5 text-[12.5px]">
                      <span>{s.name}</span>
                      <Button size="sm" variant="ghost" disabled={layoutSaving} icon={<Eye className="size-4" />} aria-label={`Restore ${s.name}`} onClick={() => changeLane(s.id, "restore")}>Restore</Button>
                    </div>
                  ))}
                </Card>
              )}
            </div>
          )}
          <Card className="overflow-hidden">
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[980px] border-collapse text-[12.5px]">
                <thead>
                  <tr className="bg-paper-2 text-left">
                    <th className="sticky left-0 z-10 w-[200px] bg-paper-2 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-mute">Team</th>
                    {q.data.days.map((d) => (
                      <th key={d} className={cn("px-2 py-2.5 text-[11px] font-semibold uppercase tracking-wider", d === today ? "text-cinnabar" : "text-mute")}>
                        {dayLabel(d)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleStaff.map((s, index) => {
                    const mine = q.data.shifts.filter((x) => x.userId === s.id);
                    const staffLeave = q.data.leave.filter((l) => l.userId === s.id);
                    const hrs = mine.reduce((a, x) => a + x.hours, 0);
                    return (
                      <tr key={s.id} className={cn("border-t border-line/70", s.id === me.id && "bg-gold-soft/30")}>
                        <td className="sticky left-0 z-10 bg-card px-4 py-2">
                          <div className="flex items-center gap-2.5">
                            <Avatar name={s.name} color={s.avatarColor} size={28} />
                            <div className="min-w-0">
                              <div className="truncate font-medium">{s.name}</div>
                              <div className="text-[11px] text-mute">
                                {s.position} · {num(hrs, 1)}h
                              </div>
                            </div>
                          </div>
                          {layout && arranging && (
                            <div className="mt-1 flex gap-0.5">
                              <Button size="sm" className="size-8 px-0" variant="ghost" icon={<ArrowUp className="size-4" />} aria-label={`Move ${s.name} up`} title="Move up" disabled={layoutSaving || index === 0} onClick={() => changeLane(s.id, "up")} />
                              <Button size="sm" className="size-8 px-0" variant="ghost" icon={<ArrowDown className="size-4" />} aria-label={`Move ${s.name} down`} title="Move down" disabled={layoutSaving || index === visibleStaff.length - 1} onClick={() => changeLane(s.id, "down")} />
                              <Button size="sm" className="size-8 px-0" variant="ghost" icon={<EyeOff className="size-4" />} aria-label={`Hide ${s.name}`} title="Hide lane" disabled={layoutSaving} onClick={() => changeLane(s.id, "hide")} />
                            </div>
                          )}
                        </td>
                        {q.data.days.map((d) => {
                          const cell = mine.filter((x) => x.date === d);
                          const sameDay = staffLeave.filter((l) => l.startDate <= d && l.endDate >= d);
                          const fullDay = sameDay.find((l) => !isHalfDayLeave(l.type));
                          const markers = [...(fullDay ? [fullDay] : []), ...sameDay.filter((l) => isHalfDayLeave(l.type))];
                          const next = addDays(d, 1);
                          const serviceLeave = [...sameDay, ...staffLeave.filter((l) => l.startDate === next)].filter((l) => isHalfDayLeave(l.type));
                          return (
                            <td key={d} className={cn("h-[58px] min-w-[110px] border-l border-line/50 p-1 align-top", d === today && "bg-cinnabar-soft/20")}>
                              <div className="flex flex-col gap-1">
                                {markers.map((off) => (
                                  <Link key={off.id}
                                    href={`/leave?r=${off.id}`}
                                    title={`${off.typeLabel} · ${off.status === "approved" ? "approved" : "awaiting approval"}`}
                                    className={cn(
                                      "flex items-center gap-1 truncate rounded-md px-1.5 py-1 text-[10.5px] font-medium",
                                      off.status === "approved" ? "bg-jade-soft text-jade" : "border border-dashed border-amber bg-amber-soft/60 text-[#8f5f0c]",
                                    )}
                                  >
                                    <Plane className="size-3 shrink-0" />
                                    <span className={isHalfDayLeave(off.type) ? "leading-tight" : "truncate"}>
                                      {isHalfDayLeave(off.type) ? `${off.typeLabel}${off.status === "pending" ? " · Pending" : ""}` : `On leave · ${off.typeLabel.replace(/ Leave$/, "")}${off.status === "pending" ? " ?" : ""}`}
                                    </span>
                                  </Link>
                                ))}
                                {cell.map((x) => {
                                  const overlapping = serviceLeave.filter((l) => shiftOverlapsService(x.start, x.end, l.type, l.startDate === next));
                                  const conflicts = [...new Set(overlapping.map((l) => `${l.typeLabel}${l.status === "pending" ? " (pending)" : ""}`))];
                                  return <ShiftChip key={x.id} s={x} conflicts={conflicts} canEdit={q.data.canEdit} onClick={() => setDraft({ id: x.id, userId: x.userId, date: x.date, start: x.start, end: x.end, breakMins: x.breakMins, station: x.station, duty: x.duty, notes: x.notes ?? "" })} />;
                                })}
                                {q.data.canEdit && (
                                  <button
                                    onClick={() => setDraft({ userId: s.id, date: d, start: "11:00", end: "17:00", breakMins: 30, station: s.department === "Kitchen" ? "Wok" : "Floor", notes: "" })}
                                    className="grid h-6 place-items-center rounded-md text-mute/35 transition hover:bg-paper-2 hover:text-ink"
                                  >
                                    <Plus className="size-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {activeStaff.length === 0 && <Empty title={q.data.allPostedLanesHidden ? "No staff rows shown on this roster" : view === "all" ? "No team assigned to this venue" : `No ${view} staff rows shown`} />}
            {activeStaff.length > 0 && visibleStaff.length === 0 && <Empty title="All staff lanes are hidden" body="Open Hidden staff to restore a lane." />}
          </Card>
        </Reveal>
      )}
      {importing && (
        <RosterImportModal
          venueId={firstVenueId}
          venueName={venues.find((v) => v.id === firstVenueId)?.name ?? "this venue"}
          onClose={() => setImporting(false)}
          onDone={setWs}
        />
      )}
      {draft && <ShiftModal draft={draft} onClose={() => setDraft(null)} staff={q.data?.staff ?? []} />}
    </div>
  );
}

function ShiftChip({ s, conflicts, canEdit, onClick }: { s: Shift; conflicts: string[]; canEdit: boolean; onClick: () => void }) {
  return (
    <button
      disabled={!canEdit}
      onClick={onClick}
      className={cn("w-full rounded-md px-2 py-1 text-left transition disabled:cursor-default", !s.published && "ring-1 ring-amber ring-dashed")}
      style={{ background: STATION_TINT[s.station] ?? "#EBE3D4" }}
    >
      <div className="tnum text-[11.5px] font-semibold text-ink">
        {s.start}–{s.end}
      </div>
      <div className="flex items-center justify-between text-[10.5px] text-ink/60">
        <span>{s.station}</span>
        {s.cost != null && <span className="tnum">{aud(s.cost)}</span>}
      </div>
      <RosterDuty duty={s.duty} />
      {conflicts.length > 0 && <span className="mt-0.5 flex items-start gap-1 text-[10px] font-medium leading-tight text-[#794b00]"><AlertTriangle aria-hidden="true" className="size-3 shrink-0" />Overlaps {conflicts.join(", ")}</span>}
    </button>
  );
}

function ShiftModal({ draft, onClose, staff }: { draft: Draft; onClose: () => void; staff: Week["staff"] }) {
  const { firstVenueId } = useVenue();
  const [d, setD] = useState(draft);
  const create = useCreateShift();
  const update = useUpdateShift();
  const remove = useRemoveShift();
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const save = () => {
    const body = { venueId: firstVenueId, userId: d.userId, date: d.date, start: d.start, end: d.end, breakMins: d.breakMins, station: d.station, duty: DUTIES.includes(d.duty as Duty) ? d.duty as Duty : null, notes: d.notes || null };
    if (d.id) update.mutate({ ...body, id: d.id }, { onSuccess: onClose });
    else create.mutate(body, { onSuccess: onClose });
  };
  return (
    <Modal
      open
      onClose={onClose}
      eyebrow={dayLabel(d.date, { weekday: "long", day: "numeric", month: "long" })}
      title={d.id ? "Edit shift" : "Add shift"}
      footer={
        <>
          {d.id && (
            <Button variant="danger" className="mr-auto" icon={<Trash2 className="size-4" />} loading={remove.isPending} onClick={() => remove.mutate({ id: d.id! }, { onSuccess: onClose })}>
              Remove
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={create.isPending || update.isPending} onClick={save}>Save shift</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Team member" className="sm:col-span-2">
          <Select value={d.userId} onChange={(e) => set("userId", e.target.value)}>
            {staff.map((s) => <option key={s.id} value={s.id}>{s.name} — {s.position}</option>)}
          </Select>
        </Field>
        <Field label="Date"><Input type="date" value={d.date} onChange={(e) => set("date", e.target.value)} /></Field>
        <Field label="Station">
          <Select value={d.station} onChange={(e) => set("station", e.target.value)}>
            {STATIONS.map((s) => <option key={s}>{s}</option>)}
          </Select>
        </Field>
        <Field label="Start"><Input type="time" value={d.start} onChange={(e) => set("start", e.target.value)} /></Field>
        <Field label="Finish"><Input type="time" value={d.end} onChange={(e) => set("end", e.target.value)} /></Field>
        <Field label="Unpaid break (mins)"><Input type="number" min={0} value={d.breakMins} onChange={(e) => set("breakMins", Number(e.target.value))} /></Field>
        <Field label="Duty"><Select value={d.duty ?? ""} onChange={(e) => set("duty", e.target.value || null)}><option value="">None</option>{DUTIES.map((v) => <option value={v} key={v}>{DUTY_LABEL[v]}</option>)}</Select></Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea value={d.notes} onChange={(e) => set("notes", e.target.value)} className="min-h-[60px]" /></Field>
      </div>
      <p className="mt-3 text-[11.5px] text-mute">Edited shifts return to draft until the week is published again.</p>
    </Modal>
  );
}

function MyShifts() {
  const q = useMyShifts();
  return (
    <Card className="mb-5">
      <CardHeader eyebrow="Next two weeks" title="My shifts" />
      <div className="px-5 pb-4">
        {q.isLoading ? (
          <Loading className="py-6" />
        ) : !q.data?.length ? (
          <Empty title="No published shifts yet" icon={<CalendarDays className="size-5" />} />
        ) : (
          <div className="flex gap-3 overflow-x-auto pb-1">
            {q.data.map((s) => (
              <div key={s.id} className="min-w-[140px] rounded-[12px] border border-line bg-paper-2/50 px-3 py-2.5">
                <div className="text-[11px] uppercase tracking-wider text-mute">{dayLabel(s.date)}</div>
                <div className="font-display tnum text-[22px] font-semibold leading-tight">
                  {s.start}–{s.end}
                </div>
                <div className="text-[11.5px] text-mute">{s.station} · {num(s.hours, 1)}h</div>
                <RosterDuty duty={s.duty} />
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
