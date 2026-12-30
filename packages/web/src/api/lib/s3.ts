import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectsCommand, HeadObjectCommand, type S3ClientConfig } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const config: S3ClientConfig = {
  region: "auto",
  endpoint: process.env.S3_ENDPOINT,
  forcePathStyle: false,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
  },
};
export const s3 = new S3Client(config);
export const rosterPdfStorage = process.env.ROSTER_PDF_S3_ENDPOINT
  ? new S3Client({ ...config, endpoint: process.env.ROSTER_PDF_S3_ENDPOINT, forcePathStyle: true })
  : s3;
// The browser provides the body after signing. Do not sign a checksum for an empty body.
const directUpload = new S3Client({ ...config, requestChecksumCalculation: "WHEN_REQUIRED" });

const BUCKET = () => process.env.S3_BUCKET ?? "";

export const publicUrl = (key: string) => `https://${BUCKET()}.t3.tigrisfiles.io/${key}`;

/** Presigned PUT. Public files carry the public-read ACL; private files carry none. */
export async function presignPut(key: string, contentType: string, size: number, isPublic: boolean, bucket = BUCKET()) {
  const cmd = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType,
    ContentLength: size,
    ...(isPublic ? { ACL: "public-read" as const } : {}),
  });
  return getSignedUrl(directUpload, cmd, {
    expiresIn: 900,
    signableHeaders: new Set(isPublic ? ["x-amz-acl", "content-type", "content-length"] : ["content-type", "content-length"]),
  });
}

/** Short-lived link to a private file. Never store it — create one on each read. */
export async function presignGet(key: string, filename?: string | null, options?: { expiresIn: number; cacheControl: string; download?: boolean; bucket?: string }) {
  const cmd = new GetObjectCommand({
    Bucket: options?.bucket ?? BUCKET(),
    Key: key,
    ResponseCacheControl: options?.cacheControl,
    ...(filename ? { ResponseContentDisposition: `${options?.download ? "attachment" : "inline"}; filename="${filename.replace(/[^\w.\- ]/g, "_")}"` } : {}),
  });
  return getSignedUrl(s3, cmd, { expiresIn: options?.expiresIn ?? 60 * 60 * 4 });
}

/** Size of an uploaded object, or null if it isn't there. */
export async function objectSize(key: string, bucket = BUCKET()): Promise<number | null> {
  try {
    const r = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return r.ContentLength ?? 0;
  } catch {
    return null;
  }
}

export async function deleteObjects(keys: string[]) {
  if (!keys.length) return;
  for (let i = 0; i < keys.length; i += 900) {
    await s3.send(new DeleteObjectsCommand({
      Bucket: BUCKET(),
      Delete: { Objects: keys.slice(i, i + 900).map((Key) => ({ Key })), Quiet: true },
    }));
  }
}
