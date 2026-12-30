import type { Context } from "hono";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { ORPCError } from "@orpc/server";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { ROSTER_TEAMS, type RosterTeam } from "../../shared/teams";
import { validTakingsDate } from "../../shared/takings";
import { db } from "../database";
import { rosterPdfs as pdfTable } from "../database/schema";
import { weekStart } from "../lib/dates";
import { can, need, scopeVenues, type Me } from "../lib/permissions";
import { rosterPdfStorage } from "../lib/s3";
import { teamViewsEnabled } from "../lib/team-views";
import { member, requireMember } from "../middleware/auth";

const scope = z.object({ venueId: z.number().int().positive(), weekStart: z.string().refine(validTakingsDate) });
const teamZ = z.enum(ROSTER_TEAMS);
const MAX_PDF = 10 * 1024 * 1024;
const mayPost = (me: Me) => me.role !== "staff" && can(me, "roster", "edit");
const allowed = (me: Me): readonly RosterTeam[] => me.role !== "staff" || me.team === "Both" ? ROSTER_TEAMS : [me.team];

function authorize(me: Me, venueId: number) {
  if (!teamViewsEnabled()) throw new ORPCError("NOT_FOUND");
  need(me, "roster", "view");
  scopeVenues(me, venueId);
}

export const rosterPdfs = {
  postedPdfs: member.input(scope).handler(async ({ context: { me }, input }) => {
    authorize(me, input.venueId);
    const teams = allowed(me);
    const rows = await db.select({ team: pdfTable.team, filename: pdfTable.filename, postedAt: pdfTable.postedAt }).from(pdfTable)
      .where(and(eq(pdfTable.venueId, input.venueId), eq(pdfTable.weekStart, weekStart(input.weekStart)), inArray(pdfTable.team, [...teams])));
    return { files: rows, teams, canPost: mayPost(me) };
  }),
  postPdf: member.input(scope.extend({ team: teamZ, file: z.file().min(1).max(MAX_PDF) })).handler(async ({ context: { me }, input }) => {
    authorize(me, input.venueId);
    if (!mayPost(me)) throw new ORPCError("FORBIDDEN");
    const data = Buffer.from(await input.file.arrayBuffer());
    if (!/^%PDF-[12]\.\d/.test(data.subarray(0, 8).toString()) || !/%%EOF\s*$/.test(data.subarray(-1024).toString())) {
      throw new ORPCError("BAD_REQUEST", { message: "Select a valid PDF (up to 10 MB)." });
    }
    const filename = `${input.file.name.split(/[/\\]/).at(-1)?.replace(/\p{C}/gu, "").replace(/\.pdf$/i, "").trim().slice(0, 145) || "Roster"}.pdf`;
    const key = `private/roster-pdfs/${crypto.randomUUID()}.pdf`;
    const bucket = process.env.S3_BUCKET;
    if (!bucket) throw new ORPCError("SERVICE_UNAVAILABLE", { message: "Roster file storage is unavailable." });
    await rosterPdfStorage.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: data, ContentType: "application/pdf", ContentLength: data.length }));
    const fields = { key, filename, size: data.length, postedAt: Date.now() };
    await db.insert(pdfTable).values({ venueId: input.venueId, weekStart: weekStart(input.weekStart), team: input.team, ...fields }).onConflictDoUpdate({
      target: [pdfTable.venueId, pdfTable.weekStart, pdfTable.team], set: fields,
    });
    return { ok: true };
  }),
};

export async function rosterPdfStream(c: Context) {
  c.header("Cache-Control", "private, no-store");
  c.header("Cross-Origin-Resource-Policy", "same-origin");
  try {
    const me = await requireMember(c.req.raw.headers);
    const p = scope.extend({ team: teamZ }).safeParse({ venueId: Number(c.req.param("venueId")), weekStart: c.req.param("week"), team: c.req.param("team") });
    if (!p.success) return c.text("Roster PDF not found.", 404);
    const { venueId, weekStart: week, team } = p.data;
    authorize(me, venueId);
    if (!allowed(me).includes(team)) return c.text("You don’t have access to this roster PDF.", 403);
    const [file] = await db.select().from(pdfTable).where(and(eq(pdfTable.venueId, venueId), eq(pdfTable.weekStart, weekStart(week)), eq(pdfTable.team, team)));
    if (!file) return c.text("Roster PDF not found.", 404);
    const range = c.req.header("range");
    const unsatisfiable = () => { c.header("Content-Range", `bytes */${file.size}`); return c.text("Invalid file range.", 416); };
    if (range && !/^bytes=(?:\d{1,10}-\d{0,10}|-\d{1,10})$/.test(range)) return unsatisfiable();
    const object = await rosterPdfStorage.send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: file.key, Range: range })).catch((error) => {
      if (error?.$metadata?.httpStatusCode === 416 || error?.name === "InvalidRange") return null;
      throw error;
    });
    if (!object) return unsatisfiable();
    if (!object.Body) return c.text("File unavailable.", 502);
    c.header("Content-Type", "application/pdf");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Content-Disposition", `inline; filename="${file.filename.replace(/[^\w. -]/g, "_")}"`);
    c.header("Accept-Ranges", "bytes");
    if (object.ContentLength != null) c.header("Content-Length", String(object.ContentLength));
    if (object.ContentRange) c.header("Content-Range", object.ContentRange);
    return c.body(object.Body.transformToWebStream(), object.ContentRange ? 206 : 200);
  } catch (error) {
    if (error instanceof ORPCError && error.status === 401) return c.text("Sign in to open this roster PDF.", 401);
    if (error instanceof ORPCError && error.status === 404) return c.text("Roster PDF not found.", 404);
    if (error instanceof ORPCError && error.status === 403) return c.text("You don’t have access to this roster PDF.", 403);
    console.error("[roster PDF] read failed", error);
    return c.text("File temporarily unavailable.", 502);
  }
}
