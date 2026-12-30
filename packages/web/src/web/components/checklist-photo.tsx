import { useEffect, useRef, useState } from "react";
import { Camera, Image as ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/kit";
import { client, errMsg } from "@/lib/api";
import { prepareProofPhoto, readPhoto, writePhoto } from "@/lib/checklist-photos";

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

export function ChecklistPhoto({ photoKey, task, upload, saved, change, editable, disabled, onChange, onBusy }: {
  photoKey: string; task: string; upload: { checklistId: number; venueId: number; date: string; itemId: string } | null;
  saved: ProofRef | null; change: ProofChange | undefined; editable: boolean; disabled: boolean;
  onChange: (photo: ProofChange) => void; onBusy: (busy: boolean) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const deviceKey = `device-only:${photoKey}`;
  const [device, setDevice] = useState<Blob | null>(null);
  const [showDevice, setShowDevice] = useState(false);
  const [fallback, setFallback] = useState<Blob | null>(null);
  const [legacy, setLegacy] = useState<Blob | null>(null);
  const [showLegacy, setShowLegacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    void readPhoto(photoKey).then((p) => { if (current) setLegacy(p ?? null); }).catch(() => {});
    void readPhoto(deviceKey).then((p) => { if (current) setDevice(p ?? null); }).catch(() => {});
    return () => { current = false; };
  }, [photoKey, deviceKey]);

  async function storeDevice(blob: Blob | null) {
    await writePhoto(deviceKey, blob);
    setDevice(blob); setShowDevice(!!blob); setFallback(null);
  }

  async function changeDevice(blob: Blob | null) {
    if (!editable || busy || disabled) return;
    setBusy(true); onBusy(true); setError("");
    try { await storeDevice(blob); }
    catch { setError("Couldn’t change the device-only photo. Check browser storage and try again."); }
    finally { setBusy(false); onBusy(false); }
  }

  async function attach(file: File) {
    if (!editable || busy || disabled) return;
    setBusy(true); onBusy(true); setError(""); setFallback(null);
    let prepared: Blob | null = null;
    try {
      const blob = await prepareProofPhoto(file);
      if (blob.size > 4 * 1024 * 1024) throw new Error("This photo is too large. Choose a smaller photo and try again.");
      if (!upload) { await storeDevice(blob); return; }
      prepared = blob;
      const ticket = await client.checklists.proofUpload({ ...upload, bytes: blob.size });
      const response = await fetch(ticket.url, { method: "PUT", body: blob, headers: { "Content-Type": "image/jpeg" }, credentials: "omit", referrerPolicy: "no-referrer" });
      if (!response.ok) throw new Error("Upload failed. Check your connection and try again.");
      onChange({ id: ticket.id, blob });
    } catch (e) {
      if (prepared) setFallback(prepared);
      setError(`${prepared ? "Couldn’t share the photo." : "Couldn’t save the photo."} ${errMsg(e)}`);
    } finally { setBusy(false); onBusy(false); }
  }

  function selected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.currentTarget.files?.[0]; e.currentTarget.value = "";
    if (file) void attach(file);
  }

  if (!editable && !saved && !legacy && !device) return null;
  const current = change === undefined ? saved : change;
  return <div className="border-t border-line/70 px-3 py-1.5">
    <div className="flex flex-wrap items-center gap-x-2">
      {editable && <>
        <input ref={camera} type="file" hidden accept="image/*" capture="environment" aria-label={`Take photo for ${task}`} onChange={selected} />
        <input ref={gallery} type="file" hidden accept="image/*" aria-label={`Choose photo for ${task}`} onChange={selected} />
        <Button aria-label={`Take photo for ${task}`} size="sm" variant="ghost" disabled={disabled || busy} icon={<Camera className="size-3.5" />} onClick={() => camera.current?.click()}>Take photo</Button>
        <Button aria-label={`Choose photo for ${task}`} size="sm" variant="ghost" disabled={disabled || busy} icon={<ImageIcon className="size-3.5" />} onClick={() => gallery.current?.click()}>Choose photo</Button>
        {busy && <output className="text-[11px] text-mute">{upload ? "Working on photo…" : "Saving to this device…"}</output>}
        {!upload && !device && <span className="text-[11px] text-mute">Device only · not shared</span>}
      </>}
      {change === undefined && saved && <SharedChecklistPhoto proof={saved} task={task} />}
      {upload && current && <Button size="sm" variant="ghost" disabled={disabled || busy} onClick={() => { setError(""); onChange(null); }}>Remove shared photo</Button>}
      {change && <output className="text-[11px] text-jade">Ready to attach when saved</output>}
      {change === null && saved && <output className="text-[11px] text-mute">Will be removed when saved</output>}
    </div>
    {change && <DevicePhoto blob={change.blob} task={task} />}
    {device && <div className="flex flex-wrap items-center gap-x-2">
      <Button size="sm" variant="ghost" icon={<ImageIcon className="size-3.5" />} onClick={() => setShowDevice(!showDevice)}>{showDevice ? "Hide device-only photo" : "View device-only photo"}</Button>
      <span className="text-[11px] text-mute">On this device only · not shared</span>
      {editable && <Button size="sm" variant="ghost" disabled={busy || disabled} onClick={() => void changeDevice(null)}>Remove device-only photo</Button>}
    </div>}
    {device && showDevice && <DevicePhoto blob={device} task={task} />}
    {editable && fallback && <div className="flex flex-wrap items-center gap-x-2">
      <Button size="sm" variant="secondary" disabled={busy || disabled} onClick={() => void changeDevice(fallback)}>Save on this device only</Button>
      <span className="text-[11px] text-mute">This won’t be shared or attached to the submitted record.</span>
    </div>}
    {legacy && <div className="flex flex-wrap items-center gap-x-2">
      <Button size="sm" variant="ghost" icon={<ImageIcon className="size-3.5" />} onClick={() => setShowLegacy(!showLegacy)}>{showLegacy ? "Hide device photo" : "View older device photo"}</Button>
      <span className="text-[11px] text-mute">On this device only · not shared</span>
    </div>}
    {legacy && showLegacy && <DevicePhoto blob={legacy} task={task} />}
    {error && <p role="alert" className="py-1 text-[12px] text-cinnabar">{error}</p>}
  </div>;
}
