export const EVENT_TYPES = ["function", "event", "private"] as const;
export const BOOKING_STATUSES = ["definite", "tentative"] as const;
export type BookingStatus = typeof BOOKING_STATUSES[number];
export const BOOKING_LABEL = { definite: "Definite", tentative: "Tentative" } as const;
export const RUNSHEET_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"] as const;
export const EVENT_FILE_LIMIT = 10 * 1024 * 1024;
export const EVENT_IMPORT_LIMIT = 150;
export function validEventDate(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !s.startsWith("20")) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === s;
}
export const EVENT_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export const EVENT_PERIODS = ["daily", "weekly", "monthly"] as const;
export type EventPeriod = typeof EVENT_PERIODS[number];
export function eventPeriod(period: EventPeriod, anchor: string) {
  if (!validEventDate(anchor)) return null;
  const date = new Date(`${anchor}T00:00:00Z`);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  if (period === "daily") return { from: anchor, to: anchor };
  if (period === "weekly") {
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    const from = iso(date);
    date.setUTCDate(date.getUTCDate() + 6);
    return { from, to: iso(date) };
  }
  const from = `${anchor.slice(0, 7)}-01`;
  return { from, to: iso(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0))) };
}
