import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { motion } from "motion/react";
import { Check, Lock, FileText, PlayCircle, GraduationCap, HelpCircle, PenLine, RotateCcw, Hourglass, PartyPopper, Flag } from "lucide-react";
import { useMyJourney, useCompleteStep } from "@/queries/onboarding";
import { useMe } from "@/lib/me";
import { useMediaQuery } from "@/hooks/use-media";
import { shortDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { NotificationsNudge } from "@/components/notifications";
import { Button, Card, Empty, ErrorNote, Input, Loading, Modal, PageHeader, Pill, Progress, Reveal } from "@/components/ui/kit";
import { JourneyResources, ResourceFile } from "@/components/journey-resources";
import { Prose, VideoEmbed } from "@/components/media";

type J = NonNullable<NonNullable<ReturnType<typeof useMyJourney>["data"]>>;
type Step = J["steps"][number];

const TYPE = {
  document: { icon: FileText, label: "Read" },
  video: { icon: PlayCircle, label: "Watch" },
  course: { icon: GraduationCap, label: "Course" },
  quiz: { icon: HelpCircle, label: "Quiz" },
  acknowledge: { icon: PenLine, label: "Sign" },
} as Record<string, { icon: typeof FileText; label: string }>;

export default function MyOnboarding() {
  const me = useMe();
  const q = useMyJourney();
  if (q.isLoading) return <Loading label="Loading your path…" />;
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) {
    return (
      <div>
        <PageHeader eyebrow="Group Dashboard" title="My Journey" />
        <Card><Empty title="No journey assigned yet" body={`${me.name.split(" ")[0]}, your current journey will appear here when a manager or admin assigns one.`} /></Card>
      </div>
    );
  }
  return <Journey key={`${q.data.journey?.id}:${q.data.startedAt?.getTime() ?? 0}`} j={q.data} />;
}

function Journey({ j }: { j: J }) {
  const lg = useMediaQuery("(min-width: 1024px)");
  const steps = j.steps;
  const done = steps.filter((s) => s.status === "done").length;
  const currentIdx = steps.findIndex((s) => s.status !== "done");
  const [sel, setSel] = useState<number | null>(null);
  const selected = steps.find((s) => s.id === sel) ?? null;

  useEffect(() => {
    if (lg && sel == null && steps.length) setSel(steps[currentIdx >= 0 ? currentIdx : 0].id);
  }, [lg, sel, steps, currentIdx]);

  const isOpen = (i: number) => steps[i].status !== "todo" || i <= currentIdx || currentIdx < 0 || steps.slice(0, i).every((s) => s.status === "done" || !s.required);

  return (
    <div>
      <PageHeader
        eyebrow={`My Journey · Stage ${j.stageOrder}${j.isOnboarding ? " · Onboarding" : ""}`}
        title={j.journey?.name ?? "My Journey"}
        subtitle={j.journey?.description ?? undefined}
        actions={
          <div className="flex items-center gap-3">
            <div className="w-40">
              <div className="mb-1 flex justify-between text-[11.5px] text-mute">
                <span>Progress</span>
                <span className="tnum font-medium text-ink">
                  {done}/{steps.length}
                </span>
              </div>
              <Progress value={steps.length ? (done / steps.length) * 100 : 0} />
            </div>
          </div>
        }
      />
      <StatusBanner j={j} />
      <NotificationsNudge />
      <div className="grid gap-6 lg:grid-cols-[minmax(320px,440px)_1fr]">
        <Reveal>
          <Card className="paper-texture overflow-hidden p-4 sm:p-6">
            <Path steps={steps} currentIdx={currentIdx} selected={sel} isOpen={isOpen} onSelect={setSel} finished={j.status === "approved"} />
          </Card>
        </Reveal>
        {lg ? (
          <div className="sticky top-6 self-start">
            {selected ? <StepViewer key={selected.id} step={selected} stageStartedAt={j.startedAt?.getTime() ?? null} locked={j.status === "approved"} onDone={() => {
              const next = steps.find((s, i) => s.id !== selected.id && s.status !== "done" && i > steps.indexOf(selected));
              if (next) setSel(next.id);
            }} /> : <Card><Empty title="Pick a step" /></Card>}
          </div>
        ) : (
          <Modal open={!!selected} onClose={() => setSel(null)} title={selected?.title ?? ""} eyebrow={selected ? TYPE[selected.type]?.label : ""} wide>
            {selected && <StepBody key={selected.id} step={selected} stageStartedAt={j.startedAt?.getTime() ?? null} locked={j.status === "approved"} onDone={() => setSel(null)} />}
          </Modal>
        )}
      </div>
    </div>
  );
}

