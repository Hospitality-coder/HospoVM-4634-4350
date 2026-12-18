import { useMemo, useState } from "react";
import { BadgeCheck, Camera, Check, Clock, Download, FileText, FileWarning, Paperclip, Plus, ShieldAlert, ShieldCheck, Trash2, Upload } from "lucide-react";
import { useCerts, useSaveCert, useDeleteCert, useSubmitMyCert } from "@/queries/training";
import { useDirectory } from "@/queries/admin";
import { useVenue } from "@/lib/venue";
import { shortDate, daysUntil, dateTime } from "@/lib/format";
import { downloadCsv } from "@/lib/csv";
import { toast } from "@/lib/toast";
import { Avatar, Button, Card, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Pill, Reveal, Select, Stat, Tabs, Toggle } from "@/components/ui/kit";
import { VenueTabs } from "@/components/venue-tabs";
import { AttachButton, AttachmentTray, AttachmentView, useAttachments, type AttachmentsState } from "@/components/attachments";

type Cert = NonNullable<ReturnType<typeof useCerts>["data"]>["certs"][number];
type Filter = "all" | "verify" | "expiring" | "expired" | "valid";
const TYPES = ["RSA (Responsible Service of Alcohol)", "Food Handler", "Food Safety Supervisor", "First Aid (HLTAID011)", "Working with Children Check", "Fire Warden", "Allergen Awareness"];

const initialFilter = (): Filter => (new URLSearchParams(window.location.search).get("f") === "verify" ? "verify" : "all");

