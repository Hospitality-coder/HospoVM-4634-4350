import { ORPCError } from "@orpc/server";
import { and, between, inArray } from "drizzle-orm";
import { z } from "zod";
import { BOOKING_STATUSES, EVENT_FILE_LIMIT, EVENT_IMPORT_LIMIT, EVENT_PERIODS, EVENT_TIME, EVENT_TYPES, eventPeriod, validEventDate } from "../../shared/event-import";
import { db } from "../database";
import { eventBookingStatus, events, venues } from "../database/schema";
import { needEventFeature } from "../lib/event-feature";
import { EventReadError, normalized, readEventFile } from "../lib/event-import";
import { need, scopeVenues, type Me } from "../lib/permissions";
import { member } from "../middleware/auth";

const date = z.string().refine(validEventDate);
const venue = z.number().int().positive();
const reviewed = z.object({
  row: z.number().int().min(0).max(EVENT_IMPORT_LIMIT - 1),
  venueId: venue, title: z.string().trim().min(1).max(160), date,
  start: z.string().regex(EVENT_TIME), end: z.string().regex(EVENT_TIME), guests: z.number().int().min(0).max(999999),
  type: z.enum(EVENT_TYPES), functionType: z.string().trim().max(160), area: z.string().trim().max(160), status: z.enum(BOOKING_STATUSES),
});
type Period = NonNullable<ReturnType<typeof eventPeriod>>;
const mayImport = (me: Me) => {
  need(me, "events", "edit");
  if (!me.venueIds.length) throw new ORPCError("FORBIDDEN");
};
const eventFields = { venueId: events.venueId, title: events.title, date: events.date, start: events.start };
type Identity = { venueId: number; title: string; date: string; start: string };
const matchTitle = (title: string) => normalized(title) || title.trim().toLowerCase();
const dayKey = (r: Identity) => `${r.venueId}/${r.date}/${matchTitle(r.title)}`;
const exactKey = (r: Identity) => `${dayKey(r)}/${r.start}`;

async function preview(bytes: Buffer, filename: string, fallback: number | null, range: Period, venueIds: number[]) {
  const data = await readEventFile(bytes, filename, range.from, range.to);
  const all = await db.select({ id: venues.id, name: venues.name, shortName: venues.shortName, slug: venues.slug }).from(venues);
  const findVenue = (raw: string) => {
    if (!raw.trim()) return fallback;
    const name = normalized(raw);
    const matched = all.filter((v) => [v.name, v.shortName, v.slug].some((s) => normalized(s) === name));
    return matched.length === 1 && venueIds.includes(matched[0].id) ? matched[0].id : null;
  };
  const existing = await db.select(eventFields).from(events).where(and(inArray(events.venueId, venueIds), between(events.date, range.from, range.to)));
  const exact = new Set(existing.map(exactKey));
  const sameDay = new Set(existing.map(dayKey));
  const seen = new Set<string>();
  const fileDays = new Set<string>();
  return { warnings: data.warnings, rows: data.rows.map((r, row) => {
    const venueId = findVenue(r.venue);
    const identity = { ...r, venueId: venueId ?? 0 };
    const key = exactKey(identity);
    const duplicate = exact.has(key) ? "Already on the calendar; exact matches are skipped." : seen.has(key) ? "This booking also appears earlier in this file." : sameDay.has(dayKey(identity)) ? "Same booking name and day on the calendar, but a different time. Check before including." : fileDays.has(dayKey(identity)) ? "Same booking name and day elsewhere in the file. Check the times before including." : "";
    if (!r.excluded && r.title && r.date) { seen.add(key); fileDays.add(dayKey(identity)); }
    return { ...r, row, venueId, duplicate, usedFallback: !!venueId && !r.venue };
  }) };
}

