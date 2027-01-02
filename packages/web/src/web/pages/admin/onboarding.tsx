import { useEffect, useState } from "react";
import { Link } from "wouter";
import {
  Archive, ArchiveRestore, ArrowDown, ArrowUp, Copy, FileText, GraduationCap, HelpCircle, Link2, Pencil, PenLine, PlayCircle, Plus, Upload, Route as RouteIcon, Trash2, Users, X,
} from "lucide-react";
import {
  useJourneysAdmin, useBuilderCourses, useSaveJourney, useJourneyActive, useDuplicateJourney, useDeleteJourney, useSaveStep, useDeleteStep, useReorderSteps,
} from "@/queries/onboarding";
import { client, errMsg } from "@/lib/api";
import { correctJourneyAnswers, isJourneyFileType, JOURNEY_FILE_TYPES, journeyFileKind, journeyFileLimit, type JourneyFile, type JourneyLink } from "../../../shared/journey-step";
import { useVenue } from "@/lib/venue";
import { JOURNEY_POSITIONS, JOURNEY_POSITION_LABEL, type JourneyPosition } from "../../../shared/journey-position";
import { cn } from "@/lib/utils";
import { Button, Card, CardHeader, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Pill, Reveal, Select, Textarea, Toggle } from "@/components/ui/kit";

import { DrillPath, DrillTiles } from "@/components/drilldown-tiles";

type J = NonNullable<ReturnType<typeof useJourneysAdmin>["data"]>[number];
type S = J["steps"][number];
type StepType = "document" | "video" | "course" | "quiz" | "acknowledge";
type Q = { q: string; options: string[]; answers: number[] };
type EditableResource = JourneyLink | (JourneyFile & { receipt?: string });

const TYPES: Record<StepType, { icon: typeof FileText; label: string; hint: string }> = {
  document: { icon: FileText, label: "Document", hint: "Something to read — policies, menus, house rules." },
  video: { icon: PlayCircle, label: "Video", hint: "Paste a video link or upload a private MP4." },
  course: { icon: GraduationCap, label: "Course", hint: "Links to a Training course. Completes when the course is passed." },
  quiz: { icon: HelpCircle, label: "Quiz", hint: "Multiple choice. Staff must reach the pass mark." },
  acknowledge: { icon: PenLine, label: "Acknowledge & sign", hint: "Staff tick to agree and type their full name as a signature." },
};
const stageLabel = (order: number) => order === 0 ? "Not placed in a path" : `Stage ${order} · ${order === 1 ? "Onboarding start" : "Career"}`;
const COLORS = ["#D7261E", "#B8924A", "#2F6B57", "#160F3F", "#8C5A3C", "#5E6B7A"];

