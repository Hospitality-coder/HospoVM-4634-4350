import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearch } from "wouter";
import { ArrowLeft, Check, CheckCircle2, ChevronRight, Lock, Pencil, Plus, Trash2, Trophy, XCircle } from "lucide-react";
import { useCourse, useCompleteModule, useSaveModule, useDeleteModule } from "@/queries/training";
import { cn } from "@/lib/utils";
import { Button, Card, ErrorNote, Field, Input, Loading, Modal, Pill, Progress, Reveal, Textarea } from "@/components/ui/kit";
import { CoursePdf, CourseResource, CourseTextPreviews, Prose } from "@/components/media";
import { CourseDocumentViewer, type CourseDocument } from "@/components/course-document";
import { Locked } from "@/components/locked";
import { errCode } from "@/lib/api";
import { useMe } from "@/lib/me";

type CourseData = NonNullable<ReturnType<typeof useCourse>["data"]>;
type Mod = CourseData["modules"][number];
type Quiz = { q: string; options: string[]; answer: number }[];

export default function CoursePlayer() {
  const { id } = useParams<{ id: string }>();
  const search = useSearch();
  const me = useMe();
  const fromOnboarding = new URLSearchParams(search).get("from") === "onboarding" || (me.onboardingLocked && me.perms.training === "none");
  return (
    <div>
      <div className="sticky top-14 z-10 mb-4 -mx-1 rounded-b-[12px] border-b border-line bg-paper px-1 py-2 lg:top-0">
        <Link href={fromOnboarding ? "/onboarding" : "/training"} className="inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-line bg-card px-3 text-[13px] font-semibold text-ink transition hover:border-gold">
          <ArrowLeft className="size-4" aria-hidden="true" /> {fromOnboarding ? "Back to My Journey" : "Back to Training Academy"}
        </Link>
      </div>
      <CourseContent key={`${id}:${fromOnboarding}`} id={id} fromOnboarding={fromOnboarding} />
    </div>
  );
}