function StatusBanner({ j }: { j: J }) {
  const me = useMe();
  const returned = j.steps.filter((s) => s.status === "returned");
  if (j.status === "approved")
    return (
      <Reveal className="mb-5">
        <div className="ink-panel flex items-center gap-4 rounded-[14px] px-5 py-4">
          <PartyPopper className="size-6 text-gold" />
          <div>
            <div className="font-display text-[22px] font-semibold text-white">Journey approved</div>
            <div className="text-[12.5px] text-[#c9bcaa]">
              Signed off{j.approver ? ` by ${j.approver}` : ""}{j.approvedAt ? ` on ${shortDate(j.approvedAt)}` : ""}. Your manager or admin will assign your next stage when it’s ready.
            </div>
          </div>
        </div>
      </Reveal>
    );
  if (j.status === "awaiting_approval")
    return (
      <Reveal className="mb-5">
        <div className="flex items-center gap-4 rounded-[14px] border border-gold/40 bg-gold-soft/70 px-5 py-4">
          <Hourglass className="size-6 text-[#7d5f26]" />
          <div>
            <div className="font-display text-[22px] font-semibold">Required steps complete — awaiting approval</div>
            <div className="text-[12.5px] text-[#7d5f26]">{me.onboardingLocked ? "Your onboarding is ready for review. App access unlocks after sign-off." : "Your journey is ready for review. You can keep using the app while you wait."}</div>
          </div>
        </div>
      </Reveal>
    );
  if (returned.length)
    return (
      <Reveal className="mb-5">
        <div className="flex items-center gap-4 rounded-[14px] border border-cinnabar/30 bg-cinnabar-soft/60 px-5 py-4">
          <RotateCcw className="size-6 text-cinnabar" />
          <div>
            <div className="font-display text-[22px] font-semibold">Your manager sent {returned.length === 1 ? "a step" : `${returned.length} steps`} back</div>
            <div className="text-[12.5px] text-cinnabar">Open the highlighted step to see their note, then complete it again.</div>
          </div>
        </div>
      </Reveal>
    );
  return null;
}

/* ───────── Winding path ───────── */
const ROW = 118;
const XS = [38, 72, 38, 18];

