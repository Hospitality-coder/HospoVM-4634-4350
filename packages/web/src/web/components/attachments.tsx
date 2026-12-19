import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, ChevronLeft, ChevronRight, FileText, Film, Loader2, Mic, Paperclip, Square, Trash2, X } from "lucide-react";
import { client, errMsg } from "@/lib/api";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

export type Kind = "image" | "video" | "audio" | "pdf";
export type Scope = "chat" | "announcement" | "cert" | "complaint";

/** Attachment as returned by the API. */
export type Att = {
  id?: number;
  key: string;
  kind: Kind;
  url: string;
  name?: string | null;
  mime: string;
  size: number;
  width?: number | null;
  height?: number | null;
  durationSec?: number | null;
};

/** Attachment in a composer: either already saved, or uploading / uploaded this session. */
export type Item = Att & { localId: string; status: "uploading" | "done" | "error"; progress: number; error?: string; preview?: string };

export type Limits = { image: number; video: number; audio: number; pdf: number; total: number; exclusive?: boolean };
export const LIMITS: Record<Scope, Limits> = {
  chat: { image: 6, video: 1, audio: 1, pdf: 0, total: 6, exclusive: true },
  announcement: { image: 6, video: 1, audio: 1, pdf: 0, total: 8 },
  complaint: { image: 6, video: 0, audio: 0, pdf: 0, total: 6 },
  cert: { image: 3, video: 0, audio: 0, pdf: 3, total: 3 },
};
const MB = 1024 * 1024;
const MAX: Record<Kind, number> = { image: 15 * MB, video: 100 * MB, audio: 25 * MB, pdf: 20 * MB };
const ACCEPT: Record<Scope, string> = {
  chat: "image/*,video/*",
  announcement: "image/*,video/*,audio/*",
  cert: "image/*,application/pdf",
  complaint: "image/*",
};
const MAX_RECORD_SEC = 5 * 60;

const EXT_MIME: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", heic: "image/heic", heif: "image/heif",
  mp4: "video/mp4", mov: "video/quicktime", m4v: "video/x-m4v", webm: "video/webm", "3gp": "video/3gpp",
  m4a: "audio/mp4", mp3: "audio/mpeg", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", pdf: "application/pdf",
};

export function kindOf(mime: string): Kind | null {
  const m = mime.split(";")[0].trim().toLowerCase();
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("audio/")) return "audio";
  if (m === "application/pdf") return "pdf";
  return null;
}

