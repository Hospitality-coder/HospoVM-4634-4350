import { TeamTabs } from "@/components/team-tabs";
import { matchesTeam, type TeamView } from "../../shared/teams";
import { useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Palmtree, Plus } from "lucide-react";
import { useDecideLeave, useLeaveList, useLeaveRange, useLeaveRequest } from "@/queries/leave";
import { useVenue } from "@/lib/venue";
import { useCan, useMe } from "@/lib/me";
import { addDays, dayLabel, todayISO, weekStart } from "@/lib/format";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { Avatar, Button, Card, Empty, ErrorNote, Loading, Modal, PageHeader, Pill, Reveal, Tabs } from "@/components/ui/kit";
import { VenueTabs } from "@/components/venue-tabs";
import { LeaveDetail, LeaveForm } from "@/components/leave-modals";
import { STATUS_LABEL, STATUS_TONE, colorOf, rangeLabel, toneOf, type LeaveItem } from "@/lib/leave-ui";

function monthStart(d: string) {
  return d.slice(0, 8) + "01";
}
function shiftMonth(d: string, n: number) {
  const [y, m] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
}
const shortName = (n: string) => {
  const [a, b] = n.split(" ");
  return b ? `${a} ${b[0]}.` : a;
};

type Open = { kind: "form"; item: LeaveItem | null; date: string } | { kind: "day"; date: string } | null;

