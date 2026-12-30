import { TeamTabs } from "@/components/team-tabs";
import { courseTeam, matchesTeam, type TeamView } from "../../shared/teams";
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { BookOpen, Clock, Eye, EyeOff, GraduationCap, Plus, Search, UserPlus, CheckCircle2, Pencil } from "lucide-react";
import { canSeeCourseAudience } from "../../shared/training-audience";
import { useCourses, useMatrix, useSaveCourse, useAssignCourse, useSetCourseHidden } from "@/queries/training";
import { useDirectory } from "@/queries/admin";
import { useCan, useMe } from "@/lib/me";
import { toast } from "@/lib/toast";
import { useVenue } from "@/lib/venue";
import { shortDate, daysUntil } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  Avatar, Button, Card, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Pill, Progress, Reveal, Select, Tabs, Textarea, Toggle,
} from "@/components/ui/kit";
import { VenueTabs } from "@/components/venue-tabs";

type Course = NonNullable<ReturnType<typeof useCourses>["data"]>[number];
type CourseView = "ongoing" | "completed" | "hidden";
const isComplete = (c: Course) => c.modules > 0 && c.done === c.modules;
const COLORS = ["#D7261E", "#B8924A", "#2F6B57", "#160F3F", "#8C5A3C", "#5E6B7A"];

