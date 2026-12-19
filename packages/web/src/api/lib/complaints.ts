import { ORPCError } from "@orpc/server";
import { and, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { db } from "../database";
import { customerComplaints, profiles, userVenues } from "../database/schema";
import { pushConfigured, sendPush } from "./push";
import type { Me } from "./permissions";

export const canManageComplaints = (me: Me) => me.role === "manager" || me.role === "admin";

export function needComplaints(me: Me) {
  if (!canManageComplaints(me)) throw new ORPCError("FORBIDDEN");
}

export async function currentComplaints(venueIds: number[]) {
  const open = and(inArray(customerComplaints.venueId, venueIds), ne(customerComplaints.status, "resolved"));
  const [count, rows] = await Promise.all([
    db.$count(customerComplaints, open),
    db.select({ id: customerComplaints.id, venueId: customerComplaints.venueId, happenedOn: customerComplaints.happenedOn, status: customerComplaints.status })
      .from(customerComplaints).where(open)
      .orderBy(sql`CASE WHEN ${customerComplaints.status} = 'new' THEN 0 ELSE 1 END`, desc(customerComplaints.createdAt), desc(customerComplaints.id)).limit(8),
  ]);
  return { count, rows };
}

export async function complaintRecipients(venueId: number) {
  const assigned = db.select({ id: userVenues.userId }).from(userVenues).where(eq(userVenues.venueId, venueId));
  const people = await db.select({ id: profiles.userId }).from(profiles).where(and(eq(profiles.active, true), or(
    eq(profiles.role, "admin"), and(eq(profiles.role, "manager"), inArray(profiles.userId, assigned)),
  )));
  return people.map((p) => p.id);
}

export async function notifyNewComplaint(id: number, venueId: number) {
  if (!pushConfigured) return;
  await sendPush(await complaintRecipients(venueId), {
    title: "New customer complaint",
    body: "A new complaint needs review. Open Customer Complaint to follow up.",
    url: `/complaints/${id}`,
    tag: `customer-complaint-${id}`,
  });
}
