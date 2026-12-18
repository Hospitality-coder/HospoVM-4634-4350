import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Bell, BellOff, BellRing, MessageCircle, Pencil, Plus, Search, Send, Trash2, Users } from "lucide-react";
import { useChatGroups, useMessages, useSendMessage, useSaveGroup, useDeleteGroup, useChatPeople, useSetGroupMute, useGroupMembers } from "@/queries/hub";
import { NotificationsNudge } from "@/components/notifications";
import { AttachButton, AttachmentTray, AttachmentView, VoiceRecorder, useAttachments } from "@/components/attachments";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Avatar, Button, Card, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Spinner, Textarea } from "@/components/ui/kit";

type Group = NonNullable<ReturnType<typeof useChatGroups>["data"]>["groups"][number];
const COLORS = ["#D7261E", "#B8924A", "#2F6B57", "#160F3F", "#8C5A3C", "#5E6B7A"];

export default function Chat() {
  const g = useChatGroups();
  // ?g=<id> opens a group directly — that's where a tapped phone notification lands.
  const [groupId, setGroupId] = useState<number | null>(() => Number(new URLSearchParams(window.location.search).get("g")) || null);
  const [editing, setEditing] = useState<Group | "new" | null>(null);
  const [showMembers, setShowMembers] = useState(false);
  const group = g.data?.groups.find((x) => x.id === groupId) ?? null;

  useEffect(() => {
    if (groupId == null && g.data?.groups.length && window.innerWidth >= 1024) setGroupId(g.data.groups[0].id);
  }, [g.data, groupId]);

  // Keep the open group in the URL so the phone knows not to buzz for a chat you're already reading.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (groupId) url.searchParams.set("g", String(groupId));
    else url.searchParams.delete("g");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [groupId]);

  // On phones an open chat fills the screen (title hidden), so it stays in view when the phone is rotated.
  useEffect(() => {
    if (group && window.innerWidth < 1024) window.scrollTo(0, 0);
  }, [group?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <div className={cn(group && "hidden lg:block")}>
        <PageHeader
          eyebrow="Communication"
          title="Team Chat"
          subtitle="Group channels set up by management."
          actions={g.data?.canManage && <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>New group</Button>}
        />
        <NotificationsNudge />
      </div>
      {g.isLoading && <Loading />}
      {g.error && <ErrorNote error={g.error} />}
      {g.data && g.data.groups.length === 0 && <Card><Empty icon={<MessageCircle className="size-5" />} title="No groups yet" body="You'll appear here once a manager adds you to a group." /></Card>}
      {g.data && g.data.groups.length > 0 && (
        <Card
          className={cn(
            "grid grid-cols-[minmax(0,1fr)] overflow-hidden lg:h-[calc(100dvh-230px)] lg:min-h-[460px] lg:grid-cols-[300px_1fr]",
            // 56px top bar + page padding (24px/32px top and bottom)
            group ? "h-[calc(100dvh-104px)] sm:h-[calc(100dvh-120px)]" : "h-[calc(100dvh-230px)] min-h-[460px]",
          )}
        >
          <div className={cn("flex min-h-0 flex-col border-r border-line", group && "hidden lg:flex")}>
            <div className="scroll-thin flex-1 overflow-y-auto p-2">
              {g.data.groups.map((x) => (
                <button
                  key={x.id}
                  onClick={() => setGroupId(x.id)}
                  className={cn("flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left transition", x.id === groupId ? "bg-paper-2" : "hover:bg-paper-2/60")}
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-[12px] font-display text-[18px] font-semibold text-white" style={{ background: x.color }}>
                    {x.name.replace(/^#/, "").charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1">
                        <span className="truncate text-[13.5px] font-semibold">{x.name}</span>
                        {x.muted && <BellOff className="size-3 shrink-0 text-mute" aria-label="Muted" />}
                      </span>
                      {x.last && <span className="shrink-0 text-[10.5px] text-mute">{timeAgo(x.last.createdAt)}</span>}
                    </span>
                    <span className="block truncate text-[12px] text-mute">{x.last ? `${x.last.name.split(" ")[0]}: ${x.last.body}` : `${x.members.length} members`}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
          {group ? (
            <Conversation key={group.id} group={group} canManage={g.data.canManage} onBack={() => setGroupId(null)} onEdit={() => setEditing(group)} onMembers={() => setShowMembers(true)} />
          ) : (
            <div className="hidden place-items-center text-[13px] text-mute lg:grid">Choose a group</div>
          )}
        </Card>
      )}
      {showMembers && group && <MembersModal group={group} onClose={() => setShowMembers(false)} />}
      {editing && <GroupModal group={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={(id) => setGroupId(id)} />}
    </div>
  );
}

function Conversation({ group, canManage, onBack, onEdit, onMembers }: { group: Group; canManage: boolean; onBack: () => void; onEdit: () => void; onMembers: () => void }) {
  const m = useMessages(group.id);
  const send = useSendMessage();
  const mute = useSetGroupMute();
  const [body, setBody] = useState("");
  const files = useAttachments("chat");
  const [recording, setRecording] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const count = m.data?.length ?? 0;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [count]);

  // One line to start; grows with what you type (up to ~5 lines, then scrolls).
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, 128)}px`;
  }, [body, recording]);

  const canSend = (!!body.trim() || files.count > 0) && !files.busy && !recording;
  const submit = () => {
    if (!canSend) return;
    send.mutate(
      { groupId: group.id, body: body.trim(), attachments: files.payload },
      { onSuccess: () => { setBody(""); files.reset(); } },
    );
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-col">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <button onClick={onBack} className="rounded-md p-1 text-mute hover:bg-paper-2 lg:hidden" aria-label="Back"><ArrowLeft className="size-4" /></button>
        <span className="size-2.5 rounded-full" style={{ background: group.color }} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14.5px] font-semibold">{group.name}</div>
          <button type="button" onClick={onMembers} className="flex max-w-full items-center gap-1 truncate text-[11.5px] text-mute hover:text-ink">
            <Users className="size-3 shrink-0" /> <span className="truncate">{group.members.length} members{group.description ? ` · ${group.description}` : ""}</span>
          </button>
        </div>
        {group.isMember && (
          <Button
            size="sm"
            variant="ghost"
            loading={mute.isPending}
            icon={!mute.isPending ? (group.muted ? <BellOff className="size-3.5" /> : <BellRing className="size-3.5" />) : undefined}
            onClick={() => mute.mutate({ groupId: group.id, muted: !group.muted })}
            title={group.muted ? "Phone alerts are off for this group — tap to turn on" : "Phone alerts are on — tap to mute this group"}
          >
            <span className="hidden sm:inline">{group.muted ? "Muted" : "Alerts on"}</span>
          </Button>
        )}
        {canManage && <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={onEdit} aria-label="Edit group" />}
      </div>
      <div className="scroll-thin flex-1 space-y-3 overflow-y-auto bg-paper/40 px-4 py-4">
        {m.isLoading && <Loading />}
        {m.error && <ErrorNote error={m.error} />}
        {m.data?.length === 0 && <p className="py-10 text-center text-[13px] text-mute">No messages yet — say hello.</p>}
        {m.data?.map((msg, i) => {
          const prev = m.data[i - 1];
          const grouped = prev && prev.userId === msg.userId && new Date(msg.createdAt ?? 0).getTime() - new Date(prev.createdAt ?? 0).getTime() < 5 * 60e3;
          return (
            <div key={msg.id} className={cn("flex gap-2.5", msg.mine && "flex-row-reverse", grouped && "-mt-2")}>
              {!grouped ? <Avatar name={msg.name} color={msg.avatarColor} size={30} /> : <span className="w-[30px] shrink-0" />}
              <div className={cn("max-w-[78%]", msg.mine && "text-right")}>
                {!grouped && (
                  <div className={cn("mb-0.5 flex items-baseline gap-2 text-[11.5px]", msg.mine && "flex-row-reverse")}>
                    <span className="font-semibold text-ink">{msg.mine ? "You" : msg.name}</span>
                    <span className="text-mute">{timeAgo(msg.createdAt)}</span>
                  </div>
                )}
                {msg.attachments.length > 0 && (
                  <AttachmentView
                    items={msg.attachments}
                    tone={msg.mine ? "dark" : "light"}
                    maxImageHeight={280}
                    className={cn("mb-1 inline-block w-[280px] max-w-full rounded-[14px] p-1 text-left", msg.mine ? "bg-ink" : "border border-line bg-card")}
                  />
                )}
                {msg.body && (
                  <div className={cn("text-left text-[13.5px] leading-snug whitespace-pre-wrap", "inline-block rounded-[14px] px-3.5 py-2", msg.mine ? "rounded-tr-[4px] bg-ink text-[#f3ebdf]" : "rounded-tl-[4px] border border-line bg-card")}>
                    {msg.body}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>
      <div className="border-t border-line p-3">
        <AttachmentTray state={files} className="mb-2" />
        <div className="flex items-end gap-1.5">
        {!recording && <AttachButton state={files} className="mb-0.5" />}
        {!recording && (
        <textarea
          ref={boxRef}
          aria-label="Message"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
          rows={1}
          placeholder={`Message ${group.name}`}
          className="h-9 max-h-32 min-w-0 flex-1 resize-none overflow-y-auto rounded-[12px] border border-line bg-white/70 px-3 py-[7px] text-[13.5px] leading-5 focus:border-gold focus:outline-none"
        />
        )}
        <VoiceRecorder state={files} className="mb-0.5" onRecordingChange={setRecording} />
        {!recording && <Button className="h-9" disabled={!canSend} loading={send.isPending} icon={!send.isPending ? <Send className="size-4" /> : undefined} onClick={submit} aria-label="Send" />}
        </div>
      </div>
    </div>
  );
}

function MembersModal({ group, onClose }: { group: Group; onClose: () => void }) {
  const q = useGroupMembers(group.id);
  return (
    <Modal open onClose={onClose} eyebrow="Chat group" title={group.name}>
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {q.data && (
        <>
          <p className="mb-3 text-[12.5px] text-mute">
            Everyone here gets a phone alert for new messages once they've turned notifications on. <Bell className="inline size-3 text-jade" /> means alerts are reaching their phone.
          </p>
          <div className="divide-y divide-line/70 rounded-[12px] border border-line">
            {q.data.map((p) => (
              <div key={p.id} className="flex items-center gap-3 px-3 py-2.5">
                <Avatar name={p.name} color={p.avatarColor} size={32} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[13px] font-medium">
                    <span className="truncate">{p.me ? `${p.name} (you)` : p.name}</span>
                    {p.alerts ? <Bell className="size-3 shrink-0 text-jade" aria-label="Alerts on" /> : p.muted ? <BellOff className="size-3 shrink-0 text-mute" aria-label="Muted" /> : null}
                  </div>
                  <div className="truncate text-[11.5px] text-mute">{p.position}</div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}

function GroupModal({ group, onClose, onSaved }: { group: Group | null; onClose: () => void; onSaved: (id: number) => void }) {
  const people = useChatPeople(true);
  const save = useSaveGroup();
  const del = useDeleteGroup();
  const [name, setName] = useState(group?.name ?? "");
  const [description, setDescription] = useState(group?.description ?? "");
  const [color, setColor] = useState(group?.color ?? COLORS[0]);
  const [members, setMembers] = useState<string[]>(group?.members ?? []);
  const [search, setSearch] = useState("");
  const list = useMemo(() => (people.data ?? []).filter((p) => !search || p.name.toLowerCase().includes(search.toLowerCase())), [people.data, search]);
  const toggle = (id: string) => setMembers((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
  return (
    <Modal
      open
      onClose={onClose}
      eyebrow="Chat group"
      title={group ? "Edit group" : "New group"}
      footer={
        <>
          {group && <Button variant="danger" className="mr-auto" icon={<Trash2 className="size-4" />} loading={del.isPending} onClick={() => del.mutate({ id: group.id }, { onSuccess: onClose })}>Delete</Button>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} disabled={!name} onClick={() => save.mutate({ id: group?.id, name, description: description || null, color, memberIds: members }, { onSuccess: (r) => { onSaved(r.id); onClose(); } })}>
            Save group
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="South Yarra FOH" /></Field>
        <Field label="Description"><Textarea value={description} onChange={(e) => setDescription(e.target.value)} className="min-h-[60px]" /></Field>
        <Field label="Colour">
          <div className="flex gap-1.5">
            {COLORS.map((c) => <button key={c} onClick={() => setColor(c)} className={cn("size-7 rounded-full ring-offset-2 ring-offset-card", color === c && "ring-2 ring-ink")} style={{ background: c }} aria-label={c} />)}
          </div>
        </Field>
        <div>
          <div className="mb-2 flex items-center justify-between text-[12px]">
            <span className="font-medium text-ink/80">Members · {members.length}</span>
            <div className="relative w-44">
              <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-mute" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find" className="h-8 pl-8" />
            </div>
          </div>
          {people.isLoading && <div className="py-4 text-center"><Spinner /></div>}
          <div className="scroll-thin max-h-64 space-y-0.5 overflow-y-auto">
            {list.map((p) => (
              <label key={p.id} className="flex cursor-pointer items-center gap-3 rounded-[10px] px-2 py-1.5 hover:bg-paper-2">
                <input type="checkbox" aria-label={p.name} checked={members.includes(p.id)} onChange={() => toggle(p.id)} className="accent-[var(--cinnabar)]" />
                <Avatar name={p.name} color={p.avatarColor} size={26} />
                <span className="flex-1 text-[13px]">{p.name}</span>
                <span className="text-[11.5px] text-mute">{p.position}</span>
              </label>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
