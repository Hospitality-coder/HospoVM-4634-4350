import { useState } from "react";
import { Link } from "wouter";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarClock, ChartNoAxesColumnDecreasing, ClipboardCheck, GraduationCap, Route as RouteIcon, ShieldAlert, Users, Megaphone, MessageSquareWarning, ArrowUpRight, Plane } from "lucide-react";
import { COMPLAINT_LABEL, COMPLAINT_TONE } from "../../shared/complaints";
import { useMyJourney } from "@/queries/onboarding";
import { useDashboard } from "@/queries/dashboard";
import { useProductSales } from "@/queries/product-sales";
import { useCan, useMe } from "@/lib/me";
import { useVenue } from "@/lib/venue";
import { addDays, aud, dayLabel, todayISO, daysUntil, greeting, num, pct, shortDate, timeAgo } from "@/lib/format";
import { NotificationsNudge } from "@/components/notifications";
import { Avatar, Card, CardHeader, Empty, ErrorNote, Input, Loading, PageHeader, Pill, Progress, Reveal, Stat } from "@/components/ui/kit";

const VENUE_COLORS: Record<string, string> = { "south-yarra": "#D7261E", cbd: "#B8924A", davids: "#160F3F" };
const colorFor = (v: { slug: string }) => VENUE_COLORS[v.slug] ?? "#2F6B57";

function delta(cur: number, prev: number) {
  if (!prev) return { text: "—", tone: "flat" as const };
  const d = ((cur - prev) / prev) * 100;
  return { text: `${d >= 0 ? "▲" : "▼"} ${Math.abs(d).toFixed(1)}% vs last week`, tone: d >= 0 ? ("up" as const) : ("down" as const) };
}

