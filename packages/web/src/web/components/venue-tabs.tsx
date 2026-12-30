import { useMe } from "@/lib/me";
import { cn } from "@/lib/utils";
import { useVenue } from "@/lib/venue";

/** For pages that need one concrete venue: shows tabs and keeps the sidebar switcher in sync. */
export function VenueTabs({ allowAll = false }: { allowAll?: boolean }) {
  const me = useMe();
  if (me.teamViews && me.role === "staff") allowAll = false;
  const { venues, venueId, setVenueId, firstVenueId } = useVenue();
  const current = allowAll ? venueId : firstVenueId;
  if (venues.length < 2) return null;
  const items = [...(allowAll ? [{ id: null as number | null, shortName: "All venues", brand: "group" }] : []), ...venues];
  return (
    <div className="inline-flex flex-wrap rounded-[11px] border border-line bg-paper-2/70 p-1">
      {items.map((v) => (
        <button
          key={v.id ?? "all"}
          onClick={() => setVenueId(v.id)}
          className={cn(
            "flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12.5px] font-medium transition",
            current === v.id ? "bg-card text-ink shadow-sm" : "text-mute hover:text-ink",
          )}
        >
          <span className="size-1.5 rounded-full" style={{ background: v.brand === "davids" ? "#160F3F" : v.brand === "group" ? "#B8924A" : "#D7261E" }} />
          {v.shortName}
        </button>
      ))}
    </div>
  );
}
