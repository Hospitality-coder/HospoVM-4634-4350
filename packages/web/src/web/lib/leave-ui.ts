import type { useLeaveList } from "@/queries/leave";
import { dayLabel } from "@/lib/format";
import type { LeaveType } from "../../shared/leave";

export type LeaveItem = NonNullable<ReturnType<typeof useLeaveList>["data"]>["items"][number];

export const LEAVE_TONE = { annual: "jade", sick: "navy", other: "gold", lunch_off: "gold", dinner_off: "gold" } as const;
export const LEAVE_COLOR = { annual: "var(--jade)", sick: "var(--navy)", other: "var(--gold)", lunch_off: "var(--gold)", dinner_off: "var(--gold)" } as const;
export const STATUS_TONE = { pending: "amber", approved: "jade", declined: "red", cancelled: "mute" } as const;
export const STATUS_LABEL = { pending: "Awaiting approval", approved: "Approved", declined: "Declined", cancelled: "Cancelled" } as const;

export const toneOf = (t: string) => LEAVE_TONE[t as LeaveType] ?? "gold";
export const colorOf = (t: string) => LEAVE_COLOR[t as LeaveType] ?? "var(--gold)";

export function rangeLabel(a: string, b: string, long = false) {
  const o: Intl.DateTimeFormatOptions = long ? { weekday: "short", day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" };
  return a === b ? dayLabel(a, o) : `${dayLabel(a, o)} – ${dayLabel(b, o)}`;
}