export default function Training() {
  const can = useCan();
  const editor = can("training", "edit");
  const manageVisibility = useMe().role !== "staff" && editor;
  const [tab, setTab] = useState<CourseView | "matrix">("ongoing");
  const [editing, setEditing] = useState<Course | "new" | null>(null);
  const [assigning, setAssigning] = useState<Course | null>(null);

  return (
    <div>
      <PageHeader
        eyebrow="Training & Compliance"
        title="Training Academy"
        subtitle="Short courses with quizzes — service, safety and the way we do things."
        actions={editor && <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>New course</Button>}
      />
      <Tabs
        className="mb-5 flex-wrap"
        value={tab}
        onChange={setTab}
        items={[
          { value: "ongoing", label: "Ongoing Courses" },
          { value: "completed", label: "Completed Courses" },
          ...(editor ? [{ value: "matrix" as const, label: "Team matrix" }] : []),
          ...(manageVisibility ? [{ value: "hidden" as const, label: "Hidden Courses" }] : []),
        ]}
      />
      {tab === "matrix" ? <Matrix /> : <CourseGrid view={tab} onEdit={setEditing} onAssign={setAssigning} />}
      {editing && <CourseModal course={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {assigning && <AssignModal course={assigning} onClose={() => setAssigning(null)} />}
    </div>
  );
}

function CourseGrid({ view, onEdit, onAssign }: { view: CourseView; onEdit: (c: Course) => void; onAssign: (c: Course) => void }) {
  const q = useCourses();
  const visibility = useSetCourseHidden();
  const [hiding, setHiding] = useState<Course | null>(null);
  const can = useCan();
  const editor = can("training", "edit");
  const [search, setSearch] = useState("");
  const me = useMe();
  const { venues, venueId } = useVenue();
  const [venueFilter, setVenueFilter] = useState<string | null>(null);
  const venueScope = venueFilter ?? (me.teamViews && venueId ? String(venueId) : "");
  const [team, setTeam] = useState<TeamView>("all");
  const restricted = me.role === "staff" && me.team !== "Both" ? me.team : undefined;
  const list = useMemo(
    () => (q.data ?? []).filter((c) => (view === "hidden" ? c.hidden : !c.hidden && isComplete(c) === (view === "completed")) && (!venueScope || (venueScope === "shared" ? c.venueId == null : c.venueId == null || c.venueId === Number(venueScope))) && (!me.teamViews || (me.role === "staff" && (c.assigned || c.done > 0)) || matchesTeam(courseTeam(c.audience), restricted ?? team)) && (!search || c.title.toLowerCase().includes(search.toLowerCase()))),
    [q.data, view, search, venueScope, me.role, me.teamViews, restricted, team],
  );
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorNote error={q.error} />;
  return (
    <>
      {me.teamViews && <div className="mb-3"><TeamTabs value={restricted ?? team} onChange={setTeam} restrictedTo={restricted} /></div>}
      <div className="mb-5 grid items-end gap-3 sm:max-w-xl sm:grid-cols-2"><div className="relative">
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-mute" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search courses" aria-label="Search courses" className="pl-9" />
      </div><Field label="Course venue filter"><Select aria-label="Course venue filter" value={venueScope} onChange={(e) => setVenueFilter(e.target.value)}><option value="">{me.teamViews && me.role === "staff" ? "My venues" : "All venues"}</option><option value="shared">Group-wide courses only</option>{venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Field></div>
      {view === "hidden" && <p className="mb-4 text-[12.5px] text-mute">These courses are hidden from the Academy across all venues. Current journey links still work, and progress is saved.</p>}
      {list.length === 0 && <Empty icon={<GraduationCap className="size-5" />} title={search || venueScope || (me.teamViews && team !== "all") ? "No matching courses" : view === "completed" ? "No completed courses yet" : view === "hidden" ? "No hidden courses" : "No ongoing courses"} />}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((c, i) => {
          const pctDone = c.modules ? (c.done / c.modules) * 100 : 0;
          const complete = isComplete(c);
          const due = c.dueDate ? daysUntil(c.dueDate) : null;
          return (
            <Reveal key={c.id} i={i}>
              <Card className="group relative flex h-full flex-col overflow-hidden">
                <div className="h-1.5" style={{ background: c.color }} />
                <div className="flex flex-1 flex-col p-5">
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <Pill tone="gold">{c.category}</Pill>
                    <Pill>{c.venueId == null ? "All venues" : venues.find((v) => v.id === c.venueId)?.shortName ?? "Venue-specific"}</Pill>
                    {c.required && <Pill tone="red">Required</Pill>}
                    {!c.published && <Pill tone="mute">Draft</Pill>}
                    {c.hidden && <Pill><EyeOff className="size-3" /> Hidden</Pill>}
                    {complete && <Pill tone="jade"><CheckCircle2 className="size-3" /> Complete</Pill>}
                  </div>
                  <Link href={`/training/${c.id}`} className="font-display text-[22px] leading-tight font-semibold hover:text-cinnabar">
                    {c.title}
                  </Link>
                  {c.description && <p className="mt-1.5 line-clamp-2 text-[12.5px] text-mute">{c.description}</p>}
                  <div className="mt-auto pt-4">
                    <div className="mb-1.5 flex items-center justify-between text-[11.5px] text-mute">
                      <span className="flex items-center gap-1"><BookOpen className="size-3.5" /> {c.done}/{c.modules} modules</span>
                      <span className="flex items-center gap-1"><Clock className="size-3.5" /> {c.estMinutes} min</span>
                    </div>
                    <Progress value={pctDone} color={c.color} />
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <span className={cn("text-[11.5px]", due != null && due < 0 ? "text-cinnabar" : "text-mute")}>
                        {c.dueDate ? (due! < 0 ? `Overdue · ${shortDate(c.dueDate)}` : `Due ${shortDate(c.dueDate)}`) : c.audience}
                      </span>
                      <div className="flex gap-1">
                        {editor && (c.venueId == null || venues.some((v) => v.id === c.venueId)) && (
                          <>
                            <Button size="sm" variant="ghost" icon={<UserPlus className="size-3.5" />} onClick={() => onAssign(c)}>
                              {c.assignedCount ?? 0}
                            </Button>
                            <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => onEdit(c)} aria-label="Edit" />
                          </>
                        )}
                        <Link href={`/training/${c.id}`} className="inline-flex h-8 items-center rounded-[10px] bg-ink px-3 text-[12.5px] font-medium text-[#f3ebdf] hover:bg-ink-2">
                          {complete ? "Review" : c.done ? "Continue" : "Start"}
                        </Link>
                      </div>
                    </div>
                    {c.manageVisibility && (
                      <div className="mt-3 flex justify-end border-t border-line pt-2">
                        <Button size="sm" variant="ghost" icon={c.hidden ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                          disabled={visibility.isPending} loading={visibility.isPending && visibility.variables?.id === c.id && !visibility.variables.hidden}
                          onClick={() => c.hidden ? visibility.mutate({ id: c.id, hidden: false }, { onSuccess: () => toast("Course restored") }) : setHiding(c)}>
                          {c.hidden ? "Restore course" : "Hide course"}
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            </Reveal>
          );
        })}
      </div>
      {hiding && (
        <Modal open onClose={() => { if (!visibility.isPending) setHiding(null); }} title="Hide course?" footer={<>
          <Button variant="ghost" disabled={visibility.isPending} onClick={() => setHiding(null)}>Cancel</Button>
          <Button loading={visibility.isPending} onClick={() => visibility.mutate({ id: hiding.id, hidden: true }, { onSuccess: () => { setHiding(null); toast("Course hidden"); } })}>Hide course</Button>
        </>}>
          <p className="text-[13px] text-mute"><strong className="text-ink">{hiding.title}</strong> will be hidden from Training Academy across all venues. Current journey links, assignments and progress will be kept. You can restore it from Hidden Courses.</p>
        </Modal>
      )}
    </>
  );
}

function Matrix() {
  const { venueId } = useVenue();
  const q = useMatrix(venueId);
  const { teamViews } = useMe();
  const [team, setTeam] = useState<TeamView>("all");
  const people = (q.data?.people ?? []).filter((p) => !teamViews || matchesTeam(p.team, team));
  const courses = (q.data?.courses ?? []).filter((c) => !teamViews || matchesTeam(courseTeam(c.audience), team));
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-3"><VenueTabs allowAll />{teamViews && <TeamTabs value={team} onChange={setTeam} />}</div>
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {q.data && people.length === 0 && <Empty title="No team members in this venue" />}
      {q.data && people.length > 0 && (
        <Card className="overflow-x-auto scroll-thin">
          <table className="w-full min-w-[720px] text-[12.5px]">
            <thead>
              <tr className="border-b border-line text-left">
                <th className="sticky left-0 bg-card px-4 py-3 font-medium text-mute">Team member</th>
                {courses.map((c) => (
                  <th key={c.id} className="px-3 py-3 font-medium text-mute">
                    <div className="flex flex-wrap items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: c.color }} />{c.title}{c.hidden && <Pill>Hidden</Pill>}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id} className="border-b border-line/60 last:border-0">
                  <td className="sticky left-0 bg-card px-4 py-2.5">
                    <Link href={`/staff/${p.id}`} className="flex items-center gap-2 hover:text-cinnabar">
                      <Avatar name={p.name} color={p.avatarColor} size={26} />
                      <span className="font-medium">{p.name}</span>
                    </Link>
                  </td>
                  {courses.map((c) => {
                    const cell = p.cells[c.id];
                    if (!cell) return <td key={c.id} className="px-3 py-2.5 text-mute/50">—</td>;
                    const done = cell.total > 0 && cell.done === cell.total;
                    const overdue = !done && cell.dueDate && daysUntil(cell.dueDate) < 0;
                    return (
                      <td key={c.id} className="px-3 py-2.5">
                        <Pill tone={done ? "jade" : overdue ? "red" : cell.done ? "amber" : "mute"}>
                          {done ? "Done" : `${cell.done}/${cell.total}`}{overdue ? " · overdue" : ""}
                        </Pill>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

function CourseModal({ course, onClose }: { course: Course | null; onClose: () => void }) {
  const save = useSaveCourse();
  const { venues } = useVenue();
  const [f, setF] = useState({
    title: course?.title ?? "",
    description: course?.description ?? "",
    category: course?.category ?? "Service",
    audience: course?.audience ?? "All",
    venueId: course?.venueId ?? null,
    estMinutes: course?.estMinutes ?? 15,
    required: course?.required ?? false,
    color: course?.color ?? COLORS[0],
    published: course?.published ?? true,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  return (
    <Modal
      open
      onClose={onClose}
      eyebrow="Training"
      title={course ? "Edit course" : "New course"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} disabled={!f.title} onClick={() => save.mutate({ id: course?.id, ...f }, { onSuccess: onClose })}>Save course</Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="Title"><Input value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="Yum cha trolley service" /></Field>
        <Field label="Description"><Textarea value={f.description} onChange={(e) => set("description", e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <Select value={f.category} onChange={(e) => set("category", e.target.value)}>
              {["Service", "Kitchen", "Safety", "Compliance", "Systems", "Culture", "General"].map((c) => <option key={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Audience">
            <Select value={f.audience} onChange={(e) => set("audience", e.target.value)}>
              {["All", "FOH", "Kitchen", "Management"].map((c) => <option key={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Course venue"><Select aria-label="Course venue" value={f.venueId ?? 0} onChange={(e) => set("venueId", Number(e.target.value) || null)}><option value={0}>All venues</option>{venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Field>
          <Field label="Estimated minutes"><Input type="number" min={1} value={f.estMinutes} onChange={(e) => set("estMinutes", Number(e.target.value))} /></Field>
          <Field label="Colour">
            <div className="flex h-9 items-center gap-1.5">
              {COLORS.map((c) => (
                <button key={c} onClick={() => set("color", c)} className={cn("size-6 rounded-full ring-offset-2 ring-offset-card", f.color === c && "ring-2 ring-ink")} style={{ background: c }} aria-label={c} />
              ))}
            </div>
          </Field>
        </div>
        <div className="flex items-center justify-between rounded-[10px] border border-line px-3 py-2.5 text-[13px]">Required for everyone <Toggle checked={f.required} onChange={(v) => set("required", v)} /></div>
        <div className="flex items-center justify-between rounded-[10px] border border-line px-3 py-2.5 text-[13px]">Published <Toggle checked={f.published} onChange={(v) => set("published", v)} /></div>
        {!course && <p className="text-[12px] text-mute">After saving, open the course to add modules, videos and quiz questions.</p>}
      </div>
    </Modal>
  );
}

function AssignModal({ course, onClose }: { course: Course; onClose: () => void }) {
  const dir = useDirectory();
  const assign = useAssignCourse();
  const { venues } = useVenue();
  const [picked, setPicked] = useState<string[]>([]);
  const [due, setDue] = useState("");
  const [venueFilter, setVenueFilter] = useState<number | 0>(0);
  const people = (dir.data ?? []).filter((p) => canSeeCourseAudience(p.role, course.audience) && (!venueFilter || p.venueIds.includes(venueFilter)));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return (
    <Modal
      open
      onClose={onClose}
      eyebrow="Assign course"
      title={course.title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={assign.isPending} disabled={!picked.length} onClick={() => assign.mutate({ courseId: course.id, userIds: picked, dueDate: due || null }, { onSuccess: onClose })}>
            Assign to {picked.length || ""}
          </Button>
        </>
      }
    >
      <div className="mb-4 grid grid-cols-2 gap-3">
        <Field label="Venue">
          <Select value={venueFilter} onChange={(e) => setVenueFilter(Number(e.target.value))}>
            <option value={0}>All my venues</option>
            {venues.map((v) => <option key={v.id} value={v.id}>{v.shortName}</option>)}
          </Select>
        </Field>
        <Field label="Due date (optional)"><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
      </div>
      <div className="mb-2 flex justify-between text-[12px] text-mute">
        <span>{people.length} people</span>
        <button className="font-medium text-ink hover:text-cinnabar" onClick={() => setPicked(people.map((p) => p.id))}>Select all</button>
      </div>
      {dir.isLoading && <Loading />}
      <div className="max-h-72 space-y-1 overflow-y-auto scroll-thin">
        {people.map((p) => (
          <label key={p.id} className="flex cursor-pointer items-center gap-3 rounded-[10px] px-2 py-2 hover:bg-paper-2">
            <input type="checkbox" aria-label={p.name} checked={picked.includes(p.id)} onChange={() => toggle(p.id)} className="accent-[var(--cinnabar)]" />
            <Avatar name={p.name} color={p.avatarColor} size={28} />
            <span className="flex-1 text-[13px] font-medium">{p.name}</span>
            <span className="text-[11.5px] text-mute">{p.position}</span>
          </label>
        ))}
      </div>
    </Modal>
  );
}
