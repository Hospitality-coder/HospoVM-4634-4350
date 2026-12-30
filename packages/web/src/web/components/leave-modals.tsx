import { useState } from "react";
import { Link } from "wouter";
import { AlertTriangle, CalendarDays, Check, Mail, MapPin, Pencil, X } from "lucide-react";
import { useCancelLeave, useCreateLeave, useDecideLeave, useLeaveStaff, useUpdateLeave } from "@/queries/leave";
import { useVenue } from "@/lib/venue";
import { useCan, useMe } from "@/lib/me";
import { toast } from "@/lib/toast";
import { shortDate, todayISO } from "@/lib/format";
import { Avatar, Button, Field, Input, Modal, Pill, Select, Textarea } from "@/components/ui/kit";
import { LeaveEmail } from "@/components/leave-email";
import { isHalfDayLeave, LEAVE_TYPES, leaveDays, type LeaveType } from "../../shared/leave";
import { STATUS_LABEL, STATUS_TONE, rangeLabel, toneOf, type LeaveItem } from "@/lib/leave-ui";

const OTHER_SUGGESTIONS = ["Personal / Carer's Leave", "Compassionate Leave", "Long Service Leave", "Unpaid Leave", "Parental Leave", "Study Leave", "Jury Duty"];
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** New / edit request form. */
export function LeaveForm({ item, date, onClose }: { item: LeaveItem | null; date: string; onClose: () => void }) {
  const { venues, firstVenueId } = useVenue();
  const me = useMe();
  const canEdit = useCan()("leave", "edit");
  const approver = me.role !== "staff" && canEdit;
  const create = useCreateLeave();
  const update = useUpdateLeave();
  // Managers / admins can add leave for anyone at the venue; "" = myself.
  const [forId, setForId] = useState("");
  const [approveNow, setApproveNow] = useState(false);
  const [f, setF] = useState({
    venueId: item?.venueId ?? firstVenueId,
    type: (item?.type ?? "annual") as LeaveType,
    label: item?.label ?? "",
    startDate: item?.startDate ?? date,
    endDate: item?.endDate ?? date,
    reason: item?.reason ?? "",
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const halfDay = isHalfDayLeave(f.type);
  const badRange = !!f.startDate && !!f.endDate && f.endDate < f.startDate;
  const days = f.startDate && f.endDate && !badRange ? leaveDays(f.startDate, f.endDate, f.type) : 0;
  const past = !!f.startDate && f.startDate < todayISO();
  const ready = !!f.startDate && !!f.endDate && !badRange && !!f.reason.trim() && (f.type !== "other" || !!f.label.trim());
  const busy = create.isPending || update.isPending;
  const picking = approver && !item;
  const team = useLeaveStaff(f.venueId, picking);
  const others = (team.data ?? []).filter((p) => p.id !== me.id);
  const person = others.find((p) => p.id === forId) ?? null;
  const forOther = !!person;
  const firstName = person?.name.split(" ")[0] ?? "";

  const submit = () => {
    const body = { ...f, label: f.type === "other" ? f.label.trim() : null, reason: f.reason.trim() };
    if (item) return update.mutate({ id: item.id, ...body }, { onSuccess: onClose });
    create.mutate(
      { ...body, userId: forOther ? forId : null, approveNow: forOther && approveNow },
      {
        onSuccess: (r) => {
          toast(!forOther ? "Request sent for approval" : r.status === "approved" ? `Leave added and approved for ${firstName}` : `Leave added for ${firstName} — awaiting approval`);
          onClose();
        },
      },
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      eyebrow="Request Holiday"
      title={item ? "Edit request" : forOther ? `Time off for ${firstName}` : "Request time off"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={!ready || (picking && !!forId && !forOther)} onClick={submit}>
            {item ? "Save changes" : !forOther ? "Send for approval" : approveNow ? "Add & approve" : "Add request"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {venues.length > 1 && (
          <Field label="Venue" className="sm:col-span-2">
            <Select value={f.venueId} onChange={(e) => set("venueId", Number(e.target.value))}>
              {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </Select>
          </Field>
        )}
        {picking && (
          <Field label="Staff member" className="sm:col-span-2" hint={team.isLoading ? "Loading team…" : forId && !forOther ? "Not on this venue's team — pick someone else." : undefined}>
            <Select value={forId} onChange={(e) => setForId(e.target.value)}>
              <option value="">Myself ({me.name})</option>
              {forId && !forOther && <option value={forId} disabled>Not at this venue</option>}
              {others.map((p) => <option key={p.id} value={p.id}>{p.name}{p.position ? ` · ${p.position}` : ""}</option>)}
            </Select>
          </Field>
        )}
        {item && !item.mine && (
          <div className="flex items-center gap-3 rounded-[12px] border border-line p-3 sm:col-span-2">
            <Avatar name={item.name} color={item.avatarColor} size={32} />
            <div className="text-[13px]">
              <div className="font-semibold">{item.name}</div>
              <div className="text-[12px] text-mute">{item.position || "Team member"}</div>
            </div>
          </div>
        )}
        <Field label="Leave type" className={f.type === "other" ? "" : "sm:col-span-2"}>
          <Select value={f.type} onChange={(e) => {
            const type = e.target.value as LeaveType;
            setF((p) => ({ ...p, type, endDate: isHalfDayLeave(type) ? p.startDate : p.endDate }));
          }}>
            {LEAVE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </Select>
        </Field>
        {f.type === "other" && (
          <Field label="Name this leave" hint="Type your own name or pick a suggestion.">
            <Input list="leave-other-types" value={f.label} maxLength={60} onChange={(e) => set("label", e.target.value)} placeholder="e.g. Compassionate Leave" />
            <datalist id="leave-other-types">{OTHER_SUGGESTIONS.map((s) => <option key={s} value={s}>{s}</option>)}</datalist>
          </Field>
        )}
        <Field label={halfDay ? "Date" : "From"} className={halfDay ? "sm:col-span-2" : undefined} hint={halfDay ? (f.type === "lunch_off" ? "Lunch shifts before 3 pm are affected." : "Dinner shifts from 3 pm are affected.") : undefined}>
          <Input type="date" value={f.startDate} onChange={(e) => setF((p) => ({ ...p, startDate: e.target.value, endDate: halfDay || (p.endDate && p.endDate < e.target.value) ? e.target.value : p.endDate }))} />
        </Field>
        {!halfDay && <Field label="To (inclusive)">
          <Input type="date" value={f.endDate} min={f.startDate || undefined} onChange={(e) => set("endDate", e.target.value)} />
        </Field>}
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] sm:col-span-2">
          {badRange ? (
            <span className="text-cinnabar">The end date can't be before the start date.</span>
          ) : days > 0 ? (
            <>
              <Pill tone={toneOf(f.type)}><CalendarDays className="size-3.5" /> {plural(days, "day")}</Pill>
              <span className="text-mute">{rangeLabel(f.startDate, f.endDate, true)}</span>
            </>
          ) : null}
          {past && !badRange && <span className="text-[#8f5f0c]">Starts in the past — fine for sick leave you're logging after the fact.</span>}
        </div>
        <Field label="Reason" className="sm:col-span-2">
          <Textarea value={f.reason} maxLength={1000} onChange={(e) => set("reason", e.target.value)} placeholder={forOther ? "e.g. Called in sick, booked holiday, family emergency…" : "Family trip, medical appointment, wedding…"} />
        </Field>
        {forOther && (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-[12px] border border-line p-3 text-[13px] sm:col-span-2">
            <input type="checkbox" aria-label="Approve now" className="mt-0.5 size-4 accent-[var(--jade)]" checked={approveNow} onChange={(e) => setApproveNow(e.target.checked)} />
            <span>
              <span className="font-medium">Approve now</span>
              <span className="block text-[12px] text-mute">Skip the approval step — e.g. leave you've already agreed with {firstName}.</span>
            </span>
          </label>
        )}
      </div>
      <p className="mt-3 text-[11.5px] text-mute">
        {item && !item.mine
          ? `Changes apply to ${item.name.split(" ")[0]}'s request.`
          : forOther
            ? approveNow
              ? `${firstName} gets a notification that this leave is approved.`
              : `It goes to the approvals list for an admin or manager to approve. ${firstName} gets a notification.`
            : approver && me.role !== "admin"
              ? "Another manager or an admin approves your own leave."
              : "Your manager needs to approve this. You'll get a notification when they decide."}
      </p>
    </Modal>
  );
}

/** Read-only detail with approve / decline (approvers) or edit / cancel (owner). */
export function LeaveDetail({ item, onClose, onEdit }: { item: LeaveItem; onClose: () => void; onEdit: () => void }) {
  const { venues } = useVenue();
  const me = useMe();
  const mayEdit = useCan()("leave", "edit");
  const canApprove = me.role !== "staff" && mayEdit;
  const decide = useDecideLeave();
  const cancel = useCancelLeave();
  const [note, setNote] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [showEmail, setShowEmail] = useState(false);
  const venue = venues.find((v) => v.id === item.venueId);
  const canEmail = canApprove && me.venueIds.includes(item.venueId) && item.status === "approved" && (item.type === "annual" || item.type === "sick");
  const act = (decision: "approved" | "declined") => decide.mutate({ id: item.id, decision, note: note.trim() || null }, { onSuccess: onClose });

  const footer =
    item.canDecide || item.canEdit || item.canCancel ? (
      <>
        {item.canCancel && (
          confirmCancel ? (
            <Button variant="danger" className="mr-auto" loading={cancel.isPending} onClick={() => cancel.mutate({ id: item.id }, { onSuccess: onClose })}>Yes, cancel it</Button>
          ) : (
            <Button variant="ghost" className="mr-auto" icon={<X className="size-4" />} onClick={() => setConfirmCancel(true)}>Cancel request</Button>
          )
        )}
        {item.canEdit && <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={onEdit}>Edit</Button>}
        {item.canDecide && (
          <>
            <Button variant="danger" loading={decide.isPending && decide.variables?.decision === "declined"} disabled={decide.isPending} onClick={() => act("declined")}>Decline</Button>
            <Button icon={<Check className="size-4" />} loading={decide.isPending && decide.variables?.decision === "approved"} disabled={decide.isPending} onClick={() => act("approved")}>Approve</Button>
          </>
        )}
      </>
    ) : undefined;

  return (
    <Modal open onClose={onClose} eyebrow="Leave request" title={item.mine ? "Your request" : item.name} footer={footer}>
      <div className="space-y-4 text-[13px]">
        {!item.mine && (
          <div className="flex items-center gap-3">
            <Avatar name={item.name} color={item.avatarColor} size={40} />
            <div>
              <div className="font-semibold">{item.name}</div>
              <div className="text-[12px] text-mute">{item.position || "Team member"}</div>
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-1.5">
          <Pill tone={toneOf(item.type)}>{item.typeLabel}</Pill>
          <Pill tone={STATUS_TONE[item.status]}>{STATUS_LABEL[item.status]}</Pill>
          {venue && venues.length > 1 && <Pill><MapPin className="size-3" /> {venue.shortName}</Pill>}
        </div>
        <div className="rounded-[12px] border border-line p-3">
          <div className="flex items-center gap-2 font-medium"><CalendarDays className="size-4 text-mute" /> {rangeLabel(item.startDate, item.endDate, true)}</div>
          <div className="mt-0.5 pl-6 text-[12px] text-mute">
            {plural(item.days, "day")} · {item.addedBy ? `added by ${item.addedBy}` : "requested"} {shortDate(item.createdAt)}
          </div>
        </div>
        {item.reason && <div>
          <div className="mb-1 text-[11px] font-medium tracking-wide text-mute uppercase">Reason</div>
          <p className="rounded-[10px] bg-paper-2 p-3 whitespace-pre-wrap">{item.reason}</p>
        </div>}
        {item.decidedBy && (item.status === "approved" || item.status === "declined") && (
          <div className="text-[12.5px] text-mute">
            {item.status === "approved" ? "Approved" : "Declined"} by <span className="font-medium text-ink">{item.decidedBy}</span>
            {item.decidedAt && <> · {shortDate(item.decidedAt)}</>}
            {item.decisionNote && <p className="mt-1.5 rounded-[10px] bg-paper-2 p-3 whitespace-pre-wrap text-ink">"{item.decisionNote}"</p>}
          </div>
        )}
        {item.shifts != null && item.shifts > 0 && (item.status === "pending" || item.status === "approved") && !item.mine && (
          <div className="flex items-start gap-2 rounded-[10px] bg-amber-soft p-3 text-[12.5px] text-[#8f5f0c]">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <div>
              {item.name.split(" ")[0]} is rostered on {plural(item.shifts, "shift")} in these dates.{" "}
              <Link href="/roster" className="font-medium underline">Open roster</Link> to arrange cover.
            </div>
          </div>
        )}
        {item.shifts === 0 && item.canDecide && <div className="text-[12px] text-jade">No rostered shifts in these dates.</div>}
        {item.canDecide && (
          <Field label="Note to the team member (optional)">
            <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Enjoy the break! / Can we swap the Saturday?" />
          </Field>
        )}
        {item.status === "pending" && (item.mine || item.addedBy === "you") && !item.canDecide && <p className="text-[12px] text-mute">Waiting for {item.mine ? "a manager" : "an admin or manager"} to approve.</p>}
        {canEmail && (
          <div className="space-y-2">
            <Button size="sm" variant="secondary" icon={<Mail className="size-4" />} aria-expanded={showEmail} onClick={() => setShowEmail((v) => !v)}>Email leave details</Button>
            {showEmail && <LeaveEmail item={item} venue={venue?.name ?? `Venue #${item.venueId}`} />}
          </div>
        )}
      </div>
    </Modal>
  );
}
