import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Check, CheckCircle2, ClipboardList, Clock, Minus, Pencil, Plus, Trash2, X } from "lucide-react";
import { useChecklistsToday, useChecklistHistory, useChecklistHistoryDetail, useSaveRun, useSaveChecklist, useRemoveChecklist } from "@/queries/hub";
import { useVenue } from "@/lib/venue";
import { addDays, dayLabel, dateTime, todayISO } from "@/lib/format";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { Button, Card, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Pill, Progress, Reveal, Select, Tabs, Toggle } from "@/components/ui/kit";
import { useMe } from "@/lib/me";
import { ChecklistPhoto, SharedChecklistPhoto, type ProofChange } from "@/components/checklist-photo";
import { VenueTabs } from "@/components/venue-tabs";

type Data = NonNullable<ReturnType<typeof useChecklistsToday>["data"]>;
type CL = Data["items"][number];
type Ans = "yes" | "no" | "na";

export default function Checklists() {
  const { firstVenueId } = useVenue();
  const [date, setDate] = useState(todayISO());
  const q = useChecklistsToday(firstVenueId, date);
  const [tab, setTab] = useState<"today" | "history">("today");
  const [openId, setOpenId] = useState<number | null>(null);
  const [editing, setEditing] = useState<CL | "new" | null>(null);
  const open = q.data?.items.find((c) => c.id === openId) ?? null;

  return (
    <div>
      <PageHeader
        eyebrow="Operations"
        title="Checklists"
        subtitle="Opening, closing and food-safety checks — signed off every shift."
        actions={
          <>
            <VenueTabs />
            {firstVenueId > 0 && q.data?.canCreate && <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>New checklist</Button>}
          </>
        }
      />
      {q.data?.canReview && <Tabs className="mb-4" value={tab} onChange={setTab} items={[{ value: "today", label: "Daily" }, { value: "history", label: "History" }]} />}
      {tab === "history" && q.data?.canReview ? (
        <History key={firstVenueId} venueId={firstVenueId} />
      ) : (
        <>
          <div className="mb-4 flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => setDate(addDays(date, -1))}>‹</Button>
            <div className="min-w-[150px] text-center text-[13.5px] font-medium">{date === todayISO() ? "Today" : dayLabel(date, { weekday: "long", day: "numeric", month: "short" })}</div>
            <Button size="sm" variant="secondary" disabled={date >= todayISO()} onClick={() => setDate(addDays(date, 1))}>›</Button>
          </div>
          {q.isLoading && <Loading />}
          {q.error && <ErrorNote error={q.error} />}
          {q.data && q.data.items.length === 0 && <Card><Empty icon={<ClipboardList className="size-5" />} title="No checklists for this venue" /></Card>}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {q.data?.items.map((c, i) => {
              const answered = c.run ? Object.keys(c.run.answers).length : 0;
              const submitted = c.run?.status === "submitted";
              const issues = c.run ? Object.values(c.run.answers).filter((v) => v === "no").length : 0;
              return (
                <Reveal key={c.id} i={i}>
                  <Card className={cn("flex h-full flex-col p-5", !c.active && "opacity-60")}>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-[12px] text-mute"><Clock className="size-3.5" /> Due {c.dueTime}</span>
                      {submitted ? <Pill tone="jade"><CheckCircle2 className="size-3" /> Signed off</Pill> : answered ? <Pill tone="amber">In progress</Pill> : <Pill>Not started</Pill>}
                    </div>
                    <div className="font-display text-[22px] leading-tight font-semibold">{c.name}</div>
                    <div className="mt-1 text-[12px] text-mute">{c.items.length} checks{!c.venueId ? " · all venues" : ""}{issues ? ` · ${issues} flagged` : ""}</div>
                    <div className="mt-auto pt-4">
                      <Progress value={c.items.length ? (answered / c.items.length) * 100 : 0} color={submitted ? "var(--jade)" : "var(--gold)"} />
                      <div className="mt-3 flex items-center justify-between">
                        <span className="text-[11.5px] text-mute">{submitted && c.run ? `${c.run.by ?? "—"} · ${dateTime(c.run.submittedAt)}` : `${answered}/${c.items.length}`}</span>
                        <div className="flex gap-1">
                          {c.canEditTemplate && <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(c)} aria-label="Edit checklist" />}
                          <Button size="sm" variant={submitted ? "secondary" : "ink"} onClick={() => setOpenId(c.id)}>{submitted ? "View" : answered ? "Continue" : "Start"}</Button>
                        </div>
                      </div>
                    </div>
                  </Card>
                </Reveal>
              );
            })}
          </div>
        </>
      )}
      {open && q.data && <RunModal key={`${firstVenueId}:${open.id}:${date}`} cl={open} date={date} venueId={firstVenueId} canEdit={q.data.canEdit} proofEnabled={q.data.proofEnabled} onClose={() => setOpenId(null)} />}
      {editing && q.data && <EditModal key={`${firstVenueId}:${editing === "new" ? "new" : editing.id}`} cl={editing === "new" ? null : editing} selectedVenueId={firstVenueId} canDesign={q.data.canDesign} onClose={() => setEditing(null)} />}
    </div>
  );
}