export default function Compliance() {
  const { venueId } = useVenue();
  const q = useCerts(venueId);
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [editing, setEditing] = useState<Cert | "new" | null>(null);
  const [mine, setMine] = useState<Cert | "new" | null>(null);

  const canEdit = !!q.data?.canEdit;
  const meId = q.data?.meId;
  const all = useMemo(() => q.data?.certs ?? [], [q.data]);
  const certs = useMemo(
    () =>
      all
        .filter((c) => (filter === "all" ? true : filter === "verify" ? !c.verified : c.state === filter))
        .sort((a, b) => (filter === "verify" ? String(b.submittedAt ?? "").localeCompare(String(a.submittedAt ?? "")) : (a.expiresAt ?? "9999").localeCompare(b.expiresAt ?? "9999"))),
    [all, filter],
  );
  const count = (s: string) => all.filter((c) => c.state === s).length;
  const toVerify = all.filter((c) => !c.verified).length;

  const open = (c: Cert) => (canEdit ? setEditing(c) : c.userId === meId ? setMine(c) : undefined);

  return (
    <div>
      <PageHeader
        eyebrow="Training & Compliance"
        title="Compliance"
        subtitle={canEdit ? "RSA, food safety and first aid certificates, with 30-day expiry warnings." : "Your certificates. Upload a photo or PDF and a manager will verify it."}
        actions={
          <>
            {canEdit && <VenueTabs allowAll />}
            <Button variant="secondary" icon={<Download className="size-4" />} disabled={!all.length} onClick={() => downloadCsv("certificates.csv", all.map((c) => ({ name: c.name, type: c.type, number: c.number, issued: c.issuedAt, expires: c.expiresAt, verified: c.verified ? "yes" : "no", status: c.state, files: c.attachments.length })))}>
              Export
            </Button>
            {q.data && <Button variant={canEdit ? "secondary" : "primary"} icon={<Upload className="size-4" />} onClick={() => setMine("new")}>Add my certificate</Button>}
            {canEdit && <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>Add certificate</Button>}
          </>
        }
      />
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {q.data && (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Reveal i={0}><Stat label="On file" value={all.length} icon={<BadgeCheck className="size-4" />} /></Reveal>
            <Reveal i={1}>
              <button type="button" className="block w-full text-left" onClick={() => setFilter("verify")} aria-label="Show certificates awaiting verification">
                <Stat label={canEdit ? "To verify" : "Awaiting"} value={toVerify} tone={toVerify ? "down" : "flat"} sub={canEdit ? "Check the file" : "With your manager"} icon={<Clock className="size-4" />} />
              </button>
            </Reveal>
            <Reveal i={2}><Stat label="Valid" value={count("valid")} tone="up" sub="Current" icon={<ShieldCheck className="size-4" />} /></Reveal>
            <Reveal i={3}><Stat label="Expiring" value={count("expiring")} tone={count("expiring") ? "down" : "flat"} sub="Within 30 days" icon={<ShieldAlert className="size-4" />} /></Reveal>
            <Reveal i={4} className="col-span-2 lg:col-span-1"><Stat label="Expired" value={count("expired")} tone={count("expired") ? "down" : "flat"} sub="Action required" icon={<FileWarning className="size-4" />} /></Reveal>
          </div>
          <div className="-mx-1 mb-4 overflow-x-auto px-1 pb-1">
            <Tabs
              value={filter}
              onChange={setFilter}
              items={[
                { value: "all", label: "All" },
                { value: "verify", label: <span className="whitespace-nowrap">{canEdit ? "To verify" : "Awaiting"}{toVerify > 0 && <span className="ml-1.5 rounded-full bg-cinnabar px-1.5 text-[10.5px] font-semibold text-white tnum">{toVerify}</span>}</span> },
                { value: "expiring", label: "Expiring" },
                { value: "expired", label: "Expired" },
                { value: "valid", label: "Valid" },
              ]}
            />
          </div>
          {certs.length === 0 ? (
            <Card>
              {all.length === 0 && !canEdit ? (
                <Empty icon={<ShieldCheck className="size-5" />} title="No certificates yet" body="Add your RSA, food handler or first aid certificate — snap a photo or upload the PDF." />
              ) : (
                <Empty icon={<ShieldCheck className="size-5" />} title="Nothing here" body={filter === "verify" ? "Everything on file has been verified." : "No certificates match this filter."} />
              )}
            </Card>
          ) : (
            <Card className="divide-y divide-line/70">
              {certs.map((c, i) => {
                const d = c.expiresAt ? daysUntil(c.expiresAt) : null;
                const clickable = canEdit || c.userId === meId;
                const first = c.attachments[0];
                return (
                  <Reveal key={c.id} i={i}>
                    <div className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:flex-nowrap">
                      <button type="button" disabled={!clickable} onClick={() => open(c)} className="flex min-w-0 flex-1 items-center gap-3 text-left enabled:hover:opacity-80">
                        <Avatar name={c.name} color={c.avatarColor} size={34} />
                        <div className="min-w-0 flex-1">
                          <div className="text-[13.5px] font-medium">{c.name}</div>
                          <div className="truncate text-[12px] text-mute">{c.type}{c.number ? ` · #${c.number}` : ""}</div>
                        </div>
                        {first ? (
                          <span className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-[8px] border border-line bg-paper-2" title={`${c.attachments.length} file${c.attachments.length === 1 ? "" : "s"}`}>
                            {first.kind === "image" ? <img src={first.url} alt="" className="size-full object-cover" loading="lazy" /> : <FileText className="size-4 text-cinnabar" />}
                            {c.attachments.length > 1 && <span className="absolute bottom-0 right-0 rounded-tl-[5px] bg-ink/75 px-1 text-[9.5px] text-white tnum">{c.attachments.length}</span>}
                          </span>
                        ) : (
                          <span className="hidden size-10 shrink-0 place-items-center rounded-[8px] border border-dashed border-line text-mute/60 sm:grid" title="No file attached"><Paperclip className="size-3.5" /></span>
                        )}
                      </button>
                      <div className="text-right text-[12px]">
                        <div className="text-mute">{c.expiresAt ? `Expires ${shortDate(c.expiresAt)}` : "No expiry"}</div>
                        {d != null && c.state !== "valid" && <div className={d < 0 ? "text-cinnabar" : "text-[#8f5f0c]"}>{d < 0 ? `${-d} days ago` : `in ${d} days`}</div>}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {c.verified ? <Pill tone="jade">Verified</Pill> : c.attachments.length ? <Pill tone="amber">Awaiting verification</Pill> : <Pill tone="mute">Unverified</Pill>}
                        <Pill tone={c.state === "expired" ? "red" : c.state === "expiring" ? "amber" : "jade"}>{c.state}</Pill>
                        {canEdit && !c.verified && c.attachments.length > 0 && (
                          <Button size="sm" variant="secondary" icon={<Check className="size-3.5" />} onClick={() => setEditing(c)}>
                            Check
                          </Button>
                        )}
                      </div>
                    </div>
                  </Reveal>
                );
              })}
            </Card>
          )}
        </>
      )}
      {editing && <CertModal cert={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {mine && <MyCertModal cert={mine === "new" ? null : mine} onClose={() => setMine(null)} />}
    </div>
  );
}

/** Photo / PDF picker used by both forms. */
function CertFiles({ files, type, required }: { files: AttachmentsState; type: string; required?: boolean }) {
  const done = files.items.filter((x) => x.status === "done");
  return (
    <div>
      <p className="mb-1.5 text-[12px] font-medium text-ink/80">
        Certificate file {required ? <span className="text-cinnabar">*</span> : <span className="font-normal text-mute">— optional</span>}
        <span className="font-normal text-mute"> · photo or PDF, up to 3</span>
      </p>
      {/\bRSA\b|responsible service of alcohol/i.test(type) && (
        <p className="mb-2 rounded-[10px] bg-paper-2 px-3 py-2.5 text-[12px] leading-relaxed text-ink/85">
          Upload only the current RSA Certificate of Completion, not separate ID. Oriental Teahouse uses it to verify training and track when a refresher is due. We may provide it to authorised inspectors if required. <a href="/staff-privacy" target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-4">Staff Privacy Notice <span className="sr-only">(opens in a new tab)</span></a>
        </p>
      )}
      {done.length > 0 && <AttachmentView items={done} className="mb-2" maxImageHeight={260} />}
      <AttachmentTray state={files} className="mb-2" />
      {files.items.length === 0 && (
        <div className="mb-2 rounded-[10px] border border-dashed border-line bg-paper-2/50 px-3 py-4 text-center text-[12.5px] text-mute">
          Take a clear photo of the front of the card, or upload the PDF you were emailed.
        </div>
      )}
      {files.items.length < 3 && (
        <div className="flex flex-wrap gap-2">
          <AttachButton state={files} label="Take a photo of the certificate" icon={<Camera className="size-4" />} capture className="sm:hidden">Take photo</AttachButton>
          <AttachButton state={files} label="Upload a photo or PDF" icon={<Upload className="size-4" />}>Upload photo or PDF</AttachButton>
        </div>
      )}
      {files.busy && <p className="mt-1.5 text-[11.5px] text-mute">Uploading…</p>}
      {files.hasErrors && <p className="mt-1.5 text-[11.5px] text-cinnabar">Remove the failed file to continue.</p>}
    </div>
  );
}

function CertFields<T extends { type: string; number: string; issuedAt: string; expiresAt: string }>({ f, set }: { f: T; set: <K extends keyof T>(k: K, v: T[K]) => void }) {
  return (
    <>
      <Field label="Type">
        <Select value={f.type} onChange={(e) => set("type", e.target.value as T["type"])}>
          {[...new Set([...TYPES, f.type])].map((t) => <option key={t}>{t}</option>)}
        </Select>
      </Field>
      <Field label="Certificate number"><Input value={f.number} onChange={(e) => set("number", e.target.value as T["number"])} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Issued"><Input type="date" value={f.issuedAt} onChange={(e) => set("issuedAt", e.target.value as T["issuedAt"])} /></Field>
        <Field label="Expires"><Input type="date" value={f.expiresAt} onChange={(e) => set("expiresAt", e.target.value as T["expiresAt"])} /></Field>
      </div>
    </>
  );
}

function History({ cert }: { cert: Cert }) {
  if (!cert.submittedByName && !cert.verifiedByName) return null;
  return (
    <div className="space-y-0.5 rounded-[10px] bg-paper-2 px-3 py-2.5 text-[12px] text-mute">
      {cert.submittedByName && <div>Added by {cert.selfSubmitted ? `${cert.submittedByName} (self)` : cert.submittedByName}{cert.submittedAt ? ` · ${dateTime(cert.submittedAt)}` : ""}</div>}
      {cert.verified && cert.verifiedByName && <div className="text-jade">Verified by {cert.verifiedByName}{cert.verifiedAt ? ` · ${dateTime(cert.verifiedAt)}` : ""}</div>}
    </div>
  );
}

/** Managers: any team member's certificate, with files and verification. */
function CertModal({ cert, onClose }: { cert: Cert | null; onClose: () => void }) {
  const dir = useDirectory();
  const save = useSaveCert();
  const del = useDeleteCert();
  const files = useAttachments("cert", cert?.attachments ?? []);
  const [f, setF] = useState({
    userId: cert?.userId ?? "",
    type: cert?.type ?? TYPES[0],
    number: cert?.number ?? "",
    issuedAt: cert?.issuedAt ?? "",
    expiresAt: cert?.expiresAt ?? "",
    verified: cert?.verified ?? false,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const blocked = files.busy || files.hasErrors;
  const pending = cert && !cert.verified && cert.attachments.length > 0;
  return (
    <Modal
      open
      wide
      onClose={onClose}
      eyebrow={pending ? "Awaiting verification" : "Certificate"}
      title={cert ? cert.name : "Add certificate"}
      footer={
        <>
          {cert && <Button variant="danger" className="mr-auto" icon={<Trash2 className="size-4" />} loading={del.isPending} onClick={() => del.mutate({ id: cert.id }, { onSuccess: onClose })}>Remove</Button>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          {pending ? (
            <Button
              loading={save.isPending}
              disabled={blocked}
              icon={<Check className="size-4" />}
              onClick={() =>
                save.mutate({ id: cert.id, ...f, verified: true, attachments: files.payload }, { onSuccess: () => { toast(`${cert.name.split(" ")[0]}'s ${cert.type} verified`); onClose(); } })
              }
            >
              Save &amp; verify
            </Button>
          ) : null}
          <Button variant={pending ? "secondary" : "primary"} loading={save.isPending} disabled={!f.userId || !f.type || blocked} onClick={() => save.mutate({ id: cert?.id, ...f, attachments: files.payload }, { onSuccess: onClose })}>Save</Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div className="grid content-start gap-4">
          {!cert && (
            <Field label="Team member">
              <Select value={f.userId} onChange={(e) => set("userId", e.target.value)}>
                <option value="">{dir.isLoading ? "Loading…" : "Choose…"}</option>
                {(dir.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name} — {p.position}</option>)}
              </Select>
            </Field>
          )}
          <CertFields f={f} set={set} />
          <div className="flex items-center justify-between rounded-[10px] border border-line px-3 py-2.5 text-[13px]">
            Sighted &amp; verified by manager <Toggle checked={f.verified} onChange={(v) => set("verified", v)} />
          </div>
          {cert && <History cert={cert} />}
        </div>
        <CertFiles files={files} type={f.type} />
      </div>
    </Modal>
  );
}

/** Anyone: add or update their own certificate — always goes to a manager to verify. */
function MyCertModal({ cert, onClose }: { cert: Cert | null; onClose: () => void }) {
  const submit = useSubmitMyCert();
  const del = useDeleteCert();
  const files = useAttachments("cert", cert?.attachments ?? []);
  const [f, setF] = useState({ type: cert?.type ?? TYPES[0], number: cert?.number ?? "", issuedAt: cert?.issuedAt ?? "", expiresAt: cert?.expiresAt ?? "" });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const ok = !!f.type && files.count > 0 && !files.busy && !files.hasErrors;
  return (
    <Modal
      open
      wide
      onClose={onClose}
      eyebrow="My certificate"
      title={cert ? cert.type : "Add my certificate"}
      footer={
        <>
          {cert && !cert.verified && <Button variant="danger" className="mr-auto" icon={<Trash2 className="size-4" />} loading={del.isPending} onClick={() => del.mutate({ id: cert.id }, { onSuccess: onClose })}>Delete</Button>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={submit.isPending} disabled={!ok} icon={<Upload className="size-4" />} onClick={() => submit.mutate({ id: cert?.id, ...f, attachments: files.payload }, { onSuccess: onClose })}>
            {cert ? "Update & resend" : "Send for verification"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div className="grid content-start gap-4">
          <CertFields f={f} set={set} />
          {cert?.verified ? (
            <p className="rounded-[10px] bg-jade-soft px-3 py-2.5 text-[12.5px] text-jade">Verified{cert.verifiedByName ? ` by ${cert.verifiedByName}` : ""}. Changing it sends it back to your manager to check again.</p>
          ) : (
            <p className="rounded-[10px] bg-paper-2 px-3 py-2.5 text-[12.5px] text-mute">Your manager gets a notification and marks it verified once they've checked the file.</p>
          )}
        </div>
        <CertFiles files={files} type={f.type} required />
      </div>
    </Modal>
  );
}