function mimeOf(file: Blob, name: string) {
  if (file.type) return file.type;
  return EXT_MIME[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
}

export function fmtDuration(sec?: number | null) {
  if (sec == null || !isFinite(sec)) return "";
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Shrinks big photos to ~1600px JPEG before upload. Falls back to the original when the browser can't decode it. */
async function shrinkImage(file: File, maxSide: number): Promise<{ blob: Blob; name: string; width?: number; height?: number }> {
  if (/gif$/i.test(file.type)) return { blob: file, name: file.name };
  try {
    const bmp = await createImageBitmap(file);
    const { width, height } = bmp;
    const scale = Math.min(1, maxSide / Math.max(width, height));
    if (scale === 1 && file.size < 1.5 * MB && /jpe?g|png|webp/i.test(file.type)) {
      bmp.close();
      return { blob: file, name: file.name, width, height };
    }
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    if (!blob) return { blob: file, name: file.name, width, height };
    return { blob, name: file.name.replace(/\.[^.]+$/, "") + ".jpg", width: w, height: h };
  } catch {
    return { blob: file, name: file.name };
  }
}

function mediaMeta(url: string, kind: "video" | "audio"): Promise<{ durationSec?: number; width?: number; height?: number }> {
  return new Promise((resolve) => {
    const el = document.createElement(kind);
    const done = () => {
      const v = el as HTMLVideoElement;
      resolve({ durationSec: isFinite(el.duration) ? el.duration : undefined, width: v.videoWidth || undefined, height: v.videoHeight || undefined });
    };
    el.preload = "metadata";
    el.onloadedmetadata = done;
    el.onerror = () => resolve({});
    setTimeout(() => resolve({}), 4000);
    el.src = url;
  });
}

function put(url: string, blob: Blob, headers: Record<string, string>, onProgress: (p: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status})`)));
    xhr.onerror = () => reject(new Error("Upload failed — check your connection"));
    xhr.send(blob);
  });
}

/** Composer state: pick / record files, upload them straight to storage, and hand back the list for saving. */
export function useAttachments(scope: Scope, initial: Att[] = []) {
  const [items, setItems] = useState<Item[]>(() => initial.map((a) => ({ ...a, localId: a.key, status: "done" as const, progress: 1 })));
  const [preparing, setPreparing] = useState(0);
  const ref = useRef(items);
  ref.current = items;
  const limits = LIMITS[scope];

  const patch = (localId: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.localId === localId ? { ...x, ...p } : x)));

  const canAdd = useCallback(
    (kind: Kind, current: Item[]) => {
      const live = current.filter((x) => x.status !== "error");
      if (limits[kind] === 0) return "That file type isn't supported here.";
      if (limits.exclusive && live.some((x) => x.kind !== kind)) return "Send photos, a video or a voice message separately.";
      if (live.filter((x) => x.kind === kind).length >= limits[kind]) return kind === "image" ? `Up to ${limits.image} photos.` : kind === "pdf" ? `Up to ${limits.pdf} files.` : `Only one ${kind === "audio" ? "voice note" : "video"}.`;
      if (live.length >= limits.total) return `Up to ${limits.total} files.`;
      return null;
    },
    [limits],
  );

  const addBlob = useCallback(
    async (blob: Blob, name: string, extra: Partial<Att> = {}) => {
      const mime = mimeOf(blob, name);
      const kind = kindOf(mime);
      const problem = !kind ? "That file type isn't supported." : canAdd(kind, ref.current);
      if (problem || !kind) return toast(problem ?? "Unsupported file", "err");
      if (blob.size > MAX[kind]) return toast(`${name} is too big (max ${MAX[kind] / MB} MB).`, "err");
      const localId = crypto.randomUUID();
      const preview = URL.createObjectURL(blob);
      const item: Item = { localId, key: "", kind, url: preview, preview, name, mime, size: blob.size, status: "uploading", progress: 0, ...extra };
      ref.current = [...ref.current, item];
      setItems((xs) => [...xs, item]);
      try {
        if ((kind === "video" || kind === "audio") && extra.durationSec == null) Object.assign(item, await mediaMeta(preview, kind));
        const p = await client.upload.presign({ scope, filename: name, contentType: mime, size: blob.size });
        await put(p.url, blob, { "Content-Type": p.contentType, ...(p.headers as Record<string, string>) }, (progress) => patch(localId, { progress }));
        patch(localId, { key: p.key, mime: p.contentType, url: p.publicUrl ?? preview, status: "done", progress: 1, durationSec: item.durationSec, width: item.width, height: item.height });
      } catch (e) {
        patch(localId, { status: "error", error: errMsg(e) });
        toast(errMsg(e), "err");
      }
    },
    [scope, canAdd],
  );

  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      const picked = Array.from(files);
      setPreparing((n) => n + 1);
      try {
        for (const f of picked) {
          const kind = kindOf(mimeOf(f, f.name));
          if (kind === "image") {
            const s = await shrinkImage(f, scope === "cert" ? 2200 : 1600);
            void addBlob(s.blob, s.name, { width: s.width, height: s.height });
          } else void addBlob(f, f.name);
        }
      } finally {
        setPreparing((n) => n - 1);
      }
    },
    [addBlob, scope],
  );

  const remove = (localId: string) => setItems((xs) => xs.filter((x) => x.localId !== localId));
  const reset = (list: Att[] = []) => setItems(list.map((a) => ({ ...a, localId: a.key, status: "done" as const, progress: 1 })));

  useEffect(() => () => ref.current.forEach((x) => x.preview && URL.revokeObjectURL(x.preview)), []);

  const done = items.filter((x) => x.status === "done");
  return {
    items,
    addFiles,
    addBlob,
    remove,
    reset,
    busy: preparing > 0 || items.some((x) => x.status === "uploading"),
    hasErrors: items.some((x) => x.status === "error"),
    /** Payload for the API. */
    payload: done.map((x) => ({ key: x.key, mime: x.mime, size: x.size, name: x.name ?? null, width: x.width ?? null, height: x.height ?? null, durationSec: x.durationSec ?? null })),
    count: done.length,
    accept: ACCEPT[scope],
  };
}
export type AttachmentsState = ReturnType<typeof useAttachments>;

/** Paperclip / photo button that opens the file picker. */
export function AttachButton({ state, label = "Attach photo or video", icon, className, children, capture }: { state: AttachmentsState; label?: string; icon?: ReactNode; className?: string; children?: ReactNode; capture?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" aria-label={label} title={label} onClick={() => ref.current?.click()} className={cn("inline-flex items-center gap-1.5 rounded-[10px] text-mute transition hover:bg-paper-2 hover:text-ink", children ? "px-3 py-2 text-[12.5px] font-medium border border-line bg-card" : "p-2", className)}>
        {icon ?? <Paperclip className="size-[18px]" />}
        {children}
      </button>
      <input
        ref={ref}
        type="file"
        multiple
        hidden
        aria-label={label}
        accept={state.accept}
        {...(capture ? { capture: "environment" as const } : {})}
        onChange={(e) => {
          if (e.target.files?.length) void state.addFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );
}

function pickRecorderMime() {
  if (typeof MediaRecorder === "undefined") return null;
  for (const m of ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported?.(m)) return m;
  }
  return "";
}

/** Mic button → recording bar (timer, stop, cancel). Max 5 minutes. */
export function VoiceRecorder({ state, className, onRecordingChange }: { state: AttachmentsState; className?: string; onRecordingChange?: (on: boolean) => void }) {
  const [rec, setRec] = useState<{ started: number } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const mr = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const cancelled = useRef(false);
  const stream = useRef<MediaStream | null>(null);

  const stopTracks = () => stream.current?.getTracks().forEach((t) => t.stop());

  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => {
      const s = (Date.now() - rec.started) / 1000;
      setElapsed(s);
      if (s >= MAX_RECORD_SEC && mr.current?.state === "recording") mr.current.stop();
    }, 250);
    return () => clearInterval(t);
  }, [rec]);

  useEffect(() => () => {
    cancelled.current = true;
    if (mr.current?.state === "recording") mr.current.stop();
    stopTracks();
  }, []);

  const start = async () => {
    const mime = pickRecorderMime();
    if (mime === null || !navigator.mediaDevices?.getUserMedia) return toast("Voice recording isn't supported in this browser.", "err");
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return toast("Microphone access was blocked. Allow it in your browser settings to record.", "err");
    }
    const r = new MediaRecorder(stream.current, mime ? { mimeType: mime } : undefined);
    chunks.current = [];
    cancelled.current = false;
    const started = Date.now();
    r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
    r.onstop = () => {
      stopTracks();
      setRec(null);
      onRecordingChange?.(false);
      if (cancelled.current) return;
      const type = (r.mimeType || mime || "audio/webm").split(";")[0];
      const blob = new Blob(chunks.current, { type });
      const dur = (Date.now() - started) / 1000;
      if (dur < 0.8 || !blob.size) return toast("Recording was too short.", "err");
      void state.addBlob(blob, `voice-message.${type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm"}`, { durationSec: Math.min(dur, MAX_RECORD_SEC) });
    };
    mr.current = r;
    r.start(1000);
    setElapsed(0);
    setRec({ started });
    onRecordingChange?.(true);
  };

  const stop = (cancel: boolean) => {
    cancelled.current = cancel;
    if (mr.current?.state === "recording") mr.current.stop();
  };

  if (!rec)
    return (
      <button type="button" aria-label="Record voice message" title="Record voice message" onClick={start} className={cn("rounded-[10px] p-2 text-mute transition hover:bg-paper-2 hover:text-ink", className)}>
        <Mic className="size-[18px]" />
      </button>
    );
  return (
    <div className={cn("flex flex-1 items-center gap-2 rounded-[10px] border border-cinnabar/30 bg-cinnabar-soft/50 px-2 py-1", className)} aria-live="polite">
      <button type="button" aria-label="Cancel recording" onClick={() => stop(true)} className="rounded-md p-1.5 text-mute hover:bg-white/70 hover:text-ink">
        <Trash2 className="size-4" />
      </button>
      <span className="size-2.5 animate-pulse rounded-full bg-cinnabar" />
      <span className="tnum text-[13px] font-medium text-cinnabar">{fmtDuration(elapsed)}</span>
      <span className="hidden text-[11.5px] text-mute sm:inline">/ {fmtDuration(MAX_RECORD_SEC)}</span>
      <button type="button" onClick={() => stop(false)} className="ml-auto inline-flex items-center gap-1.5 rounded-md bg-cinnabar px-2.5 py-1.5 text-[12px] font-semibold text-white">
        <Square className="size-3 fill-current" /> Done
      </button>
    </div>
  );
}