export default function Dashboard() {
  const me = useMe();
  const { venueId, venue } = useVenue();
  const q = useDashboard(venueId);
  const first = me.name.split(" ")[0];

  return (
    <div>
      <PageHeader
        eyebrow={venue ? venue.name : "Oriental Teahouse Group"}
        title={`${greeting()}, ${first}`}
        subtitle={q.data ? dayLabel(q.data.today, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : " "}
      />
      <NotificationsNudge />
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {(me.role === "staff" || me.onboarding) && <MyJourneyCard />}
      {q.data && <Body d={q.data} />}
    </div>
  );
}

function MyJourneyCard() {
  const q = useMyJourney();
  const current = q.data;
  const status = current?.status === "approved" ? "Approved" : current?.status === "awaiting_approval" ? "Awaiting approval" : "In progress";
  return (
    <Link href="/onboarding" className="mb-5 flex items-center gap-4 rounded-[14px] border border-line bg-card px-5 py-4 transition hover:border-gold">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-gold-soft text-[#7d5f26]"><RouteIcon className="size-5" /></span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-[20px] font-semibold leading-tight">My Journey</span>
        <span className="block text-[12.5px] text-mute">{q.isLoading ? "Loading your current stage…" : q.error ? "Open My Journey to try again" : current ? `Stage ${current.stageOrder} · ${current.journey?.name} · ${status}` : "No journey assigned yet"}</span>
      </span>
      <ArrowUpRight className="size-5 text-mute" />
    </Link>
  );
}

type D = NonNullable<ReturnType<typeof useDashboard>["data"]>;

function Body({ d }: { d: D }) {
  const me = useMe();
  const canViewSales = useCan()("sales");
  const vName = (id: number) => d.venues.find((v) => v.id === id)?.shortName ?? "";
  const s = d.sales;
  const wk = s ? delta(s.week, s.lastWeek) : null;

  return (
    <div className="space-y-5">
      {d.awaiting > 0 && (
        <Reveal i={0}>
          <Link href="/onboarding/review" className="flex items-center gap-4 rounded-[14px] border border-gold/40 bg-gold-soft/70 px-5 py-4 transition hover:border-gold">
            <span className="grid size-10 place-items-center rounded-full bg-gold text-white">
              <RouteIcon className="size-5" />
            </span>
            <div className="flex-1">
              <div className="font-display text-[20px] font-semibold leading-tight">
                {d.awaiting} journey{d.awaiting > 1 ? "s" : ""} awaiting approval
              </div>
              <div className="text-[12.5px] text-[#7d5f26]">Required steps are complete. Review them in Journey Tracker.</div>
            </div>
            <ArrowUpRight className="size-5 text-[#7d5f26]" />
          </Link>
        </Reveal>
      )}

      {d.leavePending > 0 && (
        <Reveal i={0}>
          <Link href="/leave" className="flex items-center gap-4 rounded-[14px] border border-jade/30 bg-jade-soft/70 px-5 py-4 transition hover:border-jade">
            <span className="grid size-10 place-items-center rounded-full bg-jade text-white">
              <Plane className="size-5" />
            </span>
            <div className="flex-1">
              <div className="font-display text-[20px] font-semibold leading-tight">
                {d.leavePending} leave request{d.leavePending > 1 ? "s" : ""} awaiting approval
              </div>
              <div className="text-[12.5px] text-jade">Approve or decline holiday requests and plan cover on the roster.</div>
            </div>
            <ArrowUpRight className="size-5 text-jade" />
          </Link>
        </Reveal>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {s ? (
          <>
            <Reveal i={1}><Stat label="Revenue · 7 days" value={aud(s.week)} sub={wk?.text} tone={wk?.tone} /></Reveal>
            <Reveal i={2}><Stat label="Yesterday" value={aud(s.yesterday)} sub={`${d.venues.length} venue${d.venues.length > 1 ? "s" : ""}`} /></Reveal>
          </>
        ) : (
          <>
            <Reveal i={1}><Stat label="My next shift" value={d.myShifts[0] ? (d.myShifts[0].date === todayISO() ? "Today" : d.myShifts[0].date === addDays(todayISO(), 1) ? "Tomorrow" : dayLabel(d.myShifts[0].date, { weekday: "short" })) : "—"} sub={d.myShifts[0] ? `${d.myShifts[0].start}–${d.myShifts[0].end} · ${d.myShifts[0].station}` : "Nothing rostered"} /></Reveal>
            <Reveal i={2}><Stat label="My training" value={d.training.modules ? `${Math.round((d.training.done / d.training.modules) * 100)}%` : "—"} sub={`${d.training.done}/${d.training.modules} modules`} /></Reveal>
          </>
        )}
        {d.labour ? (
          <Reveal i={3}>
            <Stat
              label="Labour · 7 days"
              value={pct(d.labour.pct)}
              sub={`${aud(d.labour.cost)} wages`}
              tone={d.labour.pct > (d.venues[0]?.labourTarget ?? 30) ? "down" : "up"}
            />
          </Reveal>
        ) : (
          <Reveal i={3}><Stat label="On shift today" value={d.onShift.length} sub="across your venues" icon={<Users className="size-4" />} /></Reveal>
        )}
        <Reveal i={4}>
          <Stat label="Checklists today" value={`${d.checklists.done}/${d.checklists.due}`} sub={d.checklists.done >= d.checklists.due ? "All submitted" : "Still to complete"} tone={d.checklists.done >= d.checklists.due ? "up" : "flat"} icon={<ClipboardCheck className="size-4" />} />
        </Reveal>
      </div>

      {s && (
        <div className="grid gap-5 xl:grid-cols-[1.7fr_1fr]">
          <Reveal i={5}>
            <Card>
              <CardHeader eyebrow="Last 14 days" title="Revenue by venue" />
              <div className="h-[280px] px-2 pb-4">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={s.trend} margin={{ left: 8, right: 16, top: 8 }}>
                    <defs>
                      {d.venues.map((v) => (
                        <linearGradient key={v.id} id={`g${v.id}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={colorFor(v)} stopOpacity={0.25} />
                          <stop offset="100%" stopColor={colorFor(v)} stopOpacity={0} />
                        </linearGradient>
                      ))}
                    </defs>
                    <CartesianGrid stroke="#E0D5C2" strokeDasharray="3 4" vertical={false} />
                    <XAxis dataKey="date" tickFormatter={(v: string) => dayLabel(v, { day: "numeric", month: "short" })} tick={{ fontSize: 11, fill: "#7A6E62" }} axisLine={false} tickLine={false} />
                    <YAxis tickFormatter={(v: number) => `$${Math.round(v / 1000)}k`} tick={{ fontSize: 11, fill: "#7A6E62" }} axisLine={false} tickLine={false} width={44} />
                    <Tooltip
                      formatter={(v) => aud(Number(v))}
                      labelFormatter={(l) => dayLabel(String(l), { weekday: "long", day: "numeric", month: "short" })}
                      contentStyle={{ borderRadius: 10, border: "1px solid #E0D5C2", background: "#FFFCF6", fontSize: 12 }}
                    />
                    {d.venues.map((v) => (
                      <Area key={v.id} type="monotone" dataKey={v.shortName} stroke={colorFor(v)} strokeWidth={2} fill={`url(#g${v.id})`} />
                    ))}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </Reveal>
          <Reveal i={6}>
            <Card className="h-full">
              <CardHeader eyebrow="This week" title="Venue scorecard" />
              <div className="divide-y divide-line px-5 pb-3">
                {s.byVenue.map((b) => {
                  const lab = d.labour?.byVenue.find((l) => l.venueId === b.venueId);
                  const dl = delta(b.week, b.lastWeek);
                  return (
                    <div key={b.venueId} className="py-3.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="size-2.5 rounded-full" style={{ background: colorFor(d.venues.find((x) => x.id === b.venueId) ?? { slug: "" }) }} />
                          <span className="text-[13.5px] font-medium">{vName(b.venueId)}</span>
                        </div>
                        <span className="font-display tnum text-[22px] font-semibold">{aud(b.week)}</span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11.5px] text-mute">
                        <span className={dl.tone === "up" ? "text-jade" : dl.tone === "down" ? "text-cinnabar" : ""}>{dl.text}</span>
                        <span>
                          {b.covers} covers · {aud(b.avgSpend, 2)} avg
                        </span>
                      </div>
                      {lab && (
                        <div className="mt-2 flex items-center gap-2">
                          <Progress value={(lab.pct / 50) * 100} color={lab.pct > lab.target ? "var(--cinnabar)" : "var(--jade)"} />
                          <span className="tnum w-24 shrink-0 text-right text-[11.5px] text-mute">
                            Labour {pct(lab.pct)} / {lab.target}%
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          </Reveal>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
        <Reveal i={7}>
          <Card className="h-full">
            <CardHeader eyebrow="Today" title="On shift" action={<Pill tone="jade">{d.onShift.length}</Pill>} />
            <div className="scroll-thin max-h-[300px] overflow-y-auto px-5 pb-4">
              {d.onShift.length === 0 ? (
                <Empty title="No published shifts" />
              ) : (
                d.onShift.map((x) => (
                  <div key={x.id} className="flex items-center gap-3 border-b border-line/70 py-2.5 last:border-0">
                    <Avatar name={x.name} color={x.avatarColor} size={30} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium">{x.name}</div>
                      <div className="text-[11.5px] text-mute">
                        {x.station} · {vName(x.venueId)}
                      </div>
                    </div>
                    <span className="tnum text-[12px] text-mute">
                      {x.start}–{x.end}
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </Reveal>

        {d.events && (
          <Reveal i={8}>
            <Card className="h-full">
              <CardHeader eyebrow="Next 14 days" title="Functions & events" action={<Link href="/events" className="text-[12px] text-mute hover:text-ink">View all</Link>} />
              <div className="px-5 pb-4">
                {d.events.length === 0 ? (
                  <Empty title="Nothing booked" icon={<CalendarClock className="size-5" />} />
                ) : (
                  d.events.map((e) => (
                    <div key={e.id} className="flex gap-3 border-b border-line/70 py-2.5 last:border-0">
                      <div className="w-11 shrink-0 rounded-md bg-paper-2 py-1 text-center">
                        <div className="text-[10px] uppercase text-mute">{dayLabel(e.date, { month: "short" })}</div>
                        <div className="font-display text-[19px] leading-none font-semibold">{dayLabel(e.date, { day: "numeric" })}</div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium">{e.title}</div>
                        <div className="text-[11.5px] text-mute">
                          {e.start} · {e.guests} guests · {vName(e.venueId)}
                        </div>
                      </div>
                      {e.value != null && <span className="tnum text-[12px] font-medium">{aud(e.value)}</span>}
                    </div>
                  ))
                )}
              </div>
            </Card>
          </Reveal>
        )}

        {canViewSales && (
          <Reveal i={9}><DailyTopProducts today={d.today} /></Reveal>
        )}

        {d.expiring && (
          <Reveal i={10}>
            <Card className="h-full">
              <CardHeader eyebrow="Within 45 days" title="Certificates expiring" />
              <div className="px-5 pb-4">
                {d.expiring.length === 0 ? (
                  <Empty title="All current" icon={<ShieldAlert className="size-5" />} />
                ) : (
                  d.expiring.slice(0, 8).map((c) => {
                    const n = c.expiresAt ? daysUntil(c.expiresAt) : 0;
                    return (
                      <div key={c.id} className="flex items-center justify-between border-b border-line/70 py-2.5 last:border-0">
                        <div>
                          <div className="text-[13px] font-medium">{c.name}</div>
                          <div className="text-[11.5px] text-mute">{c.type}</div>
                        </div>
                        <Pill tone={n < 0 ? "red" : n < 14 ? "amber" : "gold"}>{n < 0 ? `Expired ${shortDate(c.expiresAt)}` : `${n} days`}</Pill>
                      </div>
                    );
                  })
                )}
              </div>
            </Card>
          </Reveal>
        )}

        {d.currentComplaints && (
          <Reveal i={11}>
            <Card className="h-full">
              <CardHeader eyebrow={`${d.currentComplaints.count} open`} title="Current Complaints" action={<Link href="/complaints?f=open" className="text-[12px] text-mute hover:text-ink">View open</Link>} />
              <div className="px-5 pb-4">
                {d.currentComplaints.rows.length === 0 ? <Empty title="No open complaints" icon={<MessageSquareWarning className="size-5" />} /> :
                  d.currentComplaints.rows.map((c) => <Link key={c.id} href={`/complaints/${c.id}?f=open`} className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 py-2.5 last:border-0 hover:text-cinnabar">
                    <span>
                      <span className="block text-[13px] font-medium">Complaint #{c.id} · {d.venues.find((v) => v.id === c.venueId)?.shortName}</span>
                      <span className="block text-[11.5px] text-mute">{shortDate(c.happenedOn)}</span>
                    </span>
                    <Pill tone={COMPLAINT_TONE[c.status]}>{COMPLAINT_LABEL[c.status]}</Pill>
                  </Link>)}
              </div>
            </Card>
          </Reveal>
        )}

        <Reveal i={12}>
          <Card className="h-full">
            <CardHeader eyebrow="Me" title="My upcoming shifts" action={<Link href="/roster" className="text-[12px] text-mute hover:text-ink">Roster</Link>} />
            <div className="px-5 pb-4">
              {d.myShifts.length === 0 ? (
                <Empty title="No shifts rostered" />
              ) : (
                d.myShifts.map((x) => (
                  <div key={x.id} className="flex items-center justify-between border-b border-line/70 py-2.5 last:border-0">
                    <span className="text-[13px] font-medium">{dayLabel(x.date)}</span>
                    <span className="tnum text-[12px] text-mute">
                      {x.start}–{x.end} · {x.station}
                    </span>
                  </div>
                ))
              )}
              {d.training.assigned > 0 && (
                <Link href="/training" className="mt-3 flex items-center gap-3 rounded-[10px] bg-paper-2/70 px-3 py-2.5">
                  <GraduationCap className="size-4 text-gold" />
                  <span className="flex-1 text-[12.5px]">
                    Training {d.training.done}/{d.training.modules} modules
                  </span>
                  <Progress className="w-20" value={d.training.modules ? (d.training.done / d.training.modules) * 100 : 0} />
                </Link>
              )}
            </div>
          </Card>
        </Reveal>

        {me.perms.announcements !== "none" && (
          <Reveal i={12}>
            <Card className="h-full">
              <CardHeader eyebrow="Latest" title="Announcements" action={<Link href="/announcements" className="text-[12px] text-mute hover:text-ink">All</Link>} />
              <div className="px-5 pb-4">
                {d.news.length === 0 ? (
                  <Empty title="No news" icon={<Megaphone className="size-5" />} />
                ) : (
                  d.news.map((n) => (
                    <div key={n.id} className="border-b border-line/70 py-2.5 last:border-0">
                      <div className="flex items-center gap-2">
                        {n.pinned && <Pill tone="red">Pinned</Pill>}
                        <span className="truncate text-[13px] font-medium">{n.title}</span>
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-[12px] text-mute">{n.body}</div>
                      <div className="mt-1 text-[11px] text-mute/80">{timeAgo(n.createdAt)}</div>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </Reveal>
        )}
      </div>
    </div>
  );
}

function DailyTopProducts({ today }: { today: string }) {
  const { venues, venueId } = useVenue();
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const date = selectedDate ?? today;
  const q = useProductSales(venueId, date, "day");
  const reported = q.data?.coverage.length ?? 0;
  const rows = q.data?.rows.slice(0, 5) ?? [];
  return (
    <Card className="h-full" data-testid="daily-top-products">
      <CardHeader eyebrow="Daily sales · By quantity" title="Top Selling Products" />
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 pb-2">
        <Input aria-label="Top products sale date" className="h-8 w-auto" type="date" value={date} onChange={(event) => {
          const value = event.currentTarget.value;
          if (/^\d{4}-\d{2}-\d{2}$/.test(value)) setSelectedDate(value);
        }} />
        <Link href={`/inventory?date=${date}`} className="text-[12px] text-mute hover:text-ink">Full ranking</Link>
      </div>
      <div className="px-5 pb-4">
        {q.isLoading ? <Loading className="py-8" label="Loading daily product sales…" /> : q.isError ? <ErrorNote error={q.error} /> : !reported ? (
          <Empty title="No report for this day" body="Daily rankings appear once a product sales report is imported." icon={<ChartNoAxesColumnDecreasing className="size-5" />} />
        ) : (
          <>
            {venueId === null && venues.length > 1 && <p className="py-1.5 text-[11.5px] text-mute">{reported} of {venues.length} venues reported</p>}
            {rows.length === 0 ? <Empty title="No products in this report" /> : <ol className="divide-y divide-line/70">
              {rows.map((row, i) => (
                <li key={JSON.stringify([row.group, row.category, row.name])} className="flex items-center gap-3 py-2.5">
                  <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-paper-2 text-[11px] font-semibold text-mute">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-[13px] font-medium">{row.name}</div>
                    <div className="break-words text-[11.5px] text-mute">{row.category}</div>
                  </div>
                  <span className="shrink-0 text-right text-[12px] font-medium tabular-nums">{num(row.quantityMilli / 1000, 3)} sold</span>
                </li>
              ))}
            </ol>}
          </>
        )}
      </div>
    </Card>
  );
}
