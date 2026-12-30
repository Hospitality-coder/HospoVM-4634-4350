import { TeamTabs } from "@/components/team-tabs";
import { matchesTeam, type TeamView } from "../../shared/teams";
import { useMe } from "@/lib/me";
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Search, ShieldAlert, GraduationCap, Route as RouteIcon } from "lucide-react";
import { useStaffList } from "@/queries/staff";
import { useVenue } from "@/lib/venue";
import { aud } from "@/lib/format";
import { Avatar, Card, Empty, ErrorNote, Input, Loading, PageHeader, Pill, Progress, Reveal, Tabs } from "@/components/ui/kit";
import { VenueTabs } from "@/components/venue-tabs";

export default function Staff() {
  const me = useMe();
  const { venueId, venues } = useVenue();
  const [team, setTeam] = useState<TeamView>("all");
  const restricted = me.role === "staff" && me.team !== "Both" ? me.team : undefined;
  const q = useStaffList(venueId);
  const [search, setSearch] = useState("");
  const [dept, setDept] = useState<"all" | "FOH" | "Kitchen" | "Management">("all");
  const list = useMemo(
    () =>
      (q.data ?? [])
        .filter((s) => me.teamViews ? matchesTeam(s.team, restricted ?? team) : dept === "all" || s.department === dept)
        .filter((s) => !search || `${s.name} ${s.position}`.toLowerCase().includes(search.toLowerCase()))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [q.data, dept, me.teamViews, restricted, team, search],
  );

  return (
    <div>
      <PageHeader
        eyebrow="People"
        title="Staff & Progress"
        subtitle="Every team member's path from first shift to trainer."
        actions={<VenueTabs allowAll />}
      />
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {me.teamViews ? <TeamTabs value={restricted ?? team} onChange={setTeam} restrictedTo={restricted} /> : <Tabs value={dept} onChange={setDept} items={[{ value: "all", label: "All" }, { value: "FOH", label: "Front of house" }, { value: "Kitchen", label: "Kitchen" }, { value: "Management", label: "Management" }]} />}
        <div className="relative w-full sm:w-72">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-mute" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search team" className="pl-9" />
        </div>
      </div>
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {q.data && list.length === 0 && <Empty title="No one matches" />}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((s, i) => {
          const pctDone = s.progress.total ? (s.progress.done / s.progress.total) * 100 : 0;
          return (
            <Reveal key={s.id} i={i}>
              <Link href={`/staff/${s.id}`} className="block">
                <Card className="h-full p-5 transition hover:border-gold/60 hover:shadow-[0_6px_24px_-12px_rgba(21,17,14,.25)]">
                  <div className="flex items-start gap-3">
                    <Avatar name={s.name} color={s.avatarColor} size={44} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14.5px] font-semibold">{s.name}</div>
                      <div className="text-[12px] text-mute">
                        {s.position} · {s.employmentType}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {s.venueIds.map((v) => (
                          <Pill key={v} tone={venues.find((x) => x.id === v)?.brand === "davids" ? "navy" : "red"}>
                            {venues.find((x) => x.id === v)?.shortName ?? "—"}
                          </Pill>
                        ))}
                        {me.teamViews && <Pill tone="mute">{s.team}</Pill>}
                        {s.role === "manager" && <Pill tone="gold">Manager</Pill>}
                      </div>
                    </div>
                    {s.hourlyRate != null && <span className="tnum text-[12px] text-mute">{aud(s.hourlyRate, 2)}/h</span>}
                  </div>
                  <div className="mt-4">
                    <div className="mb-1.5 flex items-center justify-between text-[11.5px]">
                      <span className="text-mute">Progress path</span>
                      <span className="tnum font-medium">
                        {s.progress.done}/{s.progress.total}
                      </span>
                    </div>
                    <Progress value={pctDone} color="var(--gold)" />
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2 text-[11.5px]">
                    <span className="flex items-center gap-1 text-mute">
                      <GraduationCap className="size-3.5" /> {s.training.completed}/{s.training.assigned} courses
                    </span>
                    {s.certs.expiring > 0 && (
                      <Pill tone="amber">
                        <ShieldAlert className="size-3" /> {s.certs.expiring} cert expiring
                      </Pill>
                    )}
                    {s.onboarding && s.onboarding !== "approved" && (
                      <Pill tone={s.onboarding === "awaiting_approval" ? "gold" : "navy"}>
                        <RouteIcon className="size-3" /> {s.onboarding === "awaiting_approval" ? "Awaiting approval" : "Journey in progress"}
                      </Pill>
                    )}
                  </div>
                </Card>
              </Link>
            </Reveal>
          );
        })}
      </div>
    </div>
  );
}