export default function Leave() {
  const can = useCan();
  const me = useMe();
  const teamView = me.role !== "staff" && can("leave", "view");
  const [team, setTeam] = useState<TeamView>("all");
  const filterTeam = teamView && me.teamViews;
  const approver = teamView && can("leave", "edit");
  const { venueId } = useVenue();
  const scope = teamView ? venueId : null;
  const today = todayISO();
  const [month, setMonth] = useState(monthStart(today));
  const [view, setView] = useState<"month" | "list">(() => (window.innerWidth < 768 && !teamView ? "list" : "month"));
  const gridStart = weekStart(month);
  const gridEnd = addDays(gridStart, 41);
  const range = useLeaveRange(scope, gridStart, gridEnd);
  const list = useLeaveList(scope);
  const [open, setOpen] = useState<Open>(null);

  // ?r=<id> deep link (push notifications) — detail modal.
  const search = useSearch();
  const [, navigate] = useLocation();
  const linkId = Number(new URLSearchParams(search).get("r")) || null;
  const [detailId, setDetailId] = useState<number | null>(null);
  const shownId = detailId ?? linkId;
  const known = [...(list.data?.items ?? []), ...(range.data?.items ?? [])].find((x) => x.id === shownId);
  const fetched = useLeaveRequest(shownId && !known ? shownId : null);
  const detail = known ?? fetched.data ?? null;
  const closeDetail = () => {
    setDetailId(null);
    if (linkId) navigate("/leave", { replace: true });
  };

  const byDay = useMemo(() => {
    const m = new Map<string, LeaveItem[]>();
    for (const r of range.data?.items ?? []) {
      if (filterTeam && !matchesTeam(r.team, team)) continue;
      for (let d = r.startDate < gridStart ? gridStart : r.startDate; d <= r.endDate && d <= gridEnd; d = addDays(d, 1)) {
        m.set(d, [...(m.get(d) ?? []), r]);
      }
    }
    return m;
  }, [range.data, gridStart, gridEnd, filterTeam, team]);
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));

  const items = (list.data?.items ?? []).filter((r) => !filterTeam || matchesTeam(r.team, team));
  const pending = items.filter((r) => r.status === "pending");
  const upcoming = items.filter((r) => r.status === "approved" && r.endDate >= today);
  const closed = items.filter((r) => !pending.includes(r) && !upcoming.includes(r)).sort((a, b) => b.startDate.localeCompare(a.startDate));
  const toDecide = pending.filter((r) => r.canDecide).length;
  const newRequest = (date = today) => setOpen({ kind: "form", item: null, date: date < today ? today : date });

  return (
    <div>
      <PageHeader
        eyebrow="People"
        title="Request Holiday"
        subtitle={approver ? "Leave requests from your team — approve, decline, plan cover, or add leave for a staff member." : teamView ? "See pending and approved leave at your venues. You can still request your own holiday." : "Ask for time off. Your manager approves every request."}
        actions={
          <>
            {teamView && <VenueTabs allowAll />}
            <Button icon={<Plus className="size-4" />} onClick={() => newRequest()}>Request holiday</Button>
          </>
        }
      />

      {filterTeam && <div className="mb-4"><TeamTabs value={team} onChange={setTeam} /></div>}
      {approver && toDecide > 0 && (
        <Reveal>
          <button
            onClick={() => setView("list")}
            className="mb-4 flex w-full items-center gap-3 rounded-[14px] border border-amber/40 bg-amber-soft px-4 py-3 text-left text-[13px] text-[#8f5f0c] transition hover:border-amber"
          >
            <AlertTriangle className="size-4 shrink-0" />
            <span className="flex-1"><b>{toDecide}</b> leave request{toDecide === 1 ? "" : "s"} awaiting your approval</span>
            {view === "month" && <span className="font-medium underline">Review</span>}
          </button>
        </Reveal>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        {view === "month" ? (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" icon={<ChevronLeft className="size-4" />} onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month" />
            <div className="font-display min-w-[170px] text-center text-[24px] font-semibold">{dayLabel(month, { month: "long", year: "numeric" })}</div>
            <Button size="sm" variant="secondary" icon={<ChevronRight className="size-4" />} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month" />
            <Button size="sm" variant="ghost" onClick={() => setMonth(monthStart(today))}>Today</Button>
          </div>
        ) : (
          <div className="font-display text-[24px] font-semibold">{teamView ? "Team requests" : "My requests"}</div>
        )}
        <Tabs value={view} onChange={setView} items={[{ value: "month", label: "Calendar" }, { value: "list", label: "List" }]} />
      </div>

      {view === "month" && (
        <>
          {range.isLoading && <Loading />}
          {range.error && <ErrorNote error={range.error} />}
          {range.data && (
            <Reveal>
              <Card className="overflow-hidden">
                <div className="grid grid-cols-7 border-b border-line bg-paper-2/50 text-[11px] font-medium tracking-wide text-mute uppercase">
                  {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="px-2 py-2">{d}</div>)}
                </div>
                <div className="grid grid-cols-7">
                  {days.map((d) => {
                    const inMonth = d.slice(0, 7) === month.slice(0, 7);
                    const dl = byDay.get(d) ?? [];
                    return (
                      <div
                        key={d}
                        onDoubleClick={() => newRequest(d)}
                        title="Double-click to request this day"
                        className={cn("min-h-[104px] min-w-0 border-r border-b border-line/70 p-1 sm:p-1.5 [&:nth-child(7n)]:border-r-0", !inMonth && "bg-paper/60")}
                      >
                        <div className={cn("mb-1 inline-grid size-6 place-items-center rounded-full text-[11.5px]", d === today ? "bg-cinnabar font-semibold text-white" : inMonth ? "text-ink" : "text-mute/50")}>
                          {Number(d.slice(8))}
                        </div>
                        <div className="space-y-1">
                          {dl.slice(0, 3).map((r) => (
                            <Chip key={r.id} r={r} label={teamView ? shortName(r.name) : r.typeLabel} onClick={() => setDetailId(r.id)} />
                          ))}
                          {dl.length > 3 && (
                            <button onClick={() => setOpen({ kind: "day", date: d })} className="px-1 text-[10.5px] font-medium text-mute hover:text-ink">
                              +{dl.length - 3} more
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-mute">
                {(["annual", "sick", "other"] as const).map((t) => (
                  <span key={t} className="flex items-center gap-1.5">
                    <span className="size-2.5 rounded-[3px]" style={{ background: colorOf(t) }} />
                    {t === "annual" ? "Annual" : t === "sick" ? "Sick" : "Other"}
                  </span>
                ))}
                <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] border border-dashed border-mute" /> Dashed = awaiting approval</span>
                <span className="hidden sm:inline">· Double-click a day to request it</span>
              </div>
            </Reveal>
          )}
        </>
      )}

      {view === "list" && (
        <>
          {list.isLoading && <Loading />}
          {list.error && <ErrorNote error={list.error} />}
          {list.data &&
            (items.length === 0 ? (
              <Card>
                <Empty
                  icon={<Palmtree className="size-5" />}
                  title={teamView ? "No leave requests yet" : "No requests yet"}
                  body={teamView ? "Pending and approved team leave appears here." : "Planning a break? Send a request and your manager will approve it."}
                  action={<Button icon={<Plus className="size-4" />} onClick={() => newRequest()}>Request holiday</Button>}
                />
              </Card>
            ) : (
              <div className="space-y-6">
                <Section title="Awaiting approval" rows={pending} approver={teamView} onOpen={setDetailId} />
                <Section title="Upcoming" rows={upcoming} approver={teamView} onOpen={setDetailId} />
                <Section title="Past & closed" rows={closed} approver={teamView} onOpen={setDetailId} />
              </div>
            ))}
        </>
      )}

      {open?.kind === "day" && (
        <Modal open onClose={() => setOpen(null)} eyebrow="On leave" title={dayLabel(open.date, { weekday: "long", day: "numeric", month: "long" })}>
          <div className="space-y-2">
            {(byDay.get(open.date) ?? []).map((r) => (
              <button
                key={r.id}
                onClick={() => {
                  setOpen(null);
                  setDetailId(r.id);
                }}
                className="flex w-full items-center gap-3 rounded-[10px] border border-line p-2.5 text-left transition hover:border-gold/60"
              >
                <Avatar name={r.name} color={r.avatarColor} size={30} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium">{r.name}</div>
                  <div className="text-[11.5px] text-mute">{rangeLabel(r.startDate, r.endDate)}</div>
                </div>
                <Pill tone={toneOf(r.type)}>{r.typeLabel}</Pill>
                {r.status === "pending" && <Pill tone="amber">Pending</Pill>}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {open?.kind === "form" && <LeaveForm item={open.item} date={open.date} onClose={() => setOpen(null)} />}
      {shownId && detail && !open && (
        <LeaveDetail
          key={detail.id}
          item={detail}
          onClose={closeDetail}
          onEdit={() => {
            closeDetail();
            setOpen({ kind: "form", item: detail, date: detail.startDate });
          }}
        />
      )}
      {shownId && fetched.error && !known && (
        <Modal open onClose={closeDetail} title="Request not found">
          <p className="text-[13px] text-mute">This leave request no longer exists or you don't have access to it.</p>
        </Modal>
      )}
    </div>
  );
}

function Chip({ r, label, onClick }: { r: LeaveItem; label: string; onClick: () => void }) {
  const c = colorOf(r.type);
  const approved = r.status === "approved";
  return (
    <button
      onClick={onClick}
      onDoubleClick={(e) => e.stopPropagation()}
      title={`${r.name} · ${r.typeLabel} · ${STATUS_LABEL[r.status]}`}
      className={cn("block w-full truncate rounded-[6px] px-1.5 py-[3px] text-left text-[11px] font-medium", approved ? "border border-transparent text-white" : "border border-dashed")}
      style={approved ? { background: c } : { background: `color-mix(in srgb, ${c} 12%, white)`, borderColor: c, color: c }}
    >
      {label}
    </button>
  );
}

function Section({ title, rows, approver, onOpen }: { title: string; rows: LeaveItem[]; approver: boolean; onOpen: (id: number) => void }) {
  const decide = useDecideLeave();
  if (!rows.length) return null;
  return (
    <section>
      <h2 className="mb-2 flex items-center gap-2 text-[12px] font-medium tracking-wide text-mute uppercase">
        {title} <span className="rounded-full bg-paper-2 px-2 py-0.5 text-[11px] text-ink">{rows.length}</span>
      </h2>
      <div className="space-y-2.5">
        {rows.map((r, i) => (
          <Reveal key={r.id} i={i}>
            <Card className={cn("flex items-stretch gap-3 p-3 transition hover:border-gold/60 sm:gap-4 sm:p-4", (r.status === "declined" || r.status === "cancelled") && "opacity-70")}>
              <button onClick={() => onOpen(r.id)} className="flex min-w-0 flex-1 gap-3 text-left sm:gap-4">
                <div className="w-14 shrink-0 rounded-[10px] py-2 text-center text-white" style={{ background: colorOf(r.type) }}>
                  <div className="text-[10.5px] uppercase opacity-80">{dayLabel(r.startDate, { month: "short" })}</div>
                  <div className="font-display text-[24px] leading-none font-semibold">{Number(r.startDate.slice(8))}</div>
                  <div className="mt-0.5 text-[10px] opacity-80">{r.days}d</div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex flex-wrap items-center gap-1.5">
                    <Pill tone={toneOf(r.type)}>{r.typeLabel}</Pill>
                    <Pill tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Pill>
                    {approver && r.shifts != null && r.shifts > 0 && r.status !== "declined" && r.status !== "cancelled" && (
                      <Pill tone="amber"><AlertTriangle className="size-3" /> {r.shifts} shift{r.shifts === 1 ? "" : "s"}</Pill>
                    )}
                  </div>
                  {approver && !r.mine ? (
                    <div className="flex items-center gap-2 text-[14px] font-semibold">
                      <Avatar name={r.name} color={r.avatarColor} size={22} /> <span className="truncate">{r.name}</span>
                    </div>
                  ) : (
                    <div className="text-[14px] font-semibold">{r.mine && approver ? "You" : rangeLabel(r.startDate, r.endDate)}</div>
                  )}
                  <div className="mt-0.5 text-[12px] text-mute">
                    {rangeLabel(r.startDate, r.endDate, true)} · {r.days} day{r.days === 1 ? "" : "s"}
                  </div>
                  <div className="mt-1 line-clamp-1 text-[12px] text-ink/80">{r.reason}</div>
                </div>
              </button>
              {r.canDecide && (
                <div className="flex shrink-0 items-center">
                  <Button
                    size="sm"
                    variant="jade"
                    icon={<Check className="size-4" />}
                    loading={decide.isPending && decide.variables?.id === r.id}
                    onClick={() => decide.mutate({ id: r.id, decision: "approved" }, { onSuccess: () => toast(`Approved ${r.name.split(" ")[0]}'s leave`) })}
                  >
                    <span className="hidden sm:inline">Approve</span>
                  </Button>
                </div>
              )}
            </Card>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
