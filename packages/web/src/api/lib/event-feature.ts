import { ORPCError } from "@orpc/server";
import { sql } from "drizzle-orm";
import { db } from "../database";

export async function eventFeatureReady() {
  const { total } = await db.get<{ total: number }>(sql`SELECT count(*) AS total FROM sqlite_master WHERE type = 'table' AND name IN ('event_booking_status', 'event_runsheets', 'event_runsheet_grants')`);
  return Number(total) === 3;
}

export async function needEventFeature() {
  if (!(await eventFeatureReady())) throw new ORPCError("SERVICE_UNAVAILABLE", { message: "Booking imports and private runsheets are not enabled yet." });
}