function Path({ steps, currentIdx, selected, isOpen, onSelect, finished }: { steps: Step[]; currentIdx: number; selected: number | null; isOpen: (i: number) => boolean; onSelect: (id: number) => void; finished: boolean }) {
  const pts = useMemo(() => [...steps.map((_, i) => ({ x: XS[i % 4], y: 60 + i * ROW })), { x: XS[steps.length % 4], y: 60 + steps.length * ROW }], [steps]);
  const h = pts[pts.length - 1].y + 70;
  const d = pts.reduce((acc, p, i) => {
    if (i === 0) return `M ${p.x} ${p.y}`;
    const prev = pts[i - 1];
    const my = (prev.y + p.y) / 2;
    return `${acc} C ${prev.x} ${my}, ${p.x} ${my}, ${p.x} ${p.y}`;
  }, "");
  const doneCount = currentIdx < 0 ? steps.length : currentIdx;
  const doneLen = doneCount / Math.max(1, steps.length);

  return (
    <div className="relative mx-auto w-full max-w-[380px]" style={{ height: h }}>
      <svg className="absolute inset-0 size-full" viewBox={`0 0 100 ${h}`} preserveAspectRatio="none">
        <path d={d} fill="none" stroke="#E0D5C2" strokeWidth="9" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        <motion.path d={d} fill="none" stroke="#2F6B57" strokeWidth="9" strokeLinecap="round" vectorEffect="non-scaling-stroke" initial={{ pathLength: 0 }} animate={{ pathLength: doneLen }} transition={{ duration: 1.1, ease: "easeOut" }} />
        <path d={d} fill="none" stroke="#FFFCF6" strokeWidth="1.5" strokeDasharray="2 10" strokeLinecap="round" vectorEffect="non-scaling-stroke" opacity="0.8" />
      </svg>
      {steps.map((s, i) => {
        const p = pts[i];
        const open = isOpen(i);
        const isCur = i === currentIdx;
        const Icon = TYPE[s.type]?.icon ?? FileText;
        const status = s.status === "done" ? "done" : s.status === "returned" ? "returned" : isCur ? "current" : open ? "open" : "locked";
        const left = p.x > 60;
        return (
          <motion.div key={s.id} className="absolute" style={{ left: `${p.x}%`, top: p.y, transform: "translate(-50%, -50%)" }} initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.08 * i + 0.15, type: "spring", stiffness: 260, damping: 18 }}>
            <button
              aria-label={`Step ${i + 1}: ${s.title}`}
              disabled={!open}
              onClick={() => onSelect(s.id)}
              className={cn(
                "relative grid size-[62px] place-items-center rounded-full border-[3px] shadow-[0_5px_0_rgba(21,17,14,.12)] transition active:translate-y-0.5 disabled:cursor-not-allowed",
                status === "done" && "border-jade bg-jade text-white",
                status === "current" && "pulse-ring border-cinnabar bg-cinnabar text-white",
                status === "returned" && "pulse-ring border-cinnabar bg-card text-cinnabar",
                status === "open" && "border-gold bg-card text-[#7d5f26]",
                status === "locked" && "border-line bg-paper-2 text-mute/60",
                selected === s.id && "ring-4 ring-gold/40",
              )}
            >
              {status === "done" ? <Check className="size-7" strokeWidth={3} /> : status === "locked" ? <Lock className="size-5" /> : status === "returned" ? <RotateCcw className="size-6" /> : <Icon className="size-6" />}
              <span className="absolute -top-1 -right-1 grid size-5 place-items-center rounded-full bg-ink text-[10px] font-semibold text-white">{i + 1}</span>
            </button>
            <div className={cn("pointer-events-none absolute top-1/2 w-max max-w-[120px] -translate-y-1/2 rounded-[8px] bg-paper/85 px-1.5 py-1 backdrop-blur-[1px]", left ? "right-[74px] text-right" : "left-[74px]")}>
              <div className={cn("text-[12.5px] leading-tight font-semibold", status === "locked" ? "text-mute" : "text-ink")}>{s.title}</div>
              <div className="mt-0.5 text-[10.5px] uppercase tracking-wider text-mute">
                {TYPE[s.type]?.label}
                {s.status === "done" && s.score != null ? ` · ${s.score}%` : ""}
              </div>
            </div>
          </motion.div>
        );
      })}
      <motion.div className="absolute" style={{ left: `${pts[steps.length].x}%`, top: pts[steps.length].y, transform: "translate(-50%, -50%)" }} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.08 * steps.length + 0.2 }}>
        <div className={cn("grid size-[70px] place-items-center rounded-full border-[3px] shadow-[0_5px_0_rgba(21,17,14,.12)]", finished ? "border-gold bg-gold text-white" : "border-dashed border-gold bg-gold-soft text-[#7d5f26]")}>
          <Flag className="size-7" />
        </div>
        <div className="mt-2 -ml-6 w-[120px] text-center text-[11.5px] font-semibold">{finished ? "Approved" : "Manager sign-off"}</div>
      </motion.div>
    </div>
  );
}

