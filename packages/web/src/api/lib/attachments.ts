import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { db } from "../database";
import { attachments } from "../database/schema";
import { publicUrl, presignGet, objectSize, deleteObjects } from "./s3";
import type { Me } from "./permissions";

export type OwnerType = "message" | "announcement" | "cert" | "complaint";
export type Kind = "image" | "video" | "audio" | "pdf";

/** Upload scope → bucket folder. Certificates and complaint photos are private. */
export const SCOPES = { chat: "message", announcement: "announcement", cert: "cert", complaint: "complaint" } as const;
export type Scope = keyof typeof SCOPES;
const FOLDER: Record<OwnerType, string> = { message: "chat", announcement: "announcements", cert: "certs", complaint: "complaints" };
export const folderFor = (scope: Scope) => FOLDER[SCOPES[scope]];
export const isPrivate = (scope: Scope) => scope === "cert" || scope === "complaint";

export const MB = 1024 * 1024;
export const MAX_SIZE: Record<Kind, number> = { image: 15 * MB, video: 100 * MB, audio: 25 * MB, pdf: 20 * MB };
const ALLOWED: Record<Scope, Kind[]> = { chat: ["image", "video", "audio"], announcement: ["image", "video", "audio"], cert: ["image", "pdf"], complaint: ["image"] };

export function kindOf(mime: string): Kind | null {
  const m = mime.toLowerCase().split(";")[0].trim();
  if (/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(m)) return "image";
  if (/^video\/(mp4|quicktime|webm|x-m4v|3gpp)$/.test(m)) return "video";
  if (/^audio\/(webm|ogg|mp4|mpeg|aac|x-m4a|m4a|wav)$/.test(m)) return "audio";
  if (m === "application/pdf") return "pdf";
  return null;
}

export function checkUpload(scope: Scope, mime: string, size: number): Kind {
  const kind = kindOf(mime);
  if (!kind || !ALLOWED[scope].includes(kind)) {
    throw new ORPCError("BAD_REQUEST", { message: scope === "cert" ? "Only photos or PDFs can be attached to a certificate." : "That file type isn't supported." });
  }
  if (size <= 0) throw new ORPCError("BAD_REQUEST", { message: "That file is empty." });
  if (size > MAX_SIZE[kind]) throw new ORPCError("BAD_REQUEST", { message: `That file is too big (max ${Math.round(MAX_SIZE[kind] / MB)} MB for a ${kind === "pdf" ? "PDF" : kind}).` });
  return kind;
}

export const attachmentInput = z.object({
  key: z.string().min(5).max(300),
  mime: z.string().max(100),
  size: z.number().int().positive(),
  name: z.string().max(200).nullish(),
  width: z.number().int().positive().nullish(),
  height: z.number().int().positive().nullish(),
  durationSec: z.number().nonnegative().max(60 * 60).nullish(),
});
export type AttachmentInput = z.infer<typeof attachmentInput>;

/** Limits per owner. */
export type Limits = { image: number; video: number; audio: number; pdf: number; total: number; exclusive?: boolean };
export const LIMITS: Record<OwnerType, Limits> = {
  // A chat message carries photos OR one video OR one voice message.
  message: { image: 6, video: 1, audio: 1, pdf: 0, total: 6, exclusive: true },
  announcement: { image: 6, video: 1, audio: 1, pdf: 0, total: 8 },
  complaint: { image: 6, video: 0, audio: 0, pdf: 0, total: 6 },
  cert: { image: 3, video: 0, audio: 0, pdf: 3, total: 3 },
};

export type Attachment = {
  id: number;
  key: string;
  kind: Kind;
  url: string;
  name: string | null;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
};

/**
 * Validates attachments before they're linked to something: the file must be one the caller uploaded
 * (their folder), exist in the bucket, and stay within the per-owner limits.
 * `keepKeys` are files already on the record (editing) — they skip the ownership check.
 */
