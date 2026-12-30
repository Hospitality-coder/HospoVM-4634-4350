import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type VenueLite = { id: number; name: string; shortName: string; brand: string; slug: string };

type Ctx = {
  venues: VenueLite[];
  /** null = whole group */
  venueId: number | null;
  setVenueId: (id: number | null) => void;
  venue: VenueLite | null;
  /** Concrete venue for pages that need one (roster, inventory, checklists). */
  firstVenueId: number;
};

const VenueCtx = createContext<Ctx | null>(null);
const KEY = "otg_venue";

export function VenueProvider({ venues, children, venueOnly = false }: { venues: VenueLite[]; children: ReactNode; venueOnly?: boolean }) {
  const [venueId, setRaw] = useState<number | null>(() => {
    const v = Number(localStorage.getItem(KEY));
    return v && venues.some((x) => x.id === v) ? v : (venueOnly || venues.length === 1) ? venues[0]?.id ?? null : null;
  });
  const setVenueId = (id: number | null) => {
    if (id == null && venueOnly) id = venues[0]?.id ?? null;
    setRaw(id);
    if (id) localStorage.setItem(KEY, String(id));
    else localStorage.removeItem(KEY);
  };
  const venue = venues.find((v) => v.id === venueId) ?? null;

  useEffect(() => {
    document.documentElement.dataset.brand = venue?.brand === "davids" ? "davids" : "ot";
  }, [venue]);

  const value = useMemo(
    () => ({ venues, venueId, setVenueId, venue, firstVenueId: venueId ?? venues[0]?.id ?? 0 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [venues, venueId, venue, venueOnly],
  );
  return <VenueCtx.Provider value={value}>{children}</VenueCtx.Provider>;
}

export function useVenue() {
  const c = useContext(VenueCtx);
  if (!c) throw new Error("useVenue outside provider");
  return c;
}
