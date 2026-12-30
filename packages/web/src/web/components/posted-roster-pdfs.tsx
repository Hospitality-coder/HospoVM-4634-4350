import { useState } from "react";
import { ExternalLink, FileText, Upload } from "lucide-react";
import { Button, Card, ErrorNote, Field, Input, Loading, Modal, Pill, Select } from "@/components/ui/kit";
import { usePostedRosterPdfs, usePostRosterPdf } from "@/queries/roster";
import { type RosterTeam, type TeamView } from "../../shared/teams";

export function PostedRosterPdfs({ venueId, venueName, week, view }: { venueId: number; venueName: string; week: string; view: TeamView }) {
  const q = usePostedRosterPdfs(venueId, week);
  const save = usePostRosterPdf();
  const [team, setTeam] = useState<RosterTeam | "" | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const close = () => { if (!save.isPending) { setFile(null); setTeam(null); } };
  const existing = q.data?.files.find((f) => f.team === team);
  return (
    <Card className="mb-5 p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="font-display text-[25px] font-semibold leading-tight">Posted roster PDFs</h2><p className="mt-1 text-xs text-mute">{venueName} · Each team has its own PDF for this week.</p></div>
        {q.data?.canPost && <Button size="sm" variant="secondary" icon={<Upload className="size-4" />} onClick={() => { save.reset(); setTeam(view === "all" ? "" : view); }}>Post roster PDF</Button>}
      </div>
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      <div className="grid gap-2 sm:grid-cols-2">
        {q.data?.teams.filter((t) => view === "all" || t === view).map((t) => {
          const posted = q.data.files.find((f) => f.team === t);
          return <div key={t} className="flex min-w-0 items-center gap-3 rounded-xl border border-line px-3 py-3">
            <FileText className="size-4 shrink-0 text-mute" />
            <div className="min-w-0 flex-1"><Pill tone={t === "FOH" ? "red" : "jade"}>{t}</Pill><p className="mt-1 truncate text-xs text-mute" title={posted?.filename}>{posted?.filename ?? `No ${t} roster posted`}</p></div>
            {posted && <a className="flex shrink-0 items-center gap-1 text-xs font-semibold text-cinnabar hover:underline" href={`/api/roster/pdfs/${venueId}/${week}/${t}`} target="_blank" rel="noopener" aria-label={`Open ${t} roster PDF`}>Open PDF <ExternalLink className="size-3" /></a>}
          </div>;
        })}
      </div>
      {team !== null && <Modal open onClose={close} title="Post roster PDF" eyebrow="Roster" footer={<><Button variant="secondary" disabled={save.isPending} onClick={close}>Cancel</Button><Button disabled={!team || !file || file.size > 10 * 1024 * 1024} loading={save.isPending} onClick={() => team && file && save.mutate({ venueId, weekStart: week, team, file }, { onSuccess: () => { setTeam(null); setFile(null); } })}>{existing ? `Replace ${team} PDF` : team ? `Post ${team} PDF` : "Post PDF"}</Button></>}>
        <div className="space-y-4">
          <p className="text-sm text-mute">{venueName} · Week of {week}. This posts the PDF for staff to open; it doesn’t import or change shifts.</p>
          <Field label="Team"><Select aria-label="Roster PDF team" disabled={save.isPending} value={team} onChange={(e) => setTeam(e.target.value as RosterTeam | "")}><option value="" disabled>Choose team</option><option value="FOH">FOH</option><option value="BOH">BOH</option></Select></Field>
          <Field label="PDF file" hint="Up to 10 MB."><Input aria-label="PDF file" type="file" accept=".pdf,application/pdf" disabled={save.isPending} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
          {existing && <p className="text-sm text-mute">This replaces only the existing {team} PDF. The other team’s PDF stays as it is.</p>}
          {save.error && <ErrorNote error={save.error} />}
        </div>
      </Modal>}
    </Card>
  );
}