export async function validate(me: Me, ownerType: OwnerType, list: AttachmentInput[], keepKeys: string[] = []) {
  const lim = LIMITS[ownerType];
  const counts: Record<Kind, number> = { image: 0, video: 0, audio: 0, pdf: 0 };
  const seen = new Set<string>();
  for (const a of list) {
    if (seen.has(a.key)) throw new ORPCError("BAD_REQUEST", { message: "The same file was attached twice." });
    seen.add(a.key);
    const kind = kindOf(a.mime);
    if (!kind) throw new ORPCError("BAD_REQUEST", { message: "That file type isn't supported." });
    counts[kind]++;
    if (keepKeys.includes(a.key)) continue;
    if (!a.key.startsWith(`${FOLDER[ownerType]}/${me.id}/`)) throw new ORPCError("FORBIDDEN", { message: "That file wasn't uploaded by you." });
    const size = await objectSize(a.key);
    if (size === null) throw new ORPCError("BAD_REQUEST", { message: "A file didn't finish uploading. Please try again." });
    a.size = size;
  }
  if (list.length > lim.total) throw new ORPCError("BAD_REQUEST", { message: `Up to ${lim.total} files.` });
  for (const k of Object.keys(counts) as Kind[]) {
    if (counts[k] > lim[k]) {
      const label = { image: "photos", video: "video", audio: "voice recording", pdf: "PDFs" }[k];
      throw new ORPCError("BAD_REQUEST", { message: lim[k] === 0 ? `${label} can't be attached here.` : `Up to ${lim[k]} ${label}.` });
    }
  }
  if (lim.exclusive && Object.values(counts).filter((n) => n > 0).length > 1) {
    throw new ORPCError("BAD_REQUEST", { message: "Send photos, a video or a voice message — one type per message." });
  }
}

/** Replaces the owner's attachments with `list` (keeping matching keys) and deletes removed files. */
export async function setAttachments(me: Me, ownerType: OwnerType, ownerId: number, list: AttachmentInput[]) {
  const existing = await db.select().from(attachments).where(and(eq(attachments.ownerType, ownerType), eq(attachments.ownerId, ownerId)));
  const keep = new Set(list.map((a) => a.key));
  const removed = existing.filter((e) => !keep.has(e.key));
  if (removed.length) {
    await db.delete(attachments).where(inArray(attachments.id, removed.map((r) => r.id)));
    deleteObjects(removed.map((r) => r.key)).catch((e) => console.error("[attachments] delete failed", e));
  }
  for (const [i, a] of list.entries()) {
    const ex = existing.find((e) => e.key === a.key);
    if (ex) {
      if (ex.sortOrder !== i) await db.update(attachments).set({ sortOrder: i }).where(eq(attachments.id, ex.id));
      continue;
    }
    await db.insert(attachments).values({
      ownerType, ownerId, kind: kindOf(a.mime) as Kind, key: a.key,
      url: (ownerType === "cert" || ownerType === "complaint") ? null : publicUrl(a.key),
      name: a.name ?? null, mime: a.mime, size: a.size,
      width: a.width ?? null, height: a.height ?? null, durationSec: a.durationSec ?? null,
      sortOrder: i, uploadedBy: me.id,
    });
  }
}

/** Attachments for many owners, grouped by owner id. Private files get short-lived signed links. */
export async function loadAttachments(ownerType: OwnerType, ownerIds: number[]): Promise<Map<number, Attachment[]>> {
  const out = new Map<number, Attachment[]>();
  if (!ownerIds.length) return out;
  const rows = await db.select().from(attachments)
    .where(and(eq(attachments.ownerType, ownerType), inArray(attachments.ownerId, [...new Set(ownerIds)])))
    .orderBy(attachments.sortOrder, attachments.id);
  for (const r of rows) {
    const url = ownerType === "complaint"
      ? await presignGet(r.key, r.name, { expiresIn: 900, cacheControl: "private, no-store" })
      : r.url ?? await presignGet(r.key, r.name);
    const a: Attachment = {
      id: r.id, key: r.key, kind: r.kind as Kind, url, name: r.name, mime: r.mime, size: r.size,
      width: r.width, height: r.height, durationSec: r.durationSec,
    };
    const list = out.get(r.ownerId) ?? [];
    list.push(a);
    out.set(r.ownerId, list);
  }
  return out;
}

/** Keys currently attached — lets edit forms send existing files back unchanged. */
export async function attachmentKeys(ownerType: OwnerType, ownerId: number) {
  const rows = await db.select({ key: attachments.key }).from(attachments).where(and(eq(attachments.ownerType, ownerType), eq(attachments.ownerId, ownerId)));
  return rows.map((r) => r.key);
}

/** Removes rows and files for deleted owners. */
export async function deleteAttachments(ownerType: OwnerType, ownerIds: number[]) {
  if (!ownerIds.length) return;
  const rows = await db.select().from(attachments).where(and(eq(attachments.ownerType, ownerType), inArray(attachments.ownerId, ownerIds)));
  if (!rows.length) return;
  await db.delete(attachments).where(inArray(attachments.id, rows.map((r) => r.id)));
  deleteObjects(rows.map((r) => r.key)).catch((e) => console.error("[attachments] delete failed", e));
}
