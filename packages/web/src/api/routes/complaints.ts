import { and, desc, eq, inArray } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { COMPLAINT_STATUSES } from "../../shared/complaints";
import { db } from "../database";
import { attachments, customerComplaints } from "../database/schema";
import { attachmentInput, checkUpload, loadAttachments, validate } from "../lib/attachments";
import { needComplaints, notifyNewComplaint } from "../lib/complaints";
import { scopeVenues, type Me } from "../lib/permissions";
import { member } from "../middleware/auth";

const id = z.number().int().positive();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => {
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
}, "Enter a valid incident date.");

async function visibleComplaint(me: Me, id: number) {
  needComplaints(me);
  const [row] = await db.select().from(customerComplaints).where(and(eq(customerComplaints.id, id), inArray(customerComplaints.venueId, me.venueIds)));
  if (!row) throw new ORPCError("NOT_FOUND");
  return row;
}

export const complaints = {
  list: member.input(z.object({ venueId: id.nullish() })).handler(async ({ context: { me }, input }) => {
    needComplaints(me);
    const venueIds = scopeVenues(me, input.venueId);
    return db.select({ id: customerComplaints.id, venueId: customerComplaints.venueId, happenedOn: customerComplaints.happenedOn,
      status: customerComplaints.status, complaint: customerComplaints.complaint })
      .from(customerComplaints).where(inArray(customerComplaints.venueId, venueIds))
      .orderBy(desc(customerComplaints.createdAt), desc(customerComplaints.id));
  }),

  detail: member.input(z.object({ id })).handler(async ({ context: { me }, input }) => {
    const row = await visibleComplaint(me, input.id);
    return { ...row, attachments: (await loadAttachments("complaint", [row.id])).get(row.id) ?? [] };
  }),

  create: member.input(z.object({ venueId: id, happenedOn: date, complaint: z.string().trim().min(1).max(12000), attachments: z.array(attachmentInput).max(6).default([]) }))
    .handler(async ({ context: { me }, input }) => {
      needComplaints(me);
      scopeVenues(me, input.venueId);
      const { attachments: photos, ...incident } = input;
      const prefix = `complaints/${me.id}/`;
      if (photos.some((p) => !p.key.startsWith(prefix) || !/^[a-f0-9-]{36}\.(jpg|png|webp|gif|heic|heif)$/.test(p.key.slice(prefix.length)))) {
        throw new ORPCError("FORBIDDEN", { message: "That photo was not uploaded for this complaint." });
      }
      await validate(me, "complaint", photos);
      for (const photo of photos) checkUpload("complaint", photo.mime, photo.size);
      const row = await db.transaction(async (tx) => {
        if (photos.length && await tx.$count(attachments, and(eq(attachments.ownerType, "complaint"), inArray(attachments.key, photos.map((p) => p.key))))) {
          throw new ORPCError("CONFLICT", { message: "One of these photos is already attached to a complaint. Please upload a new copy if needed." });
        }
        const [saved] = await tx.insert(customerComplaints).values({ ...incident, createdBy: me.id, updatedBy: me.id }).returning({ id: customerComplaints.id });
        if (photos.length) await tx.insert(attachments).values(photos.map((photo, i) => ({
          ...photo, ownerId: saved.id, ownerType: "complaint", kind: "image", uploadedBy: me.id, sortOrder: i,
        })));
        return saved;
      });
      await notifyNewComplaint(row.id, incident.venueId).catch(() => console.error("[complaints] Notification failed; complaint is on file."));
      return row;
    }),

  update: member.input(z.object({ id, status: z.enum(COMPLAINT_STATUSES), response: z.string().trim().max(12000) }))
    .handler(async ({ context: { me }, input }) => {
      const row = await visibleComplaint(me, input.id);
      if (input.status !== "new" && !input.response) throw new ORPCError("BAD_REQUEST", { message: "Record the team's reply or solution before changing the status." });
      await db.update(customerComplaints).set({ status: input.status, response: input.response || null, updatedBy: me.id, updatedAt: new Date() })
        .where(and(eq(customerComplaints.id, row.id), eq(customerComplaints.venueId, row.venueId)));
      return { id: row.id };
    }),
};
