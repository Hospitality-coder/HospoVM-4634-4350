import { ORPCError } from "@orpc/server";
import { and, desc, eq, gte, lt, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { ACTIVITY_AREAS } from "../../shared/activity-log";
import { validTakingsDate } from "../../shared/takings";
import { member } from "../middleware/auth";
import { db } from "../database";
import { managerActivity as log, venues } from "../database/schema";
import { activityLogReady } from "../lib/activity-log";
import { needAdmin } from "../lib/permissions";

const day = z.string().refine(validTakingsDate, "Use a valid calendar date.");
const pageSize = 30;

export const activityLog = {
  list: member.input(z.object({
    manager: z.string().trim().max(120).optional(),
    area: z.enum(ACTIVITY_AREAS).optional(),
    from: day.optional(),
    to: day.optional(),
    before: z.number().int().positive().optional(),
  })).handler(async ({ context, input }) => {
    needAdmin(context.me);
    if (input.from && input.to && input.from > input.to) {
      throw new ORPCError("BAD_REQUEST", { message: "The end date must be on or after the start date." });
    }
    if (!await activityLogReady()) {
      throw new ORPCError("SERVICE_UNAVAILABLE", { message: "Activity logging has not been enabled in this workspace yet." });
    }
    const rows = await db.select({
      id: log.id, manager: log.actorName, occurredAt: log.occurredAt, area: log.area, action: log.action,
      record: log.record, venueId: log.venueId, venue: venues.shortName,
    }).from(log).leftJoin(venues, eq(log.venueId, venues.id)).where(and(
      input.manager ? sql`instr(lower(${log.actorName}), lower(${input.manager})) > 0` : undefined,
      input.area ? eq(log.area, input.area) : undefined,
      input.from ? gte(log.melbourneDate, input.from) : undefined,
      input.to ? lte(log.melbourneDate, input.to) : undefined,
      input.before ? lt(log.id, input.before) : undefined,
    )).orderBy(desc(log.id)).limit(pageSize + 1);
    return { entries: rows.slice(0, pageSize), next: rows.length > pageSize ? rows[pageSize - 1].id : null };
  }),
};
