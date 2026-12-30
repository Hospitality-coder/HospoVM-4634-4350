export const ROSTER_TEAMS = ["FOH", "BOH"] as const;
export const PROFILE_TEAMS = [...ROSTER_TEAMS, "Both"] as const;
export type RosterTeam = typeof ROSTER_TEAMS[number];
export type ProfileTeam = typeof PROFILE_TEAMS[number];
export type TeamView = "all" | RosterTeam;

export function profileTeam(team?: ProfileTeam | null, department?: string | null): ProfileTeam {
  if (team) return team;
  if (department === "Kitchen" || department === "BOH") return "BOH";
  if (department === "Management" || !department) return "Both";
  return "FOH";
}

export function courseTeam(audience: string): ProfileTeam {
  if (["FOH", "Bar", "Tea"].includes(audience)) return "FOH";
  if (audience === "Kitchen" || audience === "BOH") return "BOH";
  return "Both";
}

export const matchesTeam = (team: ProfileTeam, view: TeamView) => view === "all" || team === "Both" || team === view;
