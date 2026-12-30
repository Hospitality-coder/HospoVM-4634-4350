import { useMemo, useState } from "react";
import { Check, CheckCircle2, ClipboardList, Clock, Minus, Pencil, Plus, Trash2, X } from "lucide-react";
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
            {q.data?.canEdit && <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>New checklist</Button>}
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
                          {q.data.canEdit && <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(c)} aria-label="Edit checklist" />}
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
      {editing && <EditModal cl={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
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

function EditModal({ cl, onClose }: { cl: CL | null; onClose: () => void }) {
  const { venues } = useVenue();
  const save = useSaveChecklist();
  const del = useRemoveChecklist();
  const [name, setName] = useState(cl?.name ?? "");
  const [venueId, setVenueId] = useState<number>(cl?.venueId ?? 0);
  const [dueTime, setDueTime] = useState(cl?.dueTime ?? "10:00");
  const [active, setActive] = useState(cl?.active ?? true);
  const [items, setItems] = useState(cl?.items ?? [{ id: crypto.randomUUID().slice(0, 8), text: "", section: "General" }]);
  const upd = (i: number, p: Partial<(typeof items)[number]>) => setItems(items.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <Modal
      open
      wide
      onClose={onClose}
      eyebrow="Checklist template"
      title={cl ? "Edit checklist" : "New checklist"}
      footer={
        <>
          {cl && <Button variant="danger" className="mr-auto" icon={<Trash2 className="size-4" />} loading={del.isPending} onClick={() => del.mutate({ id: cl.id }, { onSuccess: onClose })}>Delete</Button>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            loading={save.isPending}
            disabled={!name || !items.filter((i) => i.text.trim()).length}
            onClick={() => save.mutate({ id: cl?.id, name, venueId: venueId || null, dueTime, active, items: items.filter((i) => i.text.trim()) }, { onSuccess: onClose })}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Opening — front of house" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Venue">
            <Select value={venueId} onChange={(e) => setVenueId(Number(e.target.value))}>
              <option value={0}>All venues</option>
              {venues.map((v) => <option key={v.id} value={v.id}>{v.shortName}</option>)}
            </Select>
          </Field>
          <Field label="Due by"><Input type="time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} /></Field>
        </div>
        <div className="flex items-center justify-between rounded-[10px] border border-line px-3 py-2.5 text-[13px]">Active <Toggle checked={active} onChange={setActive} /></div>
        <div>
          <div className="mb-2 text-[12px] font-medium text-ink/80">Checks</div>
          <div className="space-y-1.5">
            {items.map((it, i) => (
              <div key={it.id} className="flex gap-2">
                <Input value={it.section} onChange={(e) => upd(i, { section: e.target.value })} className="w-36 shrink-0" placeholder="Section" />
                <Input value={it.text} onChange={(e) => upd(i, { text: e.target.value })} placeholder="e.g. Cool room below 5°C" />
                <Button variant="ghost" size="sm" className="h-9" icon={<Trash2 className="size-3.5" />} onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label="Remove" />
              </div>
            ))}
          </div>
          <Button size="sm" variant="secondary" className="mt-2" icon={<Plus className="size-3.5" />} onClick={() => setItems([...items, { id: crypto.randomUUID().slice(0, 8), text: "", section: items[items.length - 1]?.section ?? "General" }])}>Add check</Button>
        </div>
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