function RunModal({ cl, date, venueId, canEdit, proofEnabled, onClose }: { cl: CL; date: string; venueId: number; canEdit: boolean; proofEnabled: boolean; onClose: () => void }) {
  const save = useSaveRun();
  const me = useMe();
  const [answers, setAnswers] = useState<Record<string, Ans>>((cl.run?.answers as Record<string, Ans>) ?? {});
  const [answeredAt, setAnsweredAt] = useState<Record<string, number>>({});
  const [proofs, setProofs] = useState<Record<string, ProofChange>>({});
  const [uploading, setUploading] = useState(0);
  const locked = cl.run?.status === "submitted" && !canEdit;
  const sections = useMemo(() => {
    const m = new Map<string, CL["items"]>();
    cl.items.forEach((i) => m.set(i.section || "General", [...(m.get(i.section || "General") ?? []), i]));
    return [...m.entries()];
  }, [cl.items]);
  const complete = cl.items.every((i) => answers[i.id]);
  const submit = (s: boolean) => {
    if (uploading || save.isPending) return;
    const proofChanges = Object.fromEntries(Object.entries(proofs).map(([id, photo]) => [id, photo?.id ?? null]));
    save.mutate({ checklistId: cl.id, venueId, date, answers, answeredAt, proofChanges, submit: s }, { onSuccess: () => { toast(s ? "Checklist signed off" : "Draft saved"); onClose(); } });
  };

  return (
    <Modal
      open
      wide
      onClose={onClose}
      eyebrow={`${dayLabel(date)} · due ${cl.dueTime}`}
      title={cl.name}
      footer={
        locked ? (
          <Button variant="secondary" onClick={onClose}>Close</Button>
        ) : (
          <>
            <Button variant="secondary" disabled={uploading > 0 || save.isPending} loading={save.isPending && !save.variables?.submit} onClick={() => submit(false)}>Save draft</Button>
            <Button variant="jade" disabled={!complete || uploading > 0 || save.isPending} loading={save.isPending && !!save.variables?.submit} onClick={() => submit(true)} icon={<Check className="size-4" />}>Sign off</Button>
          </>
        )
      }
    >
      <div className="space-y-5">
        <p className="text-[12px] text-mute">{proofEnabled ? "Proof photos are optional. New photos are shared privately with authorised managers for 90 days. Older device-only photos stay on this device." : "Shared photo uploads are unavailable. You can still take or choose a photo, but it stays on this device and won’t be shared."}</p>
        {sections.map(([sec, items]) => (
          <div key={sec}>
            <div className="mb-2 flex items-center gap-3"><span className="eyebrow">{sec}</span><span className="gold-rule" /></div>
            <div className="space-y-1.5">
              {items.map((i) => (
                <div key={i.id} className="rounded-[10px] border border-line bg-white/50">
                  <div className="flex items-center gap-3 px-3 py-2">
                  <span className="flex-1 text-[13px]">{i.text}</span>
                  <div className="flex gap-1">
                    {(["yes", "no", "na"] as Ans[]).map((a) => (
                      <button
                        key={a}
                        disabled={locked || save.isPending}
                        onClick={() => {
                          if (answers[i.id] === a) return;
                          setAnswers((prev) => ({ ...prev, [i.id]: a }));
                          setAnsweredAt((prev) => ({ ...prev, [i.id]: Date.now() }));
                        }}
                        aria-label={a}
                        aria-pressed={answers[i.id] === a}
                        className={cn(
                          "grid size-8 place-items-center rounded-[8px] border text-[11px] font-semibold transition",
                          answers[i.id] === a
                            ? a === "yes" ? "border-jade bg-jade text-white" : a === "no" ? "border-cinnabar bg-cinnabar text-white" : "border-mute bg-mute text-white"
                            : "border-line text-mute hover:border-ink/40",
                        )}
                      >
                        {a === "yes" ? <Check className="size-4" /> : a === "no" ? <X className="size-4" /> : <Minus className="size-4" />}
                      </button>
                    ))}
                  </div>
                  </div>
                  <ChecklistPhoto
                    photoKey={JSON.stringify([me.id, venueId, cl.id, date, i.id])} task={i.text}
                    upload={proofEnabled && !locked ? { checklistId: cl.id, venueId, date, itemId: i.id } : null}
                    saved={cl.run?.photoItems.includes(i.id) ? { runId: cl.run.id, venueId, itemId: i.id } : null}
                    change={Object.hasOwn(proofs, i.id) ? proofs[i.id] : undefined} editable={!locked} disabled={save.isPending}
                    onChange={(photo) => setProofs((prev) => ({ ...prev, [i.id]: photo }))}
                    onBusy={(busy) => setUploading((n) => n + (busy ? 1 : -1))}
                  />
                </div>
              ))}
            </div>
          </div>
        ))}
        {cl.run?.status === "submitted" && <p className="text-[12px] text-mute">Signed off by {cl.run.by ?? "—"} · {dateTime(cl.run.submittedAt)}{canEdit ? " — you can amend as a manager." : ""}</p>}
      </div>
    </Modal>
  );
}

