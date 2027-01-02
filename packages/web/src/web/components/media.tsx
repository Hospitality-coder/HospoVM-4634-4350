import { CourseDocumentPreview, type CourseDocument } from "./course-document";
import { drivePreview } from "../../shared/drive-file";
import { ExternalLink, FileText, Film, HardDrive } from "lucide-react";

/** Turns YouTube / Vimeo / Drive links into embeddable URLs. */
export function embedUrl(url: string): PlayerSource {
  const yt = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{6,})/);
  if (yt) return { kind: "iframe", src: `https://www.youtube.com/embed/${yt[1]}` };
  const vimeo = url.match(/vimeo\.com\/(\d+)/);
  if (vimeo) return { kind: "iframe", src: `https://player.vimeo.com/video/${vimeo[1]}` };
  const drive = url.match(/drive\.google\.com\/file\/d\/([\w-]+)/);
  if (drive) return { kind: "iframe", src: `https://drive.google.com/file/d/${drive[1]}/preview` };
  return { kind: "video", src: url };
}

export function VideoEmbed({ url }: { url: string }) {
  return <VideoPlayer source={embedUrl(url)} />;
}

type PlayerSource = { kind: "iframe" | "video"; src: string };

export function linkedVideo(raw: string): PlayerSource | null {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
  const host = url.hostname;
  const path = url.pathname.split("/");
  const youtubeId = host === "youtu.be" ? path[1] :
    ["youtube.com", "www.youtube.com", "m.youtube.com", "www.youtube-nocookie.com"].includes(host)
      ? path[1] === "watch" ? url.searchParams.get("v") : ["embed", "shorts", "live"].includes(path[1]) ? path[2] : null
      : null;
  if (youtubeId && /^[\w-]{11}$/.test(youtubeId)) return { kind: "iframe", src: `https://www.youtube.com/embed/${youtubeId}` };
  const vimeoId = host === "player.vimeo.com" && path[1] === "video" ? path[2] : ["vimeo.com", "www.vimeo.com"].includes(host) ? path[1] : null;
  if (vimeoId && /^\d+$/.test(vimeoId)) {
    const src = new URL(`https://player.vimeo.com/video/${vimeoId}`);
    const hash = url.searchParams.get("h") ?? (host === "player.vimeo.com" ? null : path[2]);
    if (hash && /^[\da-z]+$/i.test(hash)) src.searchParams.set("h", hash);
    return { kind: "iframe", src: src.href };
  }
  return /\.(?:mp4|webm|ogv|mov|m4v)$/i.test(url.pathname) ? { kind: "video", src: url.href } : null;
}

export function VideoPlayer({ source, title = "Video", lazy = false }: { source: PlayerSource; title?: string; lazy?: boolean }) {
  return (
    <div className="aspect-video overflow-hidden rounded-[12px] bg-ink">
      {source.kind === "iframe" ? (
        <iframe src={source.src} loading={lazy ? "lazy" : undefined} className="size-full" allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture" allowFullScreen title={title} />
      ) : (
        <video src={source.src} controls preload={lazy ? "metadata" : undefined} aria-label={title} className="size-full">
          <track kind="captions" />
        </video>
      )}
    </div>
  );
}

export function LinkList({ links }: { links: { label: string; url: string }[] }) {
  if (!links?.length) return null;
  return (
    <div className="space-y-2">
      {links.map((l, i) => {
        const Icon = /drive\.google|docs\.google/.test(l.url) ? HardDrive : /\.pdf($|\?)/i.test(l.url) ? FileText : /youtu|vimeo|\.mp4/.test(l.url) ? Film : ExternalLink;
        return (
          <a key={i} href={l.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-[10px] border border-line bg-white/60 px-3 py-2.5 text-[13px] transition hover:border-gold">
            <span className="grid size-8 place-items-center rounded-md bg-gold-soft text-[#7d5f26]">
              <Icon className="size-4" />
            </span>
            <span className="min-w-0 flex-1 truncate font-medium">{l.label || l.url}</span>
            <ExternalLink className="size-3.5 text-mute" />
          </a>
        );
      })}
    </div>
  );
}

function courseLink(raw: string) {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  const google = url.hostname === "drive.google.com" || url.hostname === "docs.google.com";
  const pdf = /\.pdf\/?$/i.test(url.pathname);
  if (google && /\/preview\/?$/.test(url.pathname)) {
    url.pathname = url.pathname.replace(/\/preview\/?$/, url.hostname === "drive.google.com" ? "/view" : "/edit");
  }
  return { url, google, pdf };
}

function inlineDocument(raw: string, title?: string): CourseDocument | null {
  const link = courseLink(raw);
  if (!link) return null;
  const preview = drivePreview(link.url.href);
  if (preview) return { src: preview, original: link.url.href, title: title ?? "Google Drive file", kind: "drive" };
  if (!link.google && link.pdf) {
    return { src: link.url.href, original: link.url.href, title: title ?? "PDF", kind: "pdf" };
  }
  return null;
}

export function CoursePdf({ pdf, onOpen }: { pdf: { name: string; url: string }; onOpen: (file: CourseDocument) => void }) {
  return <CourseDocumentPreview key={pdf.url} file={{ title: pdf.name, src: pdf.url, kind: "attached" }} onOpen={onOpen} />;
}

export function CourseResource({ url, onOpen }: { url: string; onOpen: (file: CourseDocument) => void }) {
  const link = courseLink(url);
  if (!link) return <p className="text-[13px] text-mute">This resource link isn’t valid. Ask your course manager for an updated link.</p>;
  if (!link.google && !link.pdf && (embedUrl(link.url.href).kind === "iframe" || /\.(?:mp4|webm|ogv|mov|m4v)$/i.test(link.url.pathname))) {
    return <VideoEmbed url={link.url.href} />;
  }
  const preview = inlineDocument(url);
  if (preview) return <CourseDocumentPreview key={preview.src} file={preview} onOpen={onOpen} />;
  const label = link.google ? "Open in Google Drive" : link.pdf ? "Open PDF" : "Open course resource";
  return <LinkList links={[{ label, url: link.url.href }]} />;
}

const courseUrlPattern = /\[([^\]\n]+)\]\((https?:\/\/[^\s)<>]+)\)|(https?:\/\/[^\s<>"']+)/gi;
const matchedUrl = (namedUrl: string | undefined, bareUrl: string) => namedUrl ?? bareUrl.replace(/[.,!?;:)\]}]+$/, "");