/* ───────── Step viewer ───────── */
function StepViewer({ step, onDone, locked, stageStartedAt }: { step: Step; stageStartedAt: number | null; onDone: () => void; locked: boolean }) {
  const T = TYPE[step.type] ?? TYPE.document;
  return (
    <Reveal>
      <Card className="overflow-hidden">
        <div className="flex items-center gap-3 border-b border-line px-6 py-4">
          <span className="grid size-10 place-items-center rounded-full bg-paper-2 text-gold">
            <T.icon className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="eyebrow">{T.label}{step.required ? "" : " · optional"}</div>
            <h2 className="font-display text-[26px] leading-tight font-semibold">{step.title}</h2>
          </div>
          {step.status === "done" && <Pill tone="jade"><Check className="size-3" /> Done</Pill>}
          {step.status === "returned" && <Pill tone="red">Sent back</Pill>}
        </div>
        <div className="scroll-thin max-h-[calc(100vh-220px)] overflow-y-auto px-6 py-5">
          <StepBody step={step} stageStartedAt={stageStartedAt} onDone={onDone} locked={locked} />
        </div>
      </Card>
    </Reveal>
  );
}

function StepBody({ step, onDone, locked, stageStartedAt }: { step: Step; stageStartedAt: number | null; onDone: () => void; locked: boolean }) {
  const complete = useCompleteStep();
  const [answers, setAnswers] = useState<number[][]>(() => (step.quiz ?? []).map(() => []));
  const [result, setResult] = useState<{ passed: boolean; score: number | null; passMark: number } | null>(null);
  const [agree, setAgree] = useState(false);
  const [sig, setSig] = useState(step.signature ?? "");
  const isDone = step.status === "done";

  const finish = (extra: { answers?: number[][]; signature?: string } = {}) =>
    complete.mutate(
      { stepId: step.id, stageStartedAt, ...extra },
      {
        onSuccess: (r) => {
          setResult(r);
          if (r.passed) setTimeout(onDone, 700);
        },
      },
    );

  const stepVideo = step.type === "video" ? step.links.find((r) => "kind" in r && r.purpose === "step-video") : undefined;
  return (
    <div className="space-y-5">
      {step.status === "returned" && step.reviewerNote && (
        <div className="rounded-[10px] border border-cinnabar/30 bg-cinnabar-soft/60 px-4 py-3 text-[13px]">
          <div className="eyebrow mb-1 text-cinnabar">Note from your manager</div>
          {step.reviewerNote}
        </div>
      )}
      {step.type === "video" && step.videoUrl && <VideoEmbed url={step.videoUrl} />}
      {stepVideo && "kind" in stepVideo && <ResourceFile key={stepVideo.id} file={stepVideo} stepId={step.id} primary />}
      {step.body && <Prose text={step.body} />}
      <JourneyResources stepId={step.id} resources={step.links.filter((r) => r !== stepVideo)} precedingVideos={Number(step.type === "video" && !!step.videoUrl) + Number(!!stepVideo)} />

      {step.type === "course" && (
        <div className="rounded-[12px] border border-line bg-paper-2/50 p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="eyebrow">Course</div>
              <div className="font-display text-[20px] font-semibold">{step.courseTitle ?? "Training course"}</div>
            </div>
            {step.courseProgress && (
              <span className="tnum text-[13px] font-medium">
                {step.courseProgress.done}/{step.courseProgress.total} modules
              </span>
            )}
          </div>
          {step.courseProgress && <Progress className="mt-3" value={step.courseProgress.total ? (step.courseProgress.done / step.courseProgress.total) * 100 : 0} />}
          {step.courseId && (
            <Link href={`/training/${step.courseId}?from=onboarding`} className="mt-4 inline-flex h-9 items-center gap-2 rounded-[10px] bg-ink px-4 text-[13px] font-medium text-[#f3ebdf] hover:bg-ink-2">
              <GraduationCap className="size-4" /> {isDone ? "Review course" : step.courseProgress?.done ? "Continue course" : "Start course"}
            </Link>
          )}
          <p className="mt-3 text-[11.5px] text-mute">This step ticks off automatically once every module is complete.</p>
        </div>
      )}

      {step.type === "quiz" && (
        <div className="space-y-4">
          {(step.quiz ?? []).map((qq, qi) => (
            <div key={qi} className="rounded-[12px] border border-line p-4">
              <div className="mb-2.5 text-[13.5px] font-medium">
                {qi + 1}. {qq.q}
              </div>
              <p className="mb-2 text-[12px] text-mute">{qq.multiple ? "Select all correct options." : "Select one option."}</p>
              <div className="grid gap-2">
                {qq.options.map((o, oi) => (
                  <button
                    key={oi}
                    disabled={isDone || locked}
                    aria-pressed={answers[qi]?.includes(oi) ?? false}
                    onClick={() => setAnswers((a) => (step.quiz ?? []).map((_, k) => {
                      const chosen = a[k] ?? [];
                      return k !== qi ? chosen : !qq.multiple ? [oi] : chosen.includes(oi) ? chosen.filter((i) => i !== oi) : [...chosen, oi];
                    }))}
                    className={cn("rounded-[9px] border px-3 py-2 text-left text-[13px] transition disabled:cursor-default", answers[qi]?.includes(oi) ? "border-ink bg-ink text-white" : "border-line bg-white/60 hover:border-ink/40")}
                  >
                    {o}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {result && !result.passed && (
            <div className="rounded-[10px] bg-amber-soft px-4 py-3 text-[13px] text-[#8f5f0c]">
              You scored {result.score}% — you need {result.passMark}% to pass. Have another go.
            </div>
          )}
          {isDone && step.score != null && <Pill tone="jade">Passed with {step.score}%</Pill>}
        </div>
      )}

      {step.type === "acknowledge" && !isDone && !locked && (
        <div className="space-y-3 rounded-[12px] border border-line bg-paper-2/40 p-4">
          <label className="flex items-start gap-3 text-[13px]">
            <input type="checkbox" aria-label="I agree" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 size-4 accent-[#D7261E]" />
            I have read and understood this, and I agree to follow it.
          </label>
          <div>
            <div className="mb-1.5 text-[12px] font-medium text-ink/80">Type your full name to sign</div>
            <Input value={sig} onChange={(e) => setSig(e.target.value)} placeholder="Full name" className="h-11 font-display text-[20px] italic" />
          </div>
        </div>
      )}
      {step.type === "acknowledge" && isDone && step.signature && (
        <div className="rounded-[12px] border border-line bg-paper-2/40 p-4">
          <div className="eyebrow">Signed</div>
          <div className="font-display text-[26px] italic">{step.signature}</div>
          <div className="text-[11.5px] text-mute">{shortDate(step.completedAt)}</div>
        </div>
      )}

      {!locked && !isDone && step.type !== "course" && (
        <div className="flex justify-end border-t border-line pt-4">
          {step.type === "quiz" ? (
            <Button loading={complete.isPending} disabled={(step.quiz ?? []).some((_, qi) => !answers[qi]?.length)} onClick={() => finish({ answers })}>
              Submit answers
            </Button>
          ) : step.type === "acknowledge" ? (
            <Button loading={complete.isPending} disabled={!agree || sig.trim().length < 3} icon={<PenLine className="size-4" />} onClick={() => finish({ signature: sig })}>
              Sign & complete
            </Button>
          ) : (
            <Button loading={complete.isPending} icon={<Check className="size-4" />} onClick={() => finish()}>
              {step.type === "video" ? "I've watched this" : "I've read this"}
            </Button>
          )}
        </div>
      )}
      {complete.error && <ErrorNote error={complete.error} />}
    </div>
  );
}
