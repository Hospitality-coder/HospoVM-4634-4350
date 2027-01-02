import { useState } from "react";
import { ExternalLink, FileText, Film, Image } from "lucide-react";
import { isJourneyLinkUrl, journeyFileKind, type JourneyResource, type JourneyFile } from "../../shared/journey-step";
import { client, errMsg } from "@/lib/api";
import { linkedVideo, LinkList, VideoPlayer } from "./media";

export function JourneyResources({ stepId, resources, precedingVideos }: { stepId: number; resources: JourneyResource[]; precedingVideos: number }) {
  const visible = resources.filter((r) => !("url" in r) || isJourneyLinkUrl(r.url));
  if (!visible.length) return null;
  let videoNumber = precedingVideos;
  return <div className="space-y-3">
    <p className="eyebrow">Additional Resources</p>
    {visible.map((r, i) => {
      if (!("url" in r)) return <ResourceFile key={`${r.id}:${i}`} file={r} stepId={stepId} />;
      const source = linkedVideo(r.url);
      if (!source) return <LinkList key={i} links={[r]} />;
      videoNumber += 1;
      const label = r.label.trim() || `Video ${videoNumber}`;
      return <div key={`${i}:${source.src}`} className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="min-w-0 break-words text-[13px] font-medium"><span className="eyebrow mr-1.5">Video {videoNumber}</span>{" "}{r.label.trim()}</p>
          <a href={r.url} target="_blank" rel="noreferrer" aria-label={`Open ${label} in a new tab`} className="inline-flex items-center gap-1 text-[12px] text-cinnabar underline"><ExternalLink className="size-3" /> Open video</a>
        </div>
        <VideoPlayer source={source} title={label} lazy />
      </div>;
    })}
  </div>;
}

export function ResourceFile({ file, stepId, primary = false }: { file: JourneyFile; stepId: number; primary?: boolean }) {
  const kind = journeyFileKind(file.contentType);
  const Icon = kind === "Video" ? Film : kind === "PDF" ? FileText : Image;
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function toggle() {
    if (url) { setUrl(""); return; }
    setBusy(true); setError("");
    try { setUrl((await client.onboarding.resourceView({ stepId, fileId: file.id })).url); }
    catch (e) { setError(errMsg(e)); }
    finally { setBusy(false); }
  }
  return <div className="rounded-[10px] border border-line bg-white/60">
    <button type="button" aria-expanded={!!url} disabled={busy} onClick={() => void toggle()} className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left text-[13px] focus-visible:ring-2 focus-visible:ring-gold">
      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-gold-soft text-[#7d5f26]"><Icon className="size-4" /></span>
      <span className="min-w-0 flex-1 break-words font-medium">{primary ? `Play uploaded video · ${file.label}` : file.label}</span>
      <span className="shrink-0 text-[12px] text-mute">{busy ? "Opening…" : url ? "Close" : kind}</span>
    </button>
    {url && <div className="space-y-2 px-3 pb-3">
      {kind === "Photo" && !error && <img className="max-h-72 max-w-full rounded-[8px] object-contain" referrerPolicy="no-referrer" src={url} alt={file.label} onError={() => setError("This photo couldn’t be previewed. Try opening the file directly.")} />}
      {kind === "Video" && !error && <video className="max-h-80 w-full rounded-[8px] bg-ink" aria-label={file.label} src={url} controls preload="metadata" onError={() => setError("This video couldn’t be previewed. Try opening the file directly.")}><track kind="captions" /></video>}
      <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-cinnabar underline"><ExternalLink className="size-3.5" /> Open {kind === "PDF" ? "PDF" : "file"} in new tab</a>
    </div>}
    {error && <p role="alert" className="px-3 pb-2 text-[12px] text-cinnabar">{error}</p>}
  </div>;
}