/** Thumbnails of composer items with progress + remove. */
export function AttachmentTray({ state, className }: { state: AttachmentsState; className?: string }) {
  if (!state.items.length) return null;
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {state.items.map((x) => (
        <div key={x.localId} className={cn("relative overflow-hidden rounded-[10px] border bg-paper-2", x.status === "error" ? "border-cinnabar" : "border-line", x.kind === "audio" || x.kind === "pdf" ? "flex h-16 w-44 items-center gap-2 px-2.5" : "size-16")}>
          {x.kind === "image" && <img src={x.preview ?? x.url} alt={x.name ?? "Photo"} className="size-full object-cover" />}
          {x.kind === "video" && (
            <div className="grid size-full place-items-center bg-ink text-white">
              <Film className="size-5" />
              {x.durationSec != null && <span className="absolute bottom-1 left-1 text-[10px] tnum">{fmtDuration(x.durationSec)}</span>}
            </div>
          )}
          {x.kind === "audio" && (
            <>
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-cinnabar text-white"><Mic className="size-4" /></span>
              <span className="min-w-0 text-[11.5px]"><span className="block font-medium">Voice note</span><span className="tnum text-mute">{fmtDuration(x.durationSec)}</span></span>
            </>
          )}
          {x.kind === "pdf" && (
            <>
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-cinnabar-soft text-cinnabar"><FileText className="size-4" /></span>
              <span className="min-w-0 truncate text-[11.5px] font-medium">{x.name ?? "PDF"}</span>
            </>
          )}
          {x.status === "uploading" && (
            <div className="absolute inset-0 grid place-items-center bg-ink/45 text-white">
              <span className="flex items-center gap-1 text-[11px] font-semibold tnum"><Loader2 className="size-3.5 animate-spin" />{Math.round(x.progress * 100)}%</span>
            </div>
          )}
          {x.status === "error" && (
            <div className="absolute inset-0 grid place-items-center bg-cinnabar/70 text-white" title={x.error}>
              <AlertCircle className="size-5" />
            </div>
          )}
          <button type="button" aria-label="Remove attachment" onClick={() => state.remove(x.localId)} className="absolute right-0.5 top-0.5 grid size-5 place-items-center rounded-full bg-ink/70 text-white hover:bg-ink">
            <X className="size-3" />
          </button>
        </div>
      ))}
    </div>
  );
}

