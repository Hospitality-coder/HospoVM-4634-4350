/** Shared between API and web: leave types and helpers. */
export const LEAVE_TYPE_VALUES = ["annual", "sick", "other", "lunch_off", "dinner_off"] as const;
export type LeaveType = (typeof LEAVE_TYPE_VALUES)[number];
export type LeaveStatus = "pending" | "approved" | "declined" | "cancelled";
export const DINNER_START = "15:00";

export const LEAVE_TYPES: { value: LeaveType; label: string }[] = [
  { value: "annual", label: "Annual Leave" },
  { value: "sick", label: "Sick Leave" },
  { value: "lunch_off", label: "Lunch off (0.5 day)" },
  { value: "dinner_off", label: "Dinner off (0.5 day)" },
  { value: "other", label: "Other (custom)" },
];

export function isHalfDayLeave(type: string): type is "lunch_off" | "dinner_off" {
  return type === "lunch_off" || type === "dinner_off";
}

export function leaveTypeLabel(type: string, label?: string | null) {
  if (type === "annual") return "Annual Leave";
  if (type === "sick") return "Sick Leave";
  if (type === "lunch_off") return "Lunch off";
  if (type === "dinner_off") return "Dinner off";
  return label?.trim() || "Other Leave";
}

/** Inclusive calendar days, or 0.5 for a validated single-service request. */
export function leaveDays(start: string, end: string, type?: string) {
  if (type && isHalfDayLeave(type)) return 0.5;
  const ms = new Date(end + "T00:00:00Z").getTime() - new Date(start + "T00:00:00Z").getTime();
  return Math.max(1, Math.round(ms / 86_400_000) + 1);
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Match a shift against a half-day window on its start day or the next day. */
export function shiftOverlapsService(start: string, end: string, type: string, nextDay = false) {
  if (!isHalfDayLeave(type)) return false;
  const from = minutes(start);
  const to = minutes(end);
  const shiftEnd = to < from ? to + 1440 : to;
  const offset = nextDay ? 1440 : 0;
  const split = minutes(DINNER_START);
  const serviceStart = offset + (type === "dinner_off" ? split : 0);
  const serviceEnd = offset + (type === "lunch_off" ? split : 1440);
  return from < shiftEnd && from < serviceEnd && shiftEnd > serviceStart;
}
