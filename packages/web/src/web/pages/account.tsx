import { useEffect, useState } from "react";
import { Link } from "wouter";
import { BellOff, BellRing, MessageCircle, Smartphone, Trash2, UserRound } from "lucide-react";
import { useAccount, useRemoveDevice } from "@/queries/account";
import { useSetGroupMute } from "@/queries/hub";
import { currentSubscription, pushSupport } from "@/lib/push";
import { timeAgo } from "@/lib/format";
import { NotificationsCard } from "@/components/notifications";
import { Avatar, Button, Card, CardHeader, Empty, ErrorNote, Loading, PageHeader, Pill, Reveal, Toggle } from "@/components/ui/kit";
import { useMe } from "@/lib/me";

export default function Account() {
  const q = useAccount();
  const me = useMe();
  return (
    <div>
      <PageHeader eyebrow="You" title="My account" subtitle="Manage your privacy information, connected devices and chat alerts." />
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {q.data && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <div className="space-y-5">
            <Reveal i={0}>
              <Card className="p-5">
                <div className="flex items-center gap-4">
                  <Avatar name={q.data.name} color={me.avatarColor} size={52} />
                  <div className="min-w-0">
                    <div className="font-display text-[24px] font-semibold leading-tight">{q.data.name}</div>
                    <div className="text-[12.5px] capitalize text-mute">{q.data.role} · {q.data.position}</div>
                  </div>
                </div>
                <div className="mt-4 rounded-[10px] bg-paper-2/70 px-3 py-2.5 text-[12.5px] text-mute">
                  <UserRound className="mr-1.5 inline size-3.5" /> You sign in with your full name: <span className="font-medium text-ink">{q.data.name}</span>
                  {q.data.email ? <> · {q.data.email}</> : null}
                </div>
              </Card>
            </Reveal>
            <Reveal i={1}>
              <Card>
                <CardHeader eyebrow="Staff information" title="Privacy and acceptable use" />
                <div className="px-5 pb-5">
                  <Link href="/staff-privacy?from=account" className="text-[13px] font-medium text-ink underline underline-offset-4">Staff Privacy Notice</Link>
                </div>
              </Card>
            </Reveal>
          </div>
          <div className="space-y-5">
            <Reveal i={2}>
              <NotificationsCard />
            </Reveal>
            <Reveal i={3}>
              <Devices devices={q.data.devices} />
            </Reveal>
            <Reveal i={4}>
              <ChatAlerts groups={q.data.groups} />
            </Reveal>
          </div>
        </div>
      )}
    </div>
  );
}

type Device = NonNullable<ReturnType<typeof useAccount>["data"]>["devices"][number];

function Devices({ devices }: { devices: Device[] }) {
  const remove = useRemoveDevice();
  const [here, setHere] = useState<string | null>(null);
  useEffect(() => {
    if (pushSupport() !== "ok") return;
    currentSubscription().then((s) => setHere(s?.endpoint ?? null)).catch(() => {});
  }, [devices]);
  return (
    <Card>
      <CardHeader eyebrow="Connected to your account" title="Phones & devices that get alerts" />
      <div className="px-5 pb-5">
        {devices.length === 0 ? (
          <Empty icon={<Smartphone className="size-5" />} title="No phones connected yet" body="Open this page on your phone and tap “Turn on” above. Each phone or computer you turn on shows up here." />
        ) : (
          <div className="divide-y divide-line/70 rounded-[12px] border border-line">
            {devices.map((d) => (
              <div key={d.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="grid size-9 place-items-center rounded-full bg-jade/10 text-jade"><Smartphone className="size-4" /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[13px] font-medium">
                    {d.device ?? "Device"}
                    {d.endpoint === here && <Pill tone="jade" className="!py-0 text-[10.5px]">This device</Pill>}
                  </div>
                  <div className="text-[11.5px] text-mute">Connected {timeAgo(d.createdAt)}{d.lastUsedAt ? ` · last alert ${timeAgo(d.lastUsedAt)}` : ""}</div>
                </div>
                <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} loading={remove.isPending && remove.variables?.id === d.id} onClick={() => remove.mutate({ id: d.id })} aria-label="Disconnect device" title="Disconnect" />
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

type G = NonNullable<ReturnType<typeof useAccount>["data"]>["groups"][number];

function ChatAlerts({ groups }: { groups: G[] }) {
  const mute = useSetGroupMute();
  return (
    <Card>
      <CardHeader eyebrow="Team Chat" title="Chat alerts" />
      <div className="px-5 pb-5">
        {groups.length === 0 ? (
          <Empty icon={<MessageCircle className="size-5" />} title="You're not in any chat groups yet" body="A manager adds you to groups. You'll get alerts for them automatically." />
        ) : (
          <div className="divide-y divide-line/70 rounded-[12px] border border-line">
            {groups.map((g) => (
              <div key={g.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="size-2.5 rounded-full" style={{ background: g.color }} />
                <Link href={`/chat?g=${g.id}`} className="min-w-0 flex-1 truncate text-[13px] font-medium hover:underline">{g.name}</Link>
                <span className="flex items-center gap-1 text-[11.5px] text-mute">
                  {g.muted ? <BellOff className="size-3" /> : <BellRing className="size-3 text-jade" />} {g.muted ? "Muted" : "Alerts on"}
                </span>
                <Toggle checked={!g.muted} disabled={mute.isPending && mute.variables?.groupId === g.id} onChange={(on) => mute.mutate({ groupId: g.id, muted: !on })} />
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