function courseDocumentLinks(text: string, resourceUrl?: string | null) {
  const skip = resourceUrl ? inlineDocument(resourceUrl)?.src : undefined;
  const files = new Map<string, CourseDocument>();
  for (const [, label, namedUrl, bareUrl] of text.matchAll(courseUrlPattern)) {
    const file = inlineDocument(matchedUrl(namedUrl, bareUrl), label);
    if (file && file.src !== skip && !files.has(file.src)) files.set(file.src, file);
    if (files.size >= 8) break; // Other links still open from the module text.
  }
  return [...files.values()];
}

export function CourseTextPreviews({ text, resourceUrl, onOpen }: { text: string; resourceUrl?: string | null; onOpen: (file: CourseDocument) => void }) {
  const files = courseDocumentLinks(text, resourceUrl);
  if (!files.length) return null;
  return (
    <div className="mt-4 space-y-4">
      {files.map((file) => <CourseDocumentPreview key={file.src} file={file} onOpen={onOpen} />)}
    </div>
  );
}

function courseText(text: string, onOpen: (file: CourseDocument) => void) {
  // Accept pasted URLs and labelled Markdown links without rendering arbitrary HTML.
  const parts = [];
  let cursor = 0;
  for (const match of text.matchAll(courseUrlPattern)) {
    const [token, label, namedUrl, bareUrl] = match;
    const raw = matchedUrl(namedUrl, bareUrl);
    const link = courseLink(raw);
    if (!link) continue;
    parts.push(text.slice(cursor, match.index));
    const doc = inlineDocument(raw, label);
    if (doc) {
      parts.push(<button key={match.index} type="button" onClick={() => onOpen(doc)} className="break-all text-left font-medium text-cinnabar underline">{label ?? `Preview ${doc.title}`}</button>);
    } else {
      parts.push(<a key={match.index} href={link.url.href} target="_blank" rel="noopener noreferrer" className="break-all font-medium text-cinnabar underline">{label ?? (link.google ? "Open in Google Drive" : link.pdf ? "Open PDF" : raw)}<span className="sr-only"> (opens in a separate tab)</span></a>);
    }
    if (bareUrl) parts.push(token.slice(raw.length));
    cursor = match.index + token.length;
  }
  parts.push(text.slice(cursor));
  return parts;
}

/** Very small text formatter: paragraphs and "- " bullets. */
export function Prose({ text, onOpenCourseDocument }: { text: string; onOpenCourseDocument?: (file: CourseDocument) => void }) {
  const body = (value: string) => onOpenCourseDocument ? courseText(value, onOpenCourseDocument) : value;
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="space-y-3 text-[13.5px] leading-relaxed text-ink/85">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*[-•*]\s+/.test(l))) {
          return (
            <ul key={i} className="list-disc space-y-1 pl-5">
              {lines.map((l, j) => <li key={j}>{body(l.replace(/^\s*[-•*]\s+/, ""))}</li>)}
            </ul>
          );
        }
        if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) {
          return (
            <ol key={i} className="list-decimal space-y-1 pl-5">
              {lines.map((l, j) => <li key={j}>{body(l.replace(/^\s*\d+[.)]\s+/, ""))}</li>)}
            </ol>
          );
        }
        return <p key={i} className="whitespace-pre-line">{body(b)}</p>;
      })}
    </div>
  );
}