type Scan = { status: "reading" } | { status: "ready"; data: Awaited<ReturnType<typeof preview>> } | { status: "failed"; message: string };
const jobs = new Map<string, { owner: string; venues: number[]; fallback: number | null; expires: number; started: number; range: Period; state: Scan }>();
function owned(me: Me, id: string) {
  mayImport(me);
  const job = jobs.get(id);
  if (!job || job.expires <= Date.now() || job.owner !== me.id) throw new ORPCError("NOT_FOUND", { message: "This review expired. Upload the file again." });
  if (job.venues.some((v) => !me.venueIds.includes(v))) throw new ORPCError("FORBIDDEN", { message: "Your venue access changed. Start a new import." });
  return job;
}
export const eventImport = {
  previewImport: member.input(z.object({
    period: z.enum(EVENT_PERIODS), date, fallback: venue.nullable(), filename: z.string().min(1).max(255),
    base64: z.string().min(1).max(Math.ceil(EVENT_FILE_LIMIT / 3) * 4),
  })).handler(async ({ context, input }) => {
    const me = context.me;
    mayImport(me); scopeVenues(me, input.fallback); await needEventFeature();
    const bytes = Buffer.from(input.base64, "base64");
    if (!bytes.length || bytes.length > EVENT_FILE_LIMIT) throw new ORPCError("BAD_REQUEST", { message: "Choose a non-empty file up to 10 MB." });
    const now = Date.now();
    for (const [id, job] of jobs) if (job.expires <= now) jobs.delete(id);
    const active = [...jobs.values()];
    if (active.filter((j) => j.state.status === "reading").length >= 4 || active.some((j) => j.owner === me.id && j.state.status === "reading") || active.filter((j) => j.owner === me.id && j.started > now - 60_000).length >= 5 || jobs.size >= 150) throw new ORPCError("TOO_MANY_REQUESTS", { message: "A scan is already running or the importer is busy. Try again shortly." });
    const jobId = crypto.randomUUID();
    const range = eventPeriod(input.period, input.date)!;
    const job = { owner: me.id, venues: [...me.venueIds], fallback: input.fallback, range, started: now, expires: now + 30 * 60_000, state: { status: "reading" } as Scan };
    jobs.set(jobId, job);
    void preview(bytes, input.filename, input.fallback, range, job.venues).then((data) => { job.state = { status: "ready", data }; }).catch((e) => {
      if (!(e instanceof EventReadError)) console.error("[event-import] scan failed", e instanceof Error ? e.name : "unknown", typeof e?.statusCode === "number" ? e.statusCode : "");
      job.state = { status: "failed", message: e instanceof EventReadError ? e.message : "Couldn’t read the file. Try a clearer screenshot, unlocked PDF, or an Excel .xlsx with booking name and date columns." };
    });
    return { jobId, ...range };
  }),
  importStatus: member.input(z.object({ jobId: z.uuid() })).handler(({ context, input }) => owned(context.me, input.jobId).state),
  saveImport: member.input(z.object({ jobId: z.uuid(), rows: z.array(reviewed).min(1).max(EVENT_IMPORT_LIMIT) })).handler(async ({ context, input }) => {
    const job = owned(context.me, input.jobId);
    if (job.state.status !== "ready") throw new ORPCError("BAD_REQUEST", { message: "Review a completed scan first." });
    const source = job.state.data.rows;
    const { from, to } = job.range;
    if (new Set(input.rows.map((r) => r.row)).size !== input.rows.length || input.rows.some((r) => !source[r.row] || source[r.row].excluded || !job.venues.includes(r.venueId) || r.date < from || r.date > to)) throw new ORPCError("BAD_REQUEST", { message: "Select available bookings within the reviewed period and your venues." });
    try {
      return await db.transaction(async (tx) => {
        const current = await tx.select(eventFields).from(events).where(and(inArray(events.venueId, [...new Set(input.rows.map((r) => r.venueId))]), between(events.date, from, to)));
        const seen = new Set(current.map(exactKey));
        const skipped: { title: string; date: string; start: string }[] = [];
        const pending: typeof input.rows = [];
        for (const r of input.rows) {
          const key = exactKey(r);
          if (seen.has(key)) skipped.push({ title: r.title, date: r.date, start: r.start });
          else { pending.push(r); seen.add(key); }
        }
        for (let i = 0; i < pending.length; i += 50) {
          const chunk = pending.slice(i, i + 50);
          const added = await tx.insert(events).values(chunk.map(({ title, date, venueId, start, end, guests, type, area }) => ({ title, date, venueId, start, end, guests, type, area: area || null }))).returning({ id: events.id, ...eventFields });
          const meta = new Map(chunk.map((r) => [exactKey(r), r]));
          await tx.insert(eventBookingStatus).values(added.map((r) => {
            const info = meta.get(exactKey(r))!;
            return { eventId: r.id, status: info.status, functionType: info.functionType || null };
          }));
        }
        return { saved: pending.length, skipped, first: pending.map((r) => r.date).sort()[0] ?? null, venues: [...new Set(pending.map((r) => r.venueId))] };
      });
    } catch (e) {
      if (/SQLITE_BUSY/i.test(String(e) + String((e as { cause?: unknown })?.cause))) throw new ORPCError("CONFLICT", { message: "The calendar changed while saving. Retry to recheck duplicates." });
      throw e;
    }
  }),
};
