import { useState } from "react";
import { Link, useParams } from "wouter";
import { motion } from "motion/react";
import { ArrowLeft, Check, Mail, Pencil, Route as RouteIcon } from "lucide-react";
import { useStaffMember, useUpdateMilestone, useUpdateProfile } from "@/queries/staff";
import { useVenue } from "@/lib/venue";
import { useCan } from "@/lib/me";
import { iconFor } from "@/lib/icons";
import { aud, daysUntil, shortDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Avatar, Button, Card, CardHeader, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Progress, Reveal, Select, Textarea } from "@/components/ui/kit";

type Member = NonNullable<ReturnType<typeof useStaffMember>["data"]>;
type MS = Member["milestones"][number];

export default function StaffDetail() {
  const params = useParams<{ id: string }>();
  const id = params.id ?? "me";
  const q = useStaffMember(id);
  const can = useCan();
  const { venues } = useVenue();
  const [edit, setEdit] = useState(false);
  const [ms, setMs] = useState<MS | null>(null);

  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorNote error={q.error} />;
  const m = q.data;
  const done = m.milestones.filter((x) => x.status === "completed").length;
  const stages = [...new Set(m.milestones.map((x) => x.stage))];

  return (
    <div>
      {can("staff") && !m.isSelf && (
        <Link href="/staff" className="mb-4 inline-flex items-center gap-1.5 text-[12.5px] text-mute hover:text-ink">
          <ArrowLeft className="size-4" /> Team
        </Link>
      )}
      <Reveal>
        <Card className="ink-panel mb-5 overflow-hidden border-0 p-6 sm:p-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <Avatar name={m.name} color={m.avatarColor} size={72} className="ring-4 ring-white/10" />
            <div className="min-w-0 flex-1">
              <div className="text-[10.5px] font-semibold uppercase tracking-[.2em] text-gold">{m.isSelf ? "My progress" : m.department}</div>
              <h1 className="font-display text-[38px] leading-tight font-semibold text-white">{m.name}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-[#c9bcaa]">
                <span>
                  {m.position} · {m.employmentType}
                </span>
                {m.email && <span className="flex items-center gap-1"><Mail className="size-3.5" /> {m.email}</span>}
                {m.hourlyRate != null && <span>{aud(m.hourlyRate, 2)}/h</span>}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {m.venueIds.map((v) => (
                  <span key={v} className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] text-white">
                    {venues.find((x) => x.id === v)?.shortName ?? "Venue"}
                  </span>
                ))}
              </div>
            </div>
            <div className="text-right">
              <div className="font-display text-[52px] leading-none font-semibold text-white">
                {done}
                <span className="text-[26px] text-[#a89b8a]">/{m.milestones.length}</span>
              </div>
              <div className="text-[11.5px] text-[#c9bcaa]">milestones</div>
              {m.canEdit && (
                <Button size="sm" variant="ghost" className="mt-3 text-[#e8dfd2] hover:bg-white/5" icon={<Pencil className="size-3.5" />} onClick={() => setEdit(true)}>
                  Edit profile
                </Button>
              )}
            </div>
          </div>
        </Card>
      </Reveal>

      <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
        <Reveal i={1}>
          <Card>
            <CardHeader eyebrow="Progress path" title="From first shift to trainer" />
            <div className="px-5 pb-6">
              {stages.map((stage, si) => (
                <div key={stage} className="relative">
                  <div className="mt-4 mb-2 flex items-center gap-3">
                    <span className="eyebrow">{stage}</span>
                    <span className="h-px flex-1 bg-line" />
                  </div>
                  {m.milestones
                    .filter((x) => x.stage === stage)
                    .map((x, i) => {
                      const Icon = iconFor(x.icon);
                      const isDone = x.status === "completed";
                      const inProg = x.status === "in_progress";
                      return (
                        <motion.button
                          key={x.id}
                          initial={{ opacity: 0, scale: 0.96 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ delay: 0.05 * (si * 3 + i) }}
                          disabled={!m.canEdit}
                          onClick={() => setMs(x)}
                          className={cn("group flex w-full items-center gap-4 rounded-[12px] px-2 py-2.5 text-left transition", m.canEdit && "hover:bg-paper-2/60", i % 2 === 1 && "sm:pl-12")}
                        >
                          <span
                            className={cn(
                              "relative grid size-12 shrink-0 place-items-center rounded-full border-2",
                              isDone ? "border-jade bg-jade text-white" : inProg ? "border-cinnabar bg-card text-cinnabar pulse-ring" : "border-line bg-paper-2 text-mute",
                            )}
                          >
                            {isDone ? <Check className="size-5" strokeWidth={3} /> : <Icon className="size-5" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[13.5px] font-medium">{x.title}</span>
                            <span className="block text-[12px] text-mute">{x.description}</span>
                            {inProg && <Progress value={x.progress} className="mt-1.5 max-w-[200px]" color="var(--cinnabar)" />}
                            {x.note && <span className="mt-1 block text-[11.5px] italic text-[#7d5f26]">“{x.note}”</span>}
                          </span>
                          <Pill tone={isDone ? "jade" : inProg ? "red" : "mute"}>{isDone ? "Done" : inProg ? `${x.progress}%` : "Not started"}</Pill>
                        </motion.button>
                      );
                    })}
                </div>
              ))}
            </div>
          </Card>
        </Reveal>

        <div className="space-y-5">
          {m.onboarding && (
            <Reveal i={2}>
              <Card className="p-5">
                <div className="flex items-center gap-2">
                  <RouteIcon className="size-4 text-gold" />
                  <span className="eyebrow">Journey · {m.onboarding.journey}</span>
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <span className="font-display text-[24px] font-semibold">
                    {m.onboarding.done}/{m.onboarding.total} steps
                  </span>
                  <Pill tone={m.onboarding.status === "approved" ? "jade" : m.onboarding.status === "awaiting_approval" ? "gold" : "navy"}>{m.onboarding.status.replace("_", " ")}</Pill>
                </div>
                <Progress className="mt-2" value={m.onboarding.total ? (m.onboarding.done / m.onboarding.total) * 100 : 0} />
              </Card>
            </Reveal>
          )}
          <Reveal i={3}>
            <Card>
              <CardHeader eyebrow="Assigned" title="Training" />
              <div className="px-5 pb-4">
                {m.courses.length === 0 ? (
                  <Empty title="No courses assigned" />
                ) : (
                  m.courses.map((c) => (
                    <div key={c.id} className="border-b border-line/70 py-2.5 last:border-0">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="font-medium">{c.title}</span>
                        <span className="tnum text-mute">
                          {c.done}/{c.total}
                        </span>
                      </div>
                      <Progress className="mt-1.5" value={c.total ? (c.done / c.total) * 100 : 0} color={c.color} />
                      {c.dueDate && <div className="mt-1 text-[11px] text-mute">Due {shortDate(c.dueDate)}</div>}
                    </div>
                  ))
                )}
              </div>
            </Card>
          </Reveal>
          <Reveal i={4}>
            <Card>
              <CardHeader eyebrow="Compliance" title="Certificates" />
              <div className="px-5 pb-4">
                {m.certifications.length === 0 ? (
                  <Empty title="None on file" />
                ) : (
                  m.certifications.map((c) => {
                    const n = c.expiresAt ? daysUntil(c.expiresAt) : null;
                    return (
                      <div key={c.id} className="flex items-center justify-between border-b border-line/70 py-2.5 last:border-0">
                        <div>
                          <div className="text-[13px] font-medium">{c.type}</div>
                          <div className="text-[11.5px] text-mute">{c.number ?? "—"} · expires {shortDate(c.expiresAt)}</div>
                        </div>
                        <Pill tone={n == null ? "jade" : n < 0 ? "red" : n < 30 ? "amber" : "jade"}>{n == null ? "No expiry" : n < 0 ? "Expired" : n < 30 ? `${n}d` : "Valid"}</Pill>
                      </div>
                    );
                  })
                )}
              </div>
            </Card>
          </Reveal>
        </div>
      </div>
      {ms && <MilestoneModal userId={m.id} ms={ms} onClose={() => setMs(null)} />}
      {edit && <ProfileModal m={m} onClose={() => setEdit(false)} />}
    </div>
  );
}

function MilestoneModal({ userId, ms, onClose }: { userId: string; ms: MS; onClose: () => void }) {
  const save = useUpdateMilestone();
  const [status, setStatus] = useState(ms.status as "not_started" | "in_progress" | "completed");
  const [progress, setProgress] = useState(ms.progress || 50);
  const [note, setNote] = useState(ms.note ?? "");
  return (
    <Modal
      open
      onClose={onClose}
      eyebrow={ms.stage}
      title={ms.title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={() => save.mutate({ userId, milestoneId: ms.id, status, progress, note: note || null }, { onSuccess: onClose })}>
            Save
          </Button>
        </>
      }
    >
      <p className="mb-4 text-[13px] text-mute">{ms.description}</p>
      <div className="grid grid-cols-3 gap-2">
        {(["not_started", "in_progress", "completed"] as const).map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={cn("rounded-[10px] border px-3 py-2.5 text-[12.5px] font-medium capitalize", status === s ? "border-ink bg-ink text-white" : "border-line hover:border-ink/40")}>
            {s.replace("_", " ")}
          </button>
        ))}
      </div>
      {status === "in_progress" && (
        <Field label={`Progress · ${progress}%`} className="mt-4">
          <input type="range" aria-label="Progress" min={5} max={95} step={5} value={progress} onChange={(e) => setProgress(Number(e.target.value))} className="w-full accent-[#D7261E]" />
        </Field>
      )}
      <Field label="Sign-off note" className="mt-4">
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Ran section 3 solo on Friday — great with the regulars." />
      </Field>
    </Modal>
  );
}