function CourseContent({ id, fromOnboarding }: { id: string; fromOnboarding: boolean }) {
  const q = useCourse(Number(id), fromOnboarding);
  const [file, setFile] = useState<CourseDocument | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [editing, setEditing] = useState<Mod | "new" | null>(null);

  const mods = useMemo(() => q.data?.modules ?? [], [q.data]);
  useEffect(() => {
    if (activeId == null && mods.length) setActiveId((mods.find((m) => !m.completed) ?? mods[0]).id);
  }, [mods, activeId]);

  if (q.isLoading) return <Loading />;
  if (q.error) return errCode(q.error) === "FORBIDDEN" ? <Locked reason="permission" /> : <ErrorNote error={q.error} />;
  if (!q.data) return null;
  const c = q.data;
  const done = mods.filter((m) => m.completed).length;
  const idx = mods.findIndex((m) => m.id === activeId);
  const active = mods[idx];
  const allDone = mods.length > 0 && done === mods.length;

  return (
    <div>
      <Reveal>
        <div className="relative mb-6 overflow-hidden rounded-[18px] bg-ink p-6 text-[#f3ebdf] md:p-8">
          <div className="absolute -top-16 -right-16 size-56 rounded-full opacity-30 blur-2xl" style={{ background: c.color }} />
          <div className="relative">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="eyebrow !text-gold">{c.category}</span>
              {c.required && <Pill tone="red">Required</Pill>}
            </div>
            <h1 className="font-display text-[34px] leading-tight font-semibold md:text-[42px]">{c.title}</h1>
            {c.description && <p className="mt-2 max-w-2xl text-[13.5px] text-[#f3ebdf]/70">{c.description}</p>}
            <div className="mt-5 flex max-w-md items-center gap-3">
              <Progress value={mods.length ? (done / mods.length) * 100 : 0} color="var(--gold)" className="bg-white/10" />
              <span className="tnum shrink-0 text-[12px] text-[#f3ebdf]/70">{done}/{mods.length}</span>
            </div>
          </div>
        </div>
      </Reveal>

      <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
        <Reveal i={1}>
          <Card className="p-2">
            {mods.map((m, i) => (
              <button
                key={m.id}
                onClick={() => setActiveId(m.id)}
                className={cn("flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left transition", m.id === activeId ? "bg-paper-2" : "hover:bg-paper-2/60")}
              >
                <span className={cn("grid size-7 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold", m.completed ? "bg-jade text-white" : m.id === activeId ? "bg-cinnabar text-white" : "bg-paper-2 text-mute")}>
                  {m.completed ? <Check className="size-3.5" /> : i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{m.title}</span>
                  {m.quiz?.length ? <span className="text-[11px] text-mute">Quiz · {m.quiz.length} questions{m.score != null ? ` · ${m.score}%` : ""}</span> : null}
                </span>
              </button>
            ))}
            {c.canEdit && (
              <button onClick={() => setEditing("new")} className="mt-1 flex w-full items-center gap-2 rounded-[10px] border border-dashed border-line px-3 py-2.5 text-[12.5px] text-mute hover:border-gold hover:text-ink">
                <Plus className="size-4" /> Add module
              </button>
            )}
          </Card>
        </Reveal>

        <Reveal i={2} className="min-w-0">
          {allDone && (
            <div className="mb-4 flex items-center gap-3 rounded-[14px] border border-jade/30 bg-jade-soft px-4 py-3 text-[13px] text-jade">
              <Trophy className="size-5" /> Course complete — nicely done.
              {fromOnboarding && <Link href="/onboarding" className="ml-auto font-semibold underline">Back to onboarding</Link>}
            </div>
          )}
          {active ? (
            <Card className="p-5 md:p-7">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <div className="eyebrow mb-1">Module {idx + 1} of {mods.length}</div>
                  <h2 className="font-display text-[28px] leading-tight font-semibold">{active.title}</h2>
                </div>
                {c.canEdit && <Button size="sm" variant="secondary" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(active)}>Edit</Button>}
              </div>
              {active.pdf && <div className="mb-5"><CoursePdf pdf={active.pdf} onOpen={setFile} /></div>}
              {active.videoUrl && <div className="mb-5"><CourseResource key={active.id} url={active.videoUrl} onOpen={setFile} /></div>}
              {active.content && <>
                <Prose text={active.content} onOpenCourseDocument={setFile} />
                <CourseTextPreviews key={active.id} text={active.content} resourceUrl={active.videoUrl} onOpen={setFile} />
              </>}
              <ModuleAction key={`${active.id}:${c.retryAttempt}`} mod={active} retryAttempt={c.retryAttempt} onNext={() => mods[idx + 1] && setActiveId(mods[idx + 1].id)} hasNext={!!mods[idx + 1]} />
            </Card>
          ) : (
            <Card className="p-10 text-center text-[13px] text-mute">{c.canEdit ? "Add the first module to get started." : "This course has no modules yet."}</Card>
          )}
        </Reveal>
      </div>
      {file && <CourseDocumentViewer file={file} onClose={() => setFile(null)} />}
      {editing && <ModuleEditor courseId={c.id} mod={editing === "new" ? null : editing} nextOrder={mods.length} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ModuleAction({ mod, onNext, hasNext, retryAttempt }: { mod: Mod; onNext: () => void; hasNext: boolean; retryAttempt: string | null }) {
  const complete = useCompleteModule();
  const [answers, setAnswers] = useState<number[]>([]);
  const [result, setResult] = useState<{ passed: boolean; score: number | null; correct: number[] | null } | null>(null);
  const quiz = mod.quiz ?? [];

  const submit = () =>
    complete.mutate(
      { moduleId: mod.id, retryAttempt: retryAttempt ?? undefined, answers: quiz.length ? answers : undefined },
      { onSuccess: (r) => { setResult(r); if (r.passed && !quiz.length && hasNext) onNext(); } },
    );

  return (
    <div className="mt-6 border-t border-line pt-5">
      {quiz.length > 0 && (
        <div className="mb-5 space-y-5">
          <div className="eyebrow">Check your knowledge · pass mark 80%</div>
          {quiz.map((qq, qi) => (
            <div key={qi}>
              <div className="mb-2 text-[14px] font-medium">{qi + 1}. {qq.q}</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {qq.options.map((o, oi) => {
                  const picked = answers[qi] === oi;
                  const wrong = result && !result.passed && result.correct && picked && result.correct[qi] !== oi;
                  return (
                    <button
                      key={oi}
                      onClick={() => { const a = [...answers]; a[qi] = oi; setAnswers(a); setResult(null); }}
                      className={cn(
                        "rounded-[10px] border px-3 py-2.5 text-left text-[13px] transition",
                        wrong ? "border-cinnabar bg-cinnabar-soft" : picked ? "border-ink bg-paper-2 font-medium" : "border-line hover:border-ink/40",
                      )}
                    >
                      {o}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      {result && !result.passed && (
        <div className="mb-4 flex items-center gap-2 rounded-[10px] bg-cinnabar-soft px-3 py-2.5 text-[13px] text-cinnabar">
          <XCircle className="size-4" /> You scored {result.score}% — you need 80% to pass. Review and try again.
        </div>
      )}
      {result?.passed && quiz.length > 0 && (
        <div className="mb-4 flex items-center gap-2 rounded-[10px] bg-jade-soft px-3 py-2.5 text-[13px] text-jade">
          <CheckCircle2 className="size-4" /> Passed with {result.score}%.
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {mod.completed && !result ? (
          <Pill tone="jade"><Check className="size-3" /> Completed{mod.score != null ? ` · ${mod.score}%` : ""}</Pill>
        ) : null}
        {(!mod.completed || quiz.length > 0) && !result?.passed && (
          <Button
            variant={quiz.length ? "ink" : "jade"}
            loading={complete.isPending}
            disabled={quiz.length > 0 && answers.filter((a) => a != null).length < quiz.length}
            onClick={submit}
            icon={quiz.length ? undefined : <Check className="size-4" />}
          >
            {quiz.length ? (mod.completed ? "Retake quiz" : "Submit answers") : "Mark module complete"}
          </Button>
        )}
        {hasNext && (mod.completed || result?.passed) && (
          <Button variant="secondary" onClick={onNext}>Next module <ChevronRight className="size-4" /></Button>
        )}
        {quiz.length > 0 && answers.filter((a) => a != null).length < quiz.length && (
          <span className="flex items-center gap-1 text-[12px] text-mute"><Lock className="size-3" /> Answer every question</span>
        )}
      </div>
    </div>
  );
}

function ModuleEditor({ courseId, mod, nextOrder, onClose }: { courseId: number; mod: Mod | null; nextOrder: number; onClose: () => void }) {
  const save = useSaveModule();
  const del = useDeleteModule();
  const [title, setTitle] = useState(mod?.title ?? "");
  const [content, setContent] = useState(mod?.content ?? "");
  const [videoUrl, setVideoUrl] = useState(mod?.videoUrl ?? "");
  const [pdfMode, setPdfMode] = useState<"keep" | "upload" | "drive" | "remove">("keep");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfUrl, setPdfUrl] = useState("");
  const [pdfError, setPdfError] = useState("");
  const pdfChange = pdfMode === "upload" && pdfFile ? { kind: "upload" as const, file: pdfFile }
    : pdfMode === "drive" ? { kind: "drive" as const, url: pdfUrl.trim() }
      : pdfMode === "remove" ? { kind: "remove" as const } : undefined;
  const changeMode = (mode: typeof pdfMode) => { setPdfMode(mode); setPdfFile(null); setPdfError(""); save.reset(); };
  const busy = save.isPending || del.isPending;
  const [quiz, setQuiz] = useState<Quiz>(mod?.quiz?.map((x) => ({ ...x, answer: Math.max(0, x.answer) })) ?? []);
  const upd = (i: number, patch: Partial<Quiz[number]>) => setQuiz((qz) => qz.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <Modal
      open
      wide
      onClose={busy ? () => {} : onClose}
      eyebrow="Module"
      title={mod ? "Edit module" : "New module"}
      footer={
        <>
          {mod && (
            <Button variant="danger" className="mr-auto" disabled={save.isPending} loading={del.isPending} icon={<Trash2 className="size-4" />} onClick={() => del.mutate({ id: mod.id }, { onSuccess: onClose })}>
              Delete
            </Button>
          )}
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button
            loading={save.isPending}
            disabled={busy || !title || (pdfMode === "upload" && (!pdfFile || !!pdfError)) || (pdfMode === "drive" && !pdfUrl.trim()) || quiz.some((x) => !x.q || x.options.filter(Boolean).length < 2)}
            onClick={() =>
              save.mutate(
                { id: mod?.id, courseId, sortOrder: mod?.sortOrder ?? nextOrder, title, content, videoUrl: videoUrl.trim() || null, pdfChange, quiz: quiz.map((x) => ({ ...x, options: x.options.filter(Boolean) })) },
                { onSuccess: onClose },
              )
            }
          >
            Save module
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Video or file link" hint="Videos play in the module. Drive and PDF links get a preview when the source allows it. For a PDF that never asks staff to sign into Google, attach a copy below."><Input value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="https://" /></Field>
        <fieldset disabled={busy} className="space-y-3 rounded-[12px] border border-line bg-paper/60 p-3">
          <legend className="px-1 text-[13px] font-semibold">Course PDF</legend>
          <p className="text-[12px] text-mute">Staff with course access can open this copy without Google sign-in. Attaching a copy doesn’t change the original file’s sharing settings.</p>
          {mod?.pdf && <p className="break-words text-[13px] font-medium">{pdfMode === "remove" ? "Will remove: " : pdfMode === "keep" ? "Attached: " : "Will replace: "}{mod.pdf.name}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={pdfMode === "drive" ? "ink" : "secondary"} aria-pressed={pdfMode === "drive"} onClick={() => {
              if (!pdfUrl && /https:\/\/drive\.google\.com\//i.test(videoUrl.trim())) setPdfUrl(videoUrl.trim());
              changeMode("drive");
            }}>Import PDF from Drive</Button>
            <Button size="sm" variant={pdfMode === "upload" ? "ink" : "secondary"} aria-pressed={pdfMode === "upload"} onClick={() => changeMode("upload")}>Upload PDF</Button>
            {mod?.pdf && pdfMode === "keep" && <Button size="sm" variant="ghost" onClick={() => changeMode("remove")}>Remove PDF</Button>}
            {pdfMode !== "keep" && <Button size="sm" variant="ghost" onClick={() => changeMode("keep")}>Undo PDF change</Button>}
          </div>
          {pdfMode === "drive" && <Field label="Google Drive PDF link" hint="The PDF must allow downloads without Google sign-in. Otherwise, upload a copy you’re allowed to download."><Input type="url" maxLength={2048} value={pdfUrl} onChange={(e) => { setPdfUrl(e.target.value); save.reset(); }} placeholder="https://drive.google.com/file/d/…" /></Field>}
          {pdfMode === "upload" && (
            <Field label="Choose a PDF" hint={pdfFile ? `${pdfFile.name} · Ready to attach` : "PDF only, up to 20 MB."}>
              <Input type="file" accept="application/pdf,.pdf" onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                const error = file && (file.size === 0 || file.size > 20 * 1024 * 1024) ? "Choose a non-empty PDF up to 20 MB." : "";
                setPdfFile(error ? null : file); setPdfError(error); save.reset();
              }} />
            </Field>
          )}
          {pdfError && <p role="alert" className="text-[12px] text-cinnabar">{pdfError}</p>}
          {(pdfMode === "drive" || pdfMode === "upload") && <p className="text-[12px] text-mute">The PDF will be attached when you save the module.</p>}
          {save.error && <div role="alert" className="rounded-lg bg-cinnabar-soft p-2 text-[13px] text-cinnabar">{save.error.message}</div>}
        </fieldset>
        <Field label="Content" hint="Blank line = new paragraph. Start lines with “- ” for bullets. Paste web links to make them clickable."><Textarea value={content} onChange={(e) => setContent(e.target.value)} className="min-h-[160px]" /></Field>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[12px] font-medium text-ink/80">Quiz questions</span>
            <Button size="sm" variant="secondary" icon={<Plus className="size-3.5" />} onClick={() => setQuiz([...quiz, { q: "", options: ["", "", ""], answer: 0 }])}>Add question</Button>
          </div>
          {quiz.length === 0 && <p className="text-[12px] text-mute">No quiz — learners just mark this module complete.</p>}
          <div className="space-y-3">
            {quiz.map((x, i) => (
              <div key={i} className="rounded-[12px] border border-line bg-paper/60 p-3">
                <div className="mb-2 flex gap-2">
                  <Input value={x.q} onChange={(e) => upd(i, { q: e.target.value })} placeholder={`Question ${i + 1}`} />
                  <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={() => setQuiz(quiz.filter((_, j) => j !== i))} aria-label="Remove question" />
                </div>
                <div className="space-y-1.5">
                  {x.options.map((o, oi) => (
                    <div key={oi} className="flex items-center gap-2">
                      <input type="radio" checked={x.answer === oi} onChange={() => upd(i, { answer: oi })} className="accent-[var(--jade)]" aria-label="Correct answer" />
                      <Input value={o} onChange={(e) => upd(i, { options: x.options.map((y, k) => (k === oi ? e.target.value : y)) })} placeholder={`Option ${oi + 1}`} className="h-8" />
                    </div>
                  ))}
                  <button className="text-[12px] text-mute hover:text-ink" onClick={() => upd(i, { options: [...x.options, ""] })}>+ option</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
