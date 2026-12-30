import { HeadObjectCommand } from "@aws-sdk/client-s3";
import { createHmac, timingSafeEqual } from "node:crypto";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { JOURNEY_FILE_TYPES, journeyFileLimit, type JourneyFile } from "../../shared/journey-step";
import { presignGet, presignPut, s3 } from "./s3";

const key = (id: string) => `private/journey-resources/${id}`;
export const journeyFileId = z.uuid();
export const journeyFileMetadata = z.object({
  filename: z.string().min(1).max(255).refine((name) => !/[/\\]/.test(name) && [...name].every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127), "Invalid filename."),
  contentType: z.enum(JOURNEY_FILE_TYPES),
  bytes: z.number().int().positive(),
});
export const journeyFileInput = journeyFileMetadata.extend({
  kind: z.literal("file"), label: z.string().trim().min(1).max(255), id: journeyFileId,
  purpose: z.literal("step-video").optional(),
  receipt: z.string().regex(/^\d{13}\.[a-f0-9]{64}$/).optional(),
});

type Metadata = z.infer<typeof journeyFileMetadata>;
function bucket() {
  const name = process.env.JOURNEY_RESOURCE_BUCKET || process.env.S3_BUCKET;
  if (!name || !process.env.S3_ACCESS_KEY_ID || !process.env.S3_SECRET_ACCESS_KEY) {
    throw new ORPCError("SERVICE_UNAVAILABLE", { message: "Journey file storage is unavailable." });
  }
  return name;
}
function sign(file: Metadata & { id: string }, userId: string, journeyId: number, expires: number) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new ORPCError("SERVICE_UNAVAILABLE", { message: "Journey file uploads are unavailable." });
  return createHmac("sha256", secret).update(JSON.stringify(["journey-file", bucket(), userId, journeyId, file.id, file.filename, file.contentType, file.bytes, expires])).digest("hex");
}
export async function startJourneyUpload(file: Metadata, userId: string, journeyId: number) {
  if (file.bytes > journeyFileLimit(file.contentType)) throw new ORPCError("BAD_REQUEST", { message: "This file exceeds the upload limit." });
  const id = crypto.randomUUID();
  const expires = Date.now() + 24 * 60 * 60_000;
  const receipt = `${expires}.${sign({ ...file, id }, userId, journeyId, expires)}`;
  const url = await presignPut(key(id), file.contentType, file.bytes, false, bucket());
  return { id, url, receipt };
}
export async function verifyJourneyFile(file: JourneyFile, receipt: string | undefined, userId: string, journeyId: number) {
  const [expiry, signature] = receipt?.split(".") ?? [];
  const expires = Number(expiry);
  if (!(expires > Date.now()) || !signature || !timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(sign(file, userId, journeyId, expires), "hex"))) {
    throw new ORPCError("BAD_REQUEST", { message: `Upload “${file.label}” again before saving.` });
  }
  const name = bucket();
  try {
    const obj = await s3.send(new HeadObjectCommand({ Bucket: name, Key: key(file.id) }));
    if (obj.ContentLength === file.bytes && obj.ContentType === file.contentType) return;
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status !== 404) throw new ORPCError("SERVICE_UNAVAILABLE", { message: "Couldn’t verify the uploaded file. Try saving again." });
  }
  throw new ORPCError("BAD_REQUEST", { message: `“${file.label}” is missing or incomplete. Upload it again before saving.` });
}
export function viewJourneyFile(file: JourneyFile) {
  return presignGet(key(file.id), file.filename, { expiresIn: 600, cacheControl: "private, no-store", bucket: bucket() });
}