function ProfileModal({ m, onClose }: { m: Member; onClose: () => void }) {
  const save = useUpdateProfile();
  const can = useCan();
  const [f, setF] = useState({ position: m.position, department: m.department, employmentType: m.employmentType, hourlyRate: m.hourlyRate ?? 0 });
  return (
    <Modal
      open
      onClose={onClose}
      title="Edit profile"
      eyebrow={m.name}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={() => save.mutate({ id: m.id, ...f, hourlyRate: can("wages", "edit") ? f.hourlyRate : null }, { onSuccess: onClose })}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Position"><Input value={f.position} onChange={(e) => setF({ ...f, position: e.target.value })} /></Field>
        <Field label="Department">
          <Select value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })}>
            <option>FOH</option><option>Kitchen</option><option>Management</option>
          </Select>
        </Field>
        <Field label="Employment">
          <Select value={f.employmentType} onChange={(e) => setF({ ...f, employmentType: e.target.value })}>
            <option>Casual</option><option>Part-time</option><option>Full-time</option>
          </Select>
        </Field>
        {can("wages", "edit") && (
          <Field label="Hourly rate (AUD)"><Input type="number" step="0.01" value={f.hourlyRate} onChange={(e) => setF({ ...f, hourlyRate: Number(e.target.value) })} /></Field>
        )}
      </div>
    </Modal>
  );
}
