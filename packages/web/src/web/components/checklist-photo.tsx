import { useEffect, useRef, useState } from "react";
import { Camera, Image as ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/kit";
import { client, errMsg } from "@/lib/api";
import { prepareProofPhoto, readPhoto } from "@/lib/checklist-photos";

export type ProofChange = { id: string; blob: Blob } | null;
type ProofRef = { runId: number; venueId: number; itemId: string };

function PhotoImage({ src, task, onError }: { src: string; task: string; onError?: () => void }) {
  return <img src={src} alt={`Proof of ${task}`} referrerPolicy="no-referrer" onError={onError} className="my-2 max-h-52 max-w-full rounded-[8px] object-contain" />;
}

function DevicePhoto({ blob, task }: { blob: Blob; task: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const href = URL.createObjectURL(blob);
    setUrl(href);
    return () => URL.revokeObjectURL(href);
  }, [blob]);
  return url ? <PhotoImage src={url} task={task} /> : null;
}

export function SharedChecklistPhoto({ proof, task }: { proof: ProofRef; task: string }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function toggle() {
    if (url) { setUrl(""); return; }
    setBusy(true); setError("");
    try { setUrl((await client.checklists.proofView(proof)).url); }
    catch (e) { setError(errMsg(e)); }
    finally { setBusy(false); }
  }
  return <div>
    <Button size="sm" variant="ghost" disabled={busy} icon={<ImageIcon className="size-3.5" />} onClick={() => void toggle()}>{busy ? "Opening…" : url ? "Hide shared photo" : "View shared photo"}</Button>
    {url && <PhotoImage src={url} task={task} onError={() => { setUrl(""); setError("Couldn’t open the photo. Try again or check whether it has expired."); }} />}
    {error && <p role="alert" className="text-[12px] text-cinnabar">{error}</p>}
  </div>;
}

export function ChecklistPhoto({ photoKey, task, upload, saved, change, disabled, onChange, onBusy }: {
  photoKey: string; task: string; upload: { checklistId: number; venueId: number; date: string; itemId: string } | null;
  saved: ProofRef | null; change: ProofChange | undefined; disabled: boolean;
  onChange: (photo: ProofChange) => void; onBusy: (busy: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [legacy, setLegacy] = useState<Blob | null>(null);
  const [showLegacy, setShowLegacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    void readPhoto(photoKey).then((p) => { if (current) setLegacy(p ?? null); }).catch(() => {});
    return () => { current = false; };
  }, [photoKey]);

  async function attach(file: File) {
    if (!upload || busy || disabled) return;
    setBusy(true); onBusy(true); setError("");
    try {
      const blob = await prepareProofPhoto(file);
      if (blob.size > 4 * 1024 * 1024) throw new Error("This photo is too large. Choose a smaller photo and try again.");
      const ticket = await client.checklists.proofUpload({ ...upload, bytes: blob.size });
      const response = await fetch(ticket.url, { method: "PUT", body: blob, headers: { "Content-Type": "image/jpeg" }, credentials: "omit", referrerPolicy: "no-referrer" });
      if (!response.ok) throw new Error("Upload failed. Check your connection and try again.");
      onChange({ id: ticket.id, blob });
    } catch (e) { setError(`Couldn’t attach photo. ${errMsg(e)}`); }
    finally { setBusy(false); onBusy(false); }
  }

  if (!upload && !saved && !legacy) return null;
  const current = change === undefined ? saved : change;
  return <div className="border-t border-line/70 px-3 py-1.5">
    <div className="flex flex-wrap items-center gap-x-2">
      {upload && <><input ref={input} type="file" hidden accept="image/*" capture="environment" aria-label={`Proof photo for ${task}`} onChange={(e) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (file) void attach(file); }} />
        <Button size="sm" variant="ghost" disabled={disabled || busy} icon={<Camera className="size-3.5" />} onClick={() => input.current?.click()}>{busy ? "Uploading…" : current ? "Replace shared photo" : "Add proof photo"}</Button></>}
      {change === undefined && saved && <SharedChecklistPhoto proof={saved} task={task} />}
      {upload && current && <Button size="sm" variant="ghost" disabled={disabled || busy} onClick={() => { setError(""); onChange(null); }}>Remove shared photo</Button>}
      {change && <output className="text-[11px] text-jade">Ready to attach when saved</output>}
      {change === null && saved && <output className="text-[11px] text-mute">Will be removed when saved</output>}
    </div>
    {change && <DevicePhoto blob={change.blob} task={task} />}
    {legacy && <div className="flex flex-wrap items-center gap-x-2">
      <Button size="sm" variant="ghost" icon={<ImageIcon className="size-3.5" />} onClick={() => setShowLegacy(!showLegacy)}>{showLegacy ? "Hide device photo" : "View older device photo"}</Button>
      <span className="text-[11px] text-mute">On this device only · not shared</span>
    </div>}
    {legacy && showLegacy && <DevicePhoto blob={legacy} task={task} />}
    {error && <p role="alert" className="py-1 text-[12px] text-cinnabar">{error}</p>}
  </div>;
}
