import { z } from "zod";
import { member } from "../middleware/auth";
import { needComplaints } from "../lib/complaints";
import { need } from "../lib/permissions";
import { presignPut, publicUrl } from "../lib/s3";
import { checkUpload, folderFor, isPrivate, type Scope } from "../lib/attachments";

const EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/heic": "heic", "image/heif": "heif",
  "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "video/x-m4v": "m4v", "video/3gpp": "3gp",
  "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/m4a": "m4a", "audio/mpeg": "mp3", "audio/aac": "aac", "audio/wav": "wav",
  "application/pdf": "pdf",
};

export const upload = {
  /**
   * Presigned PUT for one file. The client uploads straight to storage, then passes the returned key
   * with the message / announcement / certificate it belongs to.
   */
  presign: member
    .input(z.object({
      scope: z.enum(["chat", "announcement", "cert", "complaint"]),
      filename: z.string().max(200),
      contentType: z.string().max(100),
      size: z.number().int().positive(),
    }))
    .handler(async ({ context, input }) => {
      const me = context.me;
      const scope = input.scope as Scope;
      if (scope === "chat") need(me, "chat", "view");
      if (scope === "announcement") need(me, "announcements", "edit");
      if (scope === "complaint") needComplaints(me);
      // Certificates: anyone may upload their own; managers attach for others (checked when saving).
      const mime = input.contentType.split(";")[0].trim().toLowerCase();
      const kind = checkUpload(scope, mime, input.size);
      const ext = EXT[mime] ?? "bin";
      const key = `${folderFor(scope)}/${me.id}/${crypto.randomUUID()}.${ext}`;
      const pub = !isPrivate(scope);
      const url = await presignPut(key, mime, input.size, pub);
      return { url, key, kind, contentType: mime, publicUrl: pub ? publicUrl(key) : null, headers: pub ? { "x-amz-acl": "public-read" } : {} };
    }),
};
