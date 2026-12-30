import { Tabs } from "@/components/ui/kit";
import type { ProfileTeam, TeamView } from "../../shared/teams";

export function TeamTabs({ value, onChange, restrictedTo }: { value: TeamView; onChange: (view: TeamView) => void; restrictedTo?: ProfileTeam }) {
  if (restrictedTo && restrictedTo !== "Both") return <span className="rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-semibold">{restrictedTo}</span>;
  return <fieldset aria-label="Team view"><Tabs<TeamView> value={value} onChange={onChange} items={[{ value: "all", label: "All teams" }, { value: "FOH", label: "FOH" }, { value: "BOH", label: "BOH" }]} /></fieldset>;
}