type TaskDraft = { id: string; text: string };
type CategoryDraft = { id: string; label: string; tasks: TaskDraft[] };
const newTask = (text = ""): TaskDraft => ({ id: crypto.randomUUID(), text });
function reordered<T>(rows: T[], index: number, by: number) {
  const next = [...rows];
  const target = index + by;
  if (target >= 0 && target < next.length) [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

function EditModal({ cl, selectedVenueId, canDesign, onClose }: { cl: CL | null; selectedVenueId: number; canDesign: boolean; onClose: () => void }) {
  const { venues } = useVenue();
  const save = useSaveChecklist();
  const del = useRemoveChecklist();
  const [name, setName] = useState(cl?.name ?? "");
  const venueId = cl ? cl.venueId : selectedVenueId;
  const [dueTime, setDueTime] = useState(cl?.dueTime ?? "10:00");
  const [active, setActive] = useState(cl?.active ?? true);
  const [categories, setCategories] = useState<CategoryDraft[]>(() => cl ? cl.categories.map((label) => ({
    id: crypto.randomUUID(), label, tasks: cl.items.filter((item) => (item.section || "General") === label),
  })) : [{ id: crypto.randomUUID(), label: "General", tasks: [newTask()] }]);
  const labels = categories.map((c) => c.label.trim());
  const items = categories.flatMap((c, i) => c.tasks.flatMap((t) => t.text.trim() ? [{ ...t, text: t.text.trim(), section: labels[i] ?? "General" }] : []));
  const valid = name.trim() && dueTime && labels.every(Boolean) && new Set(labels.map((l) => l.toLowerCase())).size === labels.length && items.length;
  const updateCategory = (index: number, patch: Partial<CategoryDraft>) => setCategories((current) => current.map((c, i) => i === index ? { ...c, ...patch } : c));
  const addCategory = () => setCategories((current) => [...current, { id: crypto.randomUUID(), label: "", tasks: [] }]);
  const moveTask = (task: TaskDraft, source: string, target: string) => setCategories((current) => current.map((c) => c.id === source ? { ...c, tasks: c.tasks.filter((t) => t.id !== task.id) } : c.id === target ? { ...c, tasks: [...c.tasks, task] } : c));
  return (
    <Modal open wide onClose={onClose} eyebrow="Checklist template" title={cl ? "Edit checklist" : "New checklist"} footer={<>
      {cl && canDesign && <Button variant="danger" className="mr-auto" icon={<Trash2 className="size-4" />} loading={del.isPending} onClick={() => {
        if (window.confirm(`Delete ${cl.name}? Templates with run history cannot be deleted.`)) del.mutate({ id: cl.id }, { onSuccess: onClose });
      }}>Delete</Button>}
      <Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button loading={save.isPending} disabled={!valid} onClick={() => save.mutate({ id: cl?.id, name, venueId, dueTime, active, categories: labels, items }, { onSuccess: onClose })}>Save</Button>
    </>}>
      <div className="grid gap-4">
        <Field label="Name"><Input value={name} disabled={!!cl && !canDesign} onChange={(e) => setName(e.target.value)} placeholder="Opening — front of house" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Venue"><Input readOnly value={venueId == null ? "All venues (shared)" : venues.find((v) => v.id === venueId)?.shortName ?? "Selected venue"} /></Field>
          <Field label="Due by"><Input type="time" value={dueTime} disabled={!!cl && !canDesign} onChange={(e) => setDueTime(e.target.value)} /></Field>
        </div>
        {canDesign && <div className="flex items-center justify-between rounded-[10px] border border-line px-3 py-2.5 text-[13px]">Active <Toggle checked={active} onChange={setActive} /></div>}
        <div className="flex items-center justify-between gap-3">
          <span className="eyebrow">Categories and tasks</span>
          {canDesign && <Button size="sm" variant="secondary" icon={<Plus className="size-3.5" />} onClick={addCategory}>Add category</Button>}
        </div>
        {categories.map((cat, i) => <div key={cat.id} className="space-y-3 rounded-[12px] border border-line bg-paper-2/40 p-3">
          {canDesign ? <div className="flex items-center gap-1">
            <Input aria-label={`Category ${i + 1} name`} placeholder="Category name" value={cat.label} onChange={(e) => updateCategory(i, { label: e.target.value })} />
            <Button size="sm" variant="ghost" aria-label={`Move category ${i + 1} up`} icon={<ArrowUp className="size-3.5" />} disabled={i === 0} onClick={() => setCategories(reordered(categories, i, -1))} />
            <Button size="sm" variant="ghost" aria-label={`Move category ${i + 1} down`} icon={<ArrowDown className="size-3.5" />} disabled={i === categories.length - 1} onClick={() => setCategories(reordered(categories, i, 1))} />
            <Button size="sm" variant="ghost" aria-label={`Remove empty category ${i + 1}`} icon={<Trash2 className="size-3.5" />} disabled={!!cat.tasks.length || categories.length === 1} onClick={() => setCategories(categories.filter((c) => c.id !== cat.id))} />
          </div> : <p className="text-[13px] font-semibold">{cat.label}</p>}
          {cat.tasks.map((task, j) => <div key={task.id} className="flex flex-wrap items-center gap-1">
            <Input className="min-w-36 flex-1" aria-label={`Task ${j + 1} in ${cat.label || `category ${i + 1}`}`} value={task.text} onChange={(e) => updateCategory(i, { tasks: cat.tasks.map((t) => t.id === task.id ? { ...t, text: e.target.value } : t) })} placeholder="e.g. Check the cool room temperature" />
            {canDesign && <>
              <Button size="sm" variant="ghost" aria-label={`Move task ${j + 1} up`} icon={<ArrowUp className="size-3.5" />} disabled={j === 0} onClick={() => updateCategory(i, { tasks: reordered(cat.tasks, j, -1) })} />
              <Button size="sm" variant="ghost" aria-label={`Move task ${j + 1} down`} icon={<ArrowDown className="size-3.5" />} disabled={j === cat.tasks.length - 1} onClick={() => updateCategory(i, { tasks: reordered(cat.tasks, j, 1) })} />
              <Button size="sm" variant="ghost" aria-label={`Remove task ${j + 1}`} icon={<Trash2 className="size-3.5" />} onClick={() => updateCategory(i, { tasks: cat.tasks.filter((t) => t.id !== task.id) })} />
              {categories.length > 1 && <Select className="w-auto max-w-full" aria-label={`Move task ${j + 1} to another category`} value="" onChange={(e) => moveTask(task, cat.id, e.target.value)}>
                <option value="" disabled>Move to…</option>
                {categories.filter((c) => c.id !== cat.id).map((c) => <option key={c.id} value={c.id}>{c.label || "Untitled category"}</option>)}
              </Select>}
            </>}
          </div>)}
          <Button size="sm" variant="secondary" icon={<Plus className="size-3.5" />} onClick={() => updateCategory(i, { tasks: [...cat.tasks, newTask()] })}>Add task</Button>
        </div>)}
      </div>
    </Modal>
  );
}

function History({ venueId }: { venueId: number }) {
  const q = useChecklistHistory(venueId, true);
  const [open, setOpen] = useState<number | null>(null);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data?.length) return <Card><Empty title="No history yet" /></Card>;
  return <>
    <div className="space-y-2">
      {q.data.map((r) => (
        <Card key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <div className="min-w-48 flex-1">
            <div className="text-[14px] font-semibold">{r.checklist}</div>
            <div className="text-[12px] text-mute">{dayLabel(r.date)}{r.by ? ` · ${r.by}` : ""}{r.submittedAt ? ` · ${dateTime(r.submittedAt)}` : ""}</div>
          </div>
          <span className="text-[12px] text-mute">{r.yes} Yes · {r.no} No · {r.na} N/A / {r.total}</span>
          <Pill tone={r.status === "submitted" ? "jade" : "amber"}>{r.status === "submitted" ? "Signed off" : "Draft"}</Pill>
          {r.status === "submitted" && <Button size="sm" variant="secondary" onClick={() => setOpen(r.id)}>View details</Button>}
        </Card>
      ))}
    </div>
    {open != null && <HistoryDetail key={open} venueId={venueId} id={open} onClose={() => setOpen(null)} />}
  </>;
}

function HistoryDetail({ venueId, id, onClose }: { venueId: number; id: number; onClose: () => void }) {
  const q = useChecklistHistoryDetail(venueId, id);
  const d = q.data;
  const labels = { yes: "Yes", no: "No", na: "N/A" } as const;
  return <Modal open wide onClose={onClose} eyebrow="Checklist history" title={d?.checklist ?? "Submission details"} footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
    {q.isLoading && <Loading />}
    {q.error && <ErrorNote error={q.error} />}
    {d && <div className="space-y-3">
      <p className="text-[13px] text-mute">{dayLabel(d.date)} · Signed off by {d.by ?? "—"} · {dateTime(d.submittedAt)}</p>
      <ul className="space-y-2">
        {d.items.map((i) => <li key={i.id} className="rounded-[10px] border border-line px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><div className="eyebrow">{i.section}</div><div className="text-[13px] font-medium">{i.text}</div></div>
            <Pill tone={i.answer === "yes" ? "jade" : i.answer === "no" ? "red" : undefined}>{i.answer ? labels[i.answer] : "Not answered"}</Pill>
          </div>
          {i.answer && <p className="mt-1 text-[12px] text-mute">{i.answeredAt ? `Answered ${dateTime(i.answeredAt)}` : "Answer time not recorded"}</p>}
          {i.photo === "available" && <SharedChecklistPhoto proof={{ runId: id, venueId, itemId: i.id }} task={i.text} />}
          {i.photo === "expired" && <p className="mt-1 text-[12px] text-mute">Proof photo expired</p>}
        </li>)}
      </ul>
    </div>}
  </Modal>;
}
