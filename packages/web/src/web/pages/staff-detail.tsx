import { useState } from "react";
import { Link, useParams } from "wouter";
import { ArrowLeft, Check, GraduationCap, Mail, Pencil, Route as RouteIcon } from "lucide-react";
import { useStaffMember, useUpdateProfile } from "@/queries/staff";
import { useVenue } from "@/lib/venue";
import { useCan } from "@/lib/me";
import { aud, daysUntil, shortDate } from "@/lib/format";
import { Avatar, Button, Card, CardHeader, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Progress, Reveal, Select } from "@/components/ui/kit";

type Member = NonNullable<ReturnType<typeof useStaffMember>["data"]>;

export default function StaffDetail() {
  const params = useParams<{ id: string }>();
  const id = params.id ?? "me";
  const q = useStaffMember(id);
  const can = useCan();
  const { venues } = useVenue();
  const [edit, setEdit] = useState(false);

  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorNote error={q.error} />;
  const m = q.data;
  const done = m.completedCourses.length + m.completedJourneys.length;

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
              </div>
              <div className="text-[11.5px] text-[#c9bcaa]">completed</div>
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
            <CardHeader eyebrow="Progression" title="Completed courses and journeys" />
            <div className="space-y-5 px-5 pb-5">
              <CompletionList title="Courses" icon={GraduationCap} items={m.completedCourses.map((c) => ({ ...c, date: c.completedAt, status: "Completed" }))} empty="No completed courses yet" />
              <CompletionList title="Journeys" icon={RouteIcon} items={m.completedJourneys.map((j) => ({ ...j, date: j.approvedAt, status: "Approved", detail: j.stage > 0 ? `Stage ${j.stage}` : undefined }))} empty="No approved journeys yet" />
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
      {edit && <ProfileModal m={m} onClose={() => setEdit(false)} />}
    </div>
  );
}

function CompletionList({ title, icon: Icon, items, empty }: { title: string; icon: typeof GraduationCap; items: { id: number; title: string; date: Date | string | null; status: string; detail?: string }[]; empty: string }) {
  return <section>
    <h2 className="eyebrow flex items-center gap-2"><Icon className="size-4 text-gold" />{title}<span className="h-px flex-1 bg-line" /></h2>
    {items.length === 0 ? <p className="py-3 text-[13px] text-mute">{empty}</p> : <ul className="divide-y divide-line/70">
      {items.map((item) => <li key={item.id} className="flex items-center gap-3 py-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-jade/10 text-jade"><Check className="size-4" /></span>
        <div className="min-w-0 flex-1"><div className="break-words text-[13.5px] font-semibold">{item.title}</div>
          {(item.detail || item.date) && <div className="text-[12px] text-mute">{[item.detail, item.date ? shortDate(item.date) : null].filter(Boolean).join(" · ")}</div>}
        </div>
        <Pill tone="jade">{item.status}</Pill>
      </li>)}
    </ul>}
  </section>;
}

function ProfileModal({ m, onClose }: { m: Member; onClose: () => void }) {
  const save = useUpdateProfile();
  const can = useCan();
  const [f, setF] = useState({ position: m.position, department: m.department, employmentType: m.employmentType, hourlyRate: m.hourlyRate ?? "" });
  return (
    <Modal
      open
      onClose={onClose}
      title="Edit profile"
      eyebrow={m.name}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={() => save.mutate({ id: m.id, ...f, hourlyRate: can("wages", "edit") ? (f.hourlyRate === "" ? null : f.hourlyRate) : undefined }, { onSuccess: onClose })}>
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
          <Field label="Hourly rate (AUD)"><Input type="number" min={0} step="0.01" value={f.hourlyRate} onChange={(e) => setF({ ...f, hourlyRate: e.target.value === "" ? "" : Number(e.target.value) })} /></Field>
        )}
      </div>
    </Modal>
  );
}