export default function AdminOnboarding() {
  const q = useJourneysAdmin();
  const [sel, setSel] = useState<number | null>(null);
  const [editJ, setEditJ] = useState<J | "new" | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const { venues } = useVenue();
  const [venueFilter, setVenueFilter] = useState("");
  const [positionFilter, setPositionFilter] = useState("");
  const all = (q.data ?? []).filter((j) => showArchived || j.active);
  const venueChoices = [{ id: "all", label: "All venues" }, ...venues.map((v) => ({ id: String(v.id), label: v.name })), { id: "shared", label: "Shared templates only" }];
  const positionChoices = [{ id: "all", label: "All positions" }, ...JOURNEY_POSITIONS.map((p) => ({ id: p, label: JOURNEY_POSITION_LABEL[p] })), { id: "shared", label: "Shared positions only" }];
  const matchesVenue = (j: J, id: string) => id === "all" || (id === "shared" ? j.venueId == null : j.venueId == null || j.venueId === Number(id));
  const matchesPosition = (j: J, id: string) => id === "all" || (id === "shared" ? j.position == null : j.position == null || j.position === id);
  const venueRows = all.filter((j) => matchesVenue(j, venueFilter));
  const list = venueRows.filter((j) => matchesPosition(j, positionFilter));
  const current = list.find((j) => j.id === sel) ?? list[0] ?? null;
  const awaiting = (q.data ?? []).reduce((n, j) => n + j.awaiting, 0);

  return (
    <div>
      <PageHeader
        eyebrow="Admin · Onboarding"
        title="Journey Builder"
        subtitle="Set the stage order for each venue and position. Only the onboarding start can lock staff access; later stages are assigned in Journey Tracker."
        actions={
          <>
            {awaiting > 0 && (
              <Link href="/onboarding/review" className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-gold/40 bg-gold-soft px-3.5 text-[13px] font-medium text-[#7a5d24]">
                <Users className="size-4" /> {awaiting} awaiting approval
              </Link>
            )}
            <Button icon={<Plus className="size-4" />} onClick={() => setEditJ("new")}>New journey</Button>
          </>
        }
      />
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {q.data && <>
        <label className="mb-4 flex items-center gap-2 text-[12.5px] text-mute">
          <input type="checkbox" aria-label="Show archived" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="accent-[var(--cinnabar)]" /> Show archived
        </label>
        <DrillPath root="Venues" path={[venueChoices.find((c) => c.id === venueFilter)?.label, positionChoices.find((c) => c.id === positionFilter)?.label].filter((s): s is string => !!s)} onBack={(depth) => { if (!depth) setVenueFilter(""); setPositionFilter(""); }} />
        {!venueFilter ? <DrillTiles title="Choose a venue" variant="venue" choices={venueChoices.map((c) => ({ ...c, count: all.filter((j) => matchesVenue(j, c.id)).length }))} onPick={setVenueFilter} /> : !positionFilter ? <DrillTiles title="Choose a position" choices={positionChoices.map((c) => ({ ...c, count: venueRows.filter((j) => matchesPosition(j, c.id)).length }))} onPick={setPositionFilter} /> : null}
      </>}
      {q.data && venueFilter && positionFilter && (
        <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
          <div className="space-y-2.5">
            {list.map((j, i) => (
              <Reveal key={j.id} i={i}>
                <button
                  onClick={() => setSel(j.id)}
                  className={cn("w-full rounded-[14px] border bg-card p-3.5 text-left transition", current?.id === j.id ? "border-ink shadow-[0_6px_20px_-10px_rgba(21,17,14,.35)]" : "border-line hover:border-ink/30", !j.active && "opacity-60")}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full text-white" style={{ background: j.color }}><RouteIcon className="size-4" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-semibold">{j.name}</div>
                      <div className="text-[11.5px] text-mute">{stageLabel(j.stageOrder)} · {j.steps.length} steps</div>
                      <div className="mt-0.5 text-[11.5px] text-mute">{venues.find((v) => v.id === j.venueId)?.shortName ?? "All venues"} · {j.position ? JOURNEY_POSITION_LABEL[j.position] : "All positions"}</div>
                    </div>
                    {!j.active && <Pill tone="mute">Archived</Pill>}
                    {j.awaiting > 0 && <Pill tone="gold">{j.awaiting}</Pill>}
                  </div>
                </button>
              </Reveal>
            ))}
            {list.length === 0 && <Card><Empty icon={<RouteIcon className="size-5" />} title="No matching journeys" body="Change the filters or create a journey." /></Card>}
          </div>
          {current ? <JourneyDetail key={current.id} j={current} onEdit={() => setEditJ(current)} /> : <Card><Empty title="Select a journey" /></Card>}
        </div>
      )}
      {editJ && <JourneyModal journeys={q.data ?? []} j={editJ === "new" ? null : editJ} onClose={() => setEditJ(null)} onCreated={(id) => { setSel(id); setVenueFilter("all"); setPositionFilter("all"); }} />}
    </div>
  );
}

function JourneyDetail({ j, onEdit }: { j: J; onEdit: () => void }) {
  const active = useJourneyActive();
  const dup = useDuplicateJourney();
  const del = useDeleteJourney();
  const reorder = useReorderSteps();
  const delStep = useDeleteStep();
  const [step, setStep] = useState<S | "new" | null>(null);
  const [order, setOrder] = useState<S[]>(j.steps);
  useEffect(() => setOrder(j.steps), [j.steps]);

  const move = (i: number, d: -1 | 1) => {
    const next = [...order];
    const t = i + d;
    if (t < 0 || t >= next.length) return;
    [next[i], next[t]] = [next[t], next[i]];
    setOrder(next);
    reorder.mutate({ ids: next.map((s) => s.id) });
  };

  return (
    <div className="min-w-0 space-y-4">
      <Card>
        <div className="flex flex-wrap items-start gap-3 p-4 md:p-5">
          <span className="grid size-12 shrink-0 place-items-center rounded-full text-white" style={{ background: j.color }}><RouteIcon className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <div className="eyebrow mb-1">{stageLabel(j.stageOrder)}</div>
            <h2 className="font-display text-[26px] leading-tight font-semibold">{j.name}</h2>
            {j.description && <p className="mt-1 text-[13px] text-mute">{j.description}</p>}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="secondary" icon={<Pencil className="size-3.5" />} onClick={onEdit}>Edit</Button>
            <Button size="sm" variant="secondary" icon={<Copy className="size-3.5" />} loading={dup.isPending} onClick={() => dup.mutate({ id: j.id })}>Duplicate</Button>
            <Button size="sm" variant="secondary" icon={j.active ? <Archive className="size-3.5" /> : <ArchiveRestore className="size-3.5" />} loading={active.isPending} onClick={() => active.mutate({ id: j.id, active: !j.active })}>
              {j.active ? "Archive" : "Restore"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={<Trash2 className="size-3.5" />}
              loading={del.isPending}
              onClick={() => confirm(`Delete "${j.name}"? This can't be undone.`) && del.mutate({ id: j.id })}
            >
              Delete
            </Button>
          </div>
        </div>
        {/* path preview */}
        {order.length > 0 && (
          <div className="flex items-center gap-0 overflow-x-auto border-t border-line/70 px-5 py-4">
            {order.map((s, i) => {
              const Icon = TYPES[s.type as StepType]?.icon ?? FileText;
              return (
                <div key={s.id} className="flex items-center">
                  <div className="flex w-16 flex-col items-center gap-1 text-center">
                    <span className="grid size-9 place-items-center rounded-full border-2 bg-card" style={{ borderColor: j.color, color: j.color }}><Icon className="size-4" /></span>
                    <span className="line-clamp-2 text-[10px] leading-tight text-mute">{s.title}</span>
                  </div>
                  {i < order.length - 1 && <span className="mb-5 h-0.5 w-6 shrink-0 rounded-full bg-line" />}
                </div>
              );
            })}
            <div className="flex w-16 flex-col items-center gap-1 text-center">
              <span className="grid size-9 place-items-center rounded-full bg-jade text-white"><Users className="size-4" /></span>
              <span className="text-[10px] leading-tight text-mute">Manager approval</span>
            </div>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader eyebrow={`${order.length} steps`} title="Steps" action={<Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setStep("new")}>Add step</Button>} />
        {order.length === 0 ? (
          <Empty icon={<Plus className="size-5" />} title="No steps yet" body="Add documents, videos, courses, quizzes and sign-offs." />
        ) : (
          <div className="divide-y divide-line/60 border-t border-line/60">
            {order.map((s, i) => {
              const t = TYPES[s.type as StepType] ?? TYPES.document;
              const Icon = t.icon;
              return (
                <div key={s.id} className="flex items-center gap-3 px-4 py-3 md:px-5">
                  <span className="tnum w-5 text-center text-[12px] text-mute">{i + 1}</span>
                  <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-paper-2 text-ink"><Icon className="size-4" /></span>
                  <button className="min-w-0 flex-1 text-left" onClick={() => setStep(s)}>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13.5px] font-medium">{s.title}</span>
                      <Pill tone="mute">{t.label}</Pill>
                      {!s.required && <Pill tone="amber">Optional</Pill>}
                      {s.links.length > 0 && <Pill tone="gold"><Link2 className="mr-0.5 inline size-3" />{s.links.length}</Pill>}
                    </div>
                    <div className="truncate text-[11.5px] text-mute">{s.body || t.hint}</div>
                  </button>
                  <div className="flex items-center gap-0.5">
                    <IconBtn label="Move up" disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)}><ArrowUp className="size-3.5" /></IconBtn>
                    <IconBtn label="Move down" disabled={i === order.length - 1 || reorder.isPending} onClick={() => move(i, 1)}><ArrowDown className="size-3.5" /></IconBtn>
                    <IconBtn label="Edit" onClick={() => setStep(s)}><Pencil className="size-3.5" /></IconBtn>
                    <IconBtn label="Delete" disabled={delStep.isPending} onClick={() => confirm(`Remove "${s.title}"?`) && delStep.mutate({ id: s.id })}><Trash2 className="size-3.5" /></IconBtn>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
      {step && <StepModal journeyId={j.id} s={step === "new" ? null : step} onClose={() => setStep(null)} />}
    </div>
  );
}

function IconBtn({ children, label, ...rest }: { children: React.ReactNode; label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button aria-label={label} title={label} className="grid size-8 place-items-center rounded-[8px] text-mute transition hover:bg-paper-2 hover:text-ink disabled:opacity-30" {...rest}>
      {children}
    </button>
  );
}

function JourneyModal({ j, journeys, onClose, onCreated }: { j: J | null; journeys: J[]; onClose: () => void; onCreated: (id: number) => void }) {
  const save = useSaveJourney();
  const { venues } = useVenue();
  const [venueId, setVenueId] = useState(j?.venueId ?? 0);
  const [position, setPosition] = useState<JourneyPosition | "">(j?.position ?? "");
  const [order, setOrder] = useState<string | null>(j?.stageOrder ? String(j.stageOrder) : null);
  const path = journeys.filter((x) => x.active && x.venueId === (venueId || null) && x.position === (position || null));
  const proposed = path.some((x) => x.stageOrder === 1) ? Math.max(...path.map((x) => x.stageOrder)) + 1 : 1;
  const stageOrder = Number(order ?? proposed);
  const [name, setName] = useState(j?.name ?? "");
  const [description, setDescription] = useState(j?.description ?? "");
  const [color, setColor] = useState(j?.color ?? COLORS[0]);
  return (
    <Modal
      open
      onClose={onClose}
      eyebrow={j ? "Edit journey" : "New journey"}
      title={j ? j.name : "Create a journey"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            loading={save.isPending}
            disabled={!name.trim() || !Number.isInteger(stageOrder) || stageOrder < 1 || stageOrder > 10000}
            onClick={() => save.mutate({ id: j?.id, name: name.trim(), description: description.trim() || null, color, venueId: venueId || null, position: position || null, stageOrder }, { onSuccess: (r) => { onCreated(r.id); onClose(); } })}
          >
            Save journey
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Name"><Input aria-label="Journey name" value={name} onChange={(e) => setName(e.target.value)} placeholder={stageOrder === 1 ? "e.g. Onboarding" : "e.g. Floor Service"} /></Field>
        <Field label="Description"><Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Who it's for and what they'll learn" /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Journey venue"><Select aria-label="Journey venue" value={venueId} onChange={(e) => setVenueId(Number(e.target.value))}><option value={0}>All venues</option>{venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Field>
          <Field label="Journey position"><Select aria-label="Journey position" value={position} onChange={(e) => setPosition(e.target.value as JourneyPosition | "")}><option value="">All positions</option>{JOURNEY_POSITIONS.map((p) => <option key={p} value={p}>{JOURNEY_POSITION_LABEL[p]}</option>)}</Select></Field>
        </div>
        <Field label="Stage order" hint="Stage 1 is the onboarding start. Stages 2 and later never lock access. For unplaced journeys, saving adds them to the selected path.">
          <Input aria-label="Stage order" type="number" min={1} max={10000} step={1} value={order ?? proposed} onChange={(e) => setOrder(e.target.value)} />
        </Field>
        <Field label="Colour">
          <div className="flex gap-2">
            {COLORS.map((c) => (
              <button key={c} aria-label={c} onClick={() => setColor(c)} className={cn("size-8 rounded-full ring-offset-2 transition", color === c && "ring-2 ring-ink")} style={{ background: c }} />
            ))}
          </div>
        </Field>
      </div>
    </Modal>
  );
}

function StepModal({ journeyId, s, onClose }: { journeyId: number; s: S | null; onClose: () => void }) {
  const save = useSaveStep();
  const courses = useBuilderCourses();
  const [type, setType] = useState<StepType>((s?.type as StepType) ?? "document");
  const [title, setTitle] = useState(s?.title ?? "");
  const [body, setBody] = useState(s?.body ?? "");
  const [links, setLinks] = useState<EditableResource[]>(s?.links ?? []);
  const [videoUrl, setVideoUrl] = useState(s?.videoUrl ?? "");
  const [courseId, setCourseId] = useState<number | null>(s?.courseId ?? null);
  const [quiz, setQuiz] = useState<Q[]>(() => (s?.quiz ?? []).map((q) => ({ q: q.q, options: q.options, answers: correctJourneyAnswers(q) })));
  const [passMark, setPassMark] = useState(s?.passMark ?? 80);
  const [required, setRequired] = useState(s?.required ?? true);

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const stepVideo = links.find((l) => "kind" in l && l.purpose === "step-video");
  async function attach(file: File, mainVideo = false) {
    setUploadError("");
    const mime = file.type || (mainVideo && /\.mp4$/i.test(file.name) ? "video/mp4" : /\.heic$/i.test(file.name) ? "image/heic" : /\.heif$/i.test(file.name) ? "image/heif" : "");
    if (mainVideo && (mime !== "video/mp4" || !/\.mp4$/i.test(file.name))) { setUploadError("Choose an MP4 video."); return; }
    if (!isJourneyFileType(mime)) { setUploadError("Choose a supported photo, PDF, MP4, WebM or MOV file."); return; }
    if (!file.size || file.size > journeyFileLimit(mime)) { setUploadError(`${journeyFileKind(mime)} files must be non-empty and no larger than ${journeyFileLimit(mime) / 1024 ** 2} MB.`); return; }
    setUploading(true);
    try {
      const metadata = { filename: file.name, contentType: mime, bytes: file.size };
      const ticket = await client.onboardingAdmin.resourceUpload({ journeyId, ...metadata });
      const response = await fetch(ticket.url, { method: "PUT", body: file, headers: { "Content-Type": mime }, credentials: "omit", referrerPolicy: "no-referrer" });
      if (!response.ok) throw new Error("Upload failed. Check your connection and try again.");
      setLinks((current) => [...current.filter((l) => !mainVideo || !("kind" in l && l.purpose === "step-video")), { kind: "file", id: ticket.id, receipt: ticket.receipt, label: file.name, ...metadata, ...(mainVideo ? { purpose: "step-video" as const } : {}) }]);
    } catch (e) { setUploadError(errMsg(e)); }
    finally { setUploading(false); }
  }

  const cleanLinks = links.map((l) => "kind" in l && type !== "video" ? { ...l, purpose: undefined } : l).filter((l) => !("url" in l) || l.label.trim() && l.url.trim()).map((l) => ({ ...l, label: l.label.trim(), ...("url" in l ? { url: l.url.trim() } : {}) }));
  const quizOk = type !== "quiz" || (quiz.length > 0 && quiz.every((x) => x.q.trim() && x.options.filter((o) => o.trim()).length >= 2 && x.answers.length > 0 && x.answers.every((i) => x.options[i]?.trim())));
  const valid = title.trim() && (type !== "video" || videoUrl.trim() || stepVideo) && (type !== "course" || courseId) && quizOk && cleanLinks.every((l) => l.label) && !uploading;

  const submit = () =>
    save.mutate(
      {
        id: s?.id,
        journeyId,
        type,
        title: title.trim(),
        body,
        links: cleanLinks,
        videoUrl: type === "video" ? videoUrl.trim() : null,
        courseId: type === "course" ? courseId : null,
        quiz: type === "quiz" ? quiz.map((x) => ({ ...x, options: x.options.map((o) => o.trim()) })) : null,
        passMark,
        required,
      },
      { onSuccess: onClose },
    );

  return (
    <Modal
      open
      wide
      onClose={onClose}
      eyebrow={s ? "Edit step" : "New step"}
      title={s ? s.title : "Add a step"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} disabled={!valid} onClick={submit}>Save step</Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error && <ErrorNote error={save.error} />}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {(Object.keys(TYPES) as StepType[]).map((k) => {
            const T = TYPES[k];
            return (
              <button
                key={k}
                onClick={() => setType(k)}
                className={cn("flex flex-col items-center gap-1.5 rounded-[12px] border p-3 text-[12px] font-medium transition", type === k ? "border-ink bg-ink text-white" : "border-line bg-card hover:border-ink/30")}
              >
                <T.icon className="size-4" /> {T.label}
              </button>
            );
          })}
        </div>
        <p className="text-[12px] text-mute">{TYPES[type].hint}</p>
        <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Welcome to Oriental Teahouse" /></Field>
        <Field label={type === "acknowledge" ? "Statement they agree to" : "Content"} hint="Plain text. Blank lines start a new paragraph.">
          <Textarea rows={type === "document" || type === "acknowledge" ? 7 : 3} value={body} onChange={(e) => setBody(e.target.value)} />
        </Field>
        {type === "video" && <div className="space-y-2 rounded-[12px] border border-line bg-paper-2/40 p-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <Field label="Video URL" className="min-w-0 flex-1"><Input value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="https://youtube.com/watch?v=…" /></Field>
            <label className="relative inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-2 self-start rounded-[10px] border border-line bg-card px-3 text-[12px] font-semibold focus-within:ring-2 focus-within:ring-gold sm:self-end">
              <Upload className="size-3.5" /> {uploading ? "Uploading…" : stepVideo ? "Replace MP4" : "Upload MP4"}
              <input className="sr-only" type="file" aria-label={stepVideo ? "Replace MP4" : "Upload MP4"} accept="video/mp4,.mp4" disabled={uploading || save.isPending} onChange={(e) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (file) void attach(file, true); }} />
            </label>
          </div>
          <p className="text-[12px] text-mute">Use a link for longer videos, or upload an MP4 up to 100 MB to private storage. Both appear if you add both.</p>
          {stepVideo && <div className="flex items-center gap-2 rounded-[8px] bg-card px-2.5 py-1 text-[12px]"><PlayCircle className="size-4 shrink-0 text-gold" /><span className="min-w-0 flex-1 break-all">{stepVideo.label}</span><IconBtn label="Remove MP4" onClick={() => setLinks(links.filter((l) => l !== stepVideo))}><X className="size-3.5" /></IconBtn></div>}
        </div>}
        {type === "course" && (
          <Field label="Training course" hint="Management courses are skipped for staff. Use them only for steps meant for managers and admins.">
            {courses.isLoading ? <Loading /> : (
              <Select value={courseId ?? ""} onChange={(e) => setCourseId(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Choose a course…</option>
                {(courses.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.title}{c.managementOnly ? " · Management only" : ""}</option>)}
              </Select>
            )}
          </Field>
        )}
        {type === "quiz" && <QuizEditor quiz={quiz} onChange={setQuiz} passMark={passMark} setPassMark={setPassMark} />}

        <div>
          <div className="mb-2 flex items-center gap-3"><span className="eyebrow">Additional Resources</span><span className="gold-rule" /></div>
          <p className="mb-2 text-[12px] text-mute">YouTube, Vimeo and direct video links show a player in the Journey, in the order you add them. Photos and PDFs up to 20 MB; videos up to 100 MB. Uploaded files are private to assigned learners and admins.</p>
          <div className="space-y-2">
            {links.map((l, i) => (type === "video" && l === stepVideo ? null : (
              <div key={"kind" in l ? l.id : i} className="flex items-center gap-2">
                <Input aria-label={"url" in l ? "Link label" : "File label"} value={l.label} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} placeholder="Label" className={"url" in l ? "w-1/3" : "w-1/2"} />
                {"url" in l ? <Input aria-label="Extra link URL" value={l.url} onChange={(e) => setLinks(links.map((x, j) => (j === i && "url" in x ? { ...x, url: e.target.value } : x)))} placeholder="https://drive.google.com/…" />
                  : <span title={l.filename} className="min-w-0 flex-1 truncate text-[12px] text-mute">{journeyFileKind(l.contentType)} · {l.filename}</span>}
                <IconBtn label={"url" in l ? "Remove link" : "Remove file"} onClick={() => setLinks(links.filter((_, j) => j !== i))}><X className="size-3.5" /></IconBtn>
              </div>
            )))}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" icon={<Link2 className="size-3.5" />} onClick={() => setLinks([...links, { label: "", url: "" }])}>Add link</Button>
              <label className="relative inline-flex h-8 cursor-pointer items-center gap-2 rounded-[10px] border border-line px-3 text-[12px] font-medium focus-within:ring-2 focus-within:ring-gold">
                <Upload className="size-3.5" /> {uploading ? "Uploading…" : "Upload file"}
                <input className="sr-only" type="file" aria-label="Upload file" disabled={uploading || save.isPending} accept={JOURNEY_FILE_TYPES.join(",") + ",.heic,.heif"} onChange={(e) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (file) void attach(file); }} />
              </label>
            </div>
            {uploadError && <p role="alert" className="text-[12px] text-cinnabar">{uploadError}</p>}
          </div>
        </div>
        <div className="flex items-center justify-between rounded-[12px] border border-line px-3 py-2.5">
          <div>
            <div className="text-[13px] font-medium">Required</div>
            <div className="text-[11.5px] text-mute">Optional steps don't block submission for approval.</div>
          </div>
          <Toggle checked={required} onChange={setRequired} />
        </div>
      </div>
    </Modal>
  );
}

function QuizEditor({ quiz, onChange, passMark, setPassMark }: { quiz: Q[]; onChange: (q: Q[]) => void; passMark: number; setPassMark: (n: number) => void }) {
  const upd = (i: number, patch: Partial<Q>) => onChange(quiz.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-3 rounded-[12px] border border-line bg-paper-2/40 p-3">
      <div className="flex items-center justify-between gap-3">
        <span className="eyebrow">Questions</span>
        <div className="flex items-center gap-2 text-[12px] text-mute">
          Pass mark
          <Input aria-label="Pass mark" type="number" min={0} max={100} value={passMark} onChange={(e) => setPassMark(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} className="h-8 w-20" />%
        </div>
      </div>
      {quiz.map((x, i) => (
        <div key={i} className="space-y-2 rounded-[10px] border border-line bg-card p-3">
          <div className="flex gap-2">
            <Input value={x.q} onChange={(e) => upd(i, { q: e.target.value })} placeholder={`Question ${i + 1}`} />
            <IconBtn label="Remove question" onClick={() => onChange(quiz.filter((_, j) => j !== i))}><Trash2 className="size-3.5" /></IconBtn>
          </div>
          {x.options.map((o, oi) => (
            <div key={oi} className="flex items-center gap-2 pl-1">
              <input type="checkbox" checked={x.answers.includes(oi)} onChange={(e) => upd(i, { answers: e.target.checked ? [...x.answers, oi] : x.answers.filter((k) => k !== oi) })} className="size-4 shrink-0 accent-[var(--jade)]" aria-label={`Mark question ${i + 1}, option ${oi + 1} correct`} />
              <Input value={o} onChange={(e) => upd(i, { options: x.options.map((y, k) => (k === oi ? e.target.value : y)) })} placeholder={`Option ${oi + 1}`} className="h-9" />
              {x.options.length > 2 && (
                <IconBtn label="Remove option" onClick={() => upd(i, { options: x.options.filter((_, k) => k !== oi), answers: x.answers.filter((k) => k !== oi).map((k) => k > oi ? k - 1 : k) })}><X className="size-3.5" /></IconBtn>
              )}
            </div>
          ))}
          <button className="pl-7 text-[12px] font-medium text-cinnabar" onClick={() => upd(i, { options: [...x.options, ""] })}>+ Add option</button>
        </div>
      ))}
      <Button size="sm" variant="secondary" icon={<Plus className="size-3.5" />} onClick={() => onChange([...quiz, { q: "", options: ["", ""], answers: [0] }])}>Add question</Button>
      <p className="text-[11.5px] text-mute">Tick all correct options. Staff get credit only if they choose every correct option and no others.</p>
    </div>
  );
}
