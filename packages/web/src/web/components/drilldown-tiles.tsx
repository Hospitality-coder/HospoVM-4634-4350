import { ChevronRight, MapPin } from "lucide-react";
import { Empty } from "@/components/ui/kit";
import { cn } from "@/lib/utils";

export type DrillChoice = { id: string; label: string; count?: number };

export function DrillTiles({ title, choices, onPick, variant = "compact" }: { title: string; choices: DrillChoice[]; onPick: (id: string) => void; variant?: "compact" | "venue" }) {
  const venue = variant === "venue";
  return <section className="mb-5">
    <h2 className="mb-2 font-display text-[24px] font-semibold">{title}</h2>
    {choices.length ? <div className={cn("grid", venue ? "max-w-5xl auto-rows-fr grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4" : "gap-2 sm:grid-cols-2 lg:grid-cols-3")}>
      {choices.map((choice) => {
        const count = choice.count != null && <span className="tnum rounded-full bg-paper-2 px-2 py-0.5 text-xs text-mute">{choice.count}</span>;
        const arrow = <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-mute" />;
        return <button key={choice.id} type="button" onClick={() => onPick(choice.id)} className={cn("flex min-w-0 rounded-[14px] border border-line bg-card text-left text-[14px] font-semibold transition hover:border-gold/70 focus-visible:outline-2 focus-visible:outline-gold", venue ? "min-h-[120px] flex-col items-start justify-between gap-3 p-3 hover:bg-paper-2/40 sm:p-4" : "min-h-14 items-center gap-3 px-4")}>
          {venue ? <>
            <span className="flex w-full items-center justify-between gap-2"><span className="grid size-8 shrink-0 place-items-center rounded-lg bg-paper-2 text-cinnabar"><MapPin aria-hidden="true" className="size-4" /></span>{arrow}</span>
            <span className="leading-snug [overflow-wrap:anywhere]">{choice.label}</span>
            {count}
          </> : <><span className="flex-1 py-2">{choice.label}</span>{count}{arrow}</>}
        </button>;
      })}
    </div> : <Empty title="No matching entries" body="Try another status, go back a level, or search by name." />}
  </section>;
}

export function DrillPath({ root, path, onBack }: { root: string; path: string[]; onBack: (depth: number) => void }) {
  if (!path.length) return null;
  return <nav aria-label="Browse path" className="mb-3 flex flex-wrap items-center gap-1 text-[13px] text-mute">
    {[root, ...path].map((label, i) => <span key={i} className="flex items-center gap-1">
      {i > 0 && <ChevronRight className="size-3" />}
      {i < path.length ? <button type="button" className="rounded px-1 font-medium text-ink hover:underline" onClick={() => onBack(i)}>{label}</button> : <span aria-current="location" className="px-1">{label}</span>}
    </span>)}
  </nav>;
}