/* ───────── Display ───────── */

export function AttachmentView({ items, className, tone = "light", maxImageHeight = 320 }: { items?: Att[] | null; className?: string; tone?: "light" | "dark"; maxImageHeight?: number }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!items?.length) return null;
  const images = items.filter((x) => x.kind === "image");
  const others = items.filter((x) => x.kind !== "image");
  return (
    <div className={cn("space-y-2", className)}>
      {images.length > 0 && (
        <div className={cn("grid gap-1.5", images.length === 1 ? "grid-cols-1" : images.length === 2 || images.length === 4 ? "grid-cols-2" : "grid-cols-3")}>
          {images.map((x, i) => (
            <button key={x.key} type="button" aria-label={`Open photo ${i + 1}`} onClick={() => setOpen(i)} className="group block overflow-hidden rounded-[10px] bg-paper-2">
              <img
                src={x.url}
                alt={x.name ?? `Photo ${i + 1}`}
                loading="lazy"
                className={cn("w-full object-cover transition group-hover:opacity-90", images.length === 1 ? "h-auto" : "aspect-square")}
                style={images.length === 1 ? { maxHeight: maxImageHeight } : undefined}
              />
            </button>
          ))}
        </div>
      )}
      {others.map((x) =>
        x.kind === "video" ? (
          <video key={x.key} src={x.url} controls playsInline preload="metadata" aria-label={x.name ?? "Video"} className="max-h-[420px] w-full rounded-[10px] bg-ink">
            <track kind="captions" />
          </video>
        ) : x.kind === "audio" ? (
          <AudioPlayer key={x.key} a={x} tone={tone} />
        ) : (
          <a key={x.key} href={x.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-[10px] border border-line bg-white/60 px-3 py-2.5 text-[13px] transition hover:border-gold">
            <span className="grid size-8 place-items-center rounded-md bg-cinnabar-soft text-cinnabar"><FileText className="size-4" /></span>
            <span className="min-w-0 flex-1 truncate font-medium">{x.name ?? "Document.pdf"}</span>
            <span className="text-[11px] text-mute">Open</span>
          </a>
        ),
      )}
      {open != null && <Lightbox images={images} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </div>
  );
}

function AudioPlayer({ a, tone }: { a: Att; tone: "light" | "dark" }) {
  return (
    <div className={cn("flex items-center gap-2 rounded-[12px] px-2 py-1.5", tone === "dark" ? "bg-white/10" : "bg-paper-2/70")}>
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-cinnabar text-white"><Mic className="size-3.5" /></span>
      <audio src={a.url} controls preload="metadata" aria-label="Voice message" className="h-9 min-w-0 flex-1">
        <track kind="captions" />
      </audio>
      {a.durationSec != null && <span className={cn("tnum pr-1 text-[11px]", tone === "dark" ? "text-white/70" : "text-mute")}>{fmtDuration(a.durationSec)}</span>}
    </div>
  );
}

function Lightbox({ images, index, onIndex, onClose }: { images: Att[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const x = images[index];
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") onIndex((index + 1) % images.length);
      if (e.key === "ArrowLeft") onIndex((index - 1 + images.length) % images.length);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [index, images.length, onClose, onIndex]);
  return createPortal(
    <section className="fixed inset-0 z-[60] flex items-center justify-center bg-ink/90 p-4" aria-label="Photo viewer">
      <button type="button" aria-label="Close" className="absolute inset-0 cursor-default" onClick={onClose} />
      <img src={x.url} alt={x.name ?? "Photo"} className="relative max-h-full max-w-full rounded-md object-contain" />
      <button type="button" aria-label="Close" onClick={onClose} className="absolute right-4 top-4 grid size-10 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25">
        <X className="size-5" />
      </button>
      {images.length > 1 && (
        <>
          <button type="button" aria-label="Previous photo" onClick={() => onIndex((index - 1 + images.length) % images.length)} className="absolute left-3 grid size-10 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25">
            <ChevronLeft className="size-5" />
          </button>
          <button type="button" aria-label="Next photo" onClick={() => onIndex((index + 1) % images.length)} className="absolute right-3 grid size-10 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25">
            <ChevronRight className="size-5" />
          </button>
          <div className="absolute bottom-4 rounded-full bg-white/15 px-3 py-1 text-[12px] text-white tnum">{index + 1} / {images.length}</div>
        </>
      )}
    </section>,
    document.body,
  );
}


