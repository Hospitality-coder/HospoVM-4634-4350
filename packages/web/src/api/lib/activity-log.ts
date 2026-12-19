import { eq, sql } from "drizzle-orm";
import { db } from "../database";
import {
  announcements, customerComplaints, events, leaveRequests, managerActivity, shifts, user,
} from "../database/schema";
import type { ACTIVITY_AREAS } from "../../shared/activity-log";
import { validTakingsDate } from "../../shared/takings";
import { today } from "./dates";
import type { Me } from "./permissions";

type Area = (typeof ACTIVITY_AREAS)[number];
type Data = Record<string, unknown>;
const data = (v: unknown): Data => v && typeof v === "object" && !Array.isArray(v) ? v as Data : {};
const id = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null;
const date = (v: unknown) => typeof v === "string" && validTakingsDate(v) ? v : null;
const save = (i: Data) => id(i.id) ? "Edited" : "Created";
type Rule = {
  area: Area;
  record: string;
  action: string | ((i: Data, o: Data) => string);
  idKey?: string;
  dateKey?: string;
  target?: "userId" | "id";
  venueFrom?: (i: Data, o: Data) => number | null;
  lookup?: (i: Data) => Promise<number | null>;
  skip?: (i: Data, o: Data) => boolean;
  count?: (i: Data, o: Data) => number | null;
};
const rule = (area: Area, record: string, action: Rule["action"], rest: Omit<Rule, "area" | "record" | "action"> = {}): Rule => ({ area, record, action, ...rest });

// Only these business mutations are audited. Never stringify request/response data.
// IDs, validated dates and fixed labels are deliberately used instead of titles, notes or contents.
const rules = new Map(Object.entries({
  "roster.arrangeLane": rule("Roster", "Roster lane", (i) => i.action === "hide" ? "Hidden" : i.action === "restore" ? "Restored" : "Reordered", { dateKey: "weekStart", target: "userId", skip: (_i, o) => o.changed === false }),
  "roster.create": rule("Roster", "Shift", "Created", { dateKey: "date", target: "userId" }),
  "roster.update": rule("Roster", "Shift", "Edited", { dateKey: "date", target: "userId" }),
  "roster.remove": rule("Roster", "Shift", "Removed", { lookup: async (i) => {
    const [r] = await db.select({ venueId: shifts.venueId }).from(shifts).where(eq(shifts.id, id(i.id) ?? -1)); return r?.venueId ?? null;
  } }),
  "roster.publish": rule("Roster", "Roster week", "Published", { dateKey: "weekStart", skip: (_i, o) => o.published === 0 }),
  "roster.copyPrevious": rule("Roster", "Roster week", "Copied", { dateKey: "weekStart", skip: (_i, o) => o.copied === 0 }),
  "roster.importApply": rule("Roster", "Roster import", "Imported", { count: (_i, o) => id(o.added), skip: (_i, o) => o.added === 0 && !o.removed && !o.staffCreated }),
  "events.save": rule("Functions & Events", "Booking", save, { dateKey: "date" }),
  "events.remove": rule("Functions & Events", "Booking", "Removed", { lookup: bookingVenue }),
  "eventImport.saveImport": rule("Functions & Events", "Booking import", "Imported", { count: (_i, o) => id(o.saved), skip: (_i, o) => o.saved === 0, venueFrom: (_i, o) => Array.isArray(o.venues) && o.venues.length === 1 ? id(o.venues[0]) : null }),
  "eventRunsheet.setAccess": rule("Functions & Events", "Runsheet access", (i) => i.allowed === true ? "Granted" : "Revoked", { target: "userId" }),
  "eventRunsheet.attach": rule("Functions & Events", "Runsheet for booking", "Attached", { idKey: "eventId", venueFrom: (i) => id(i.venue) }),
  "eventRunsheet.remove": rule("Functions & Events", "Runsheet for booking", "Removed", { idKey: "eventId", lookup: bookingVenue }),
  "checklists.save": rule("Work Checklists", "Checklist setup", save, { skip: (_i, o) => o.changed === false }),
  "checklists.remove": rule("Work Checklists", "Checklist setup", "Removed", { skip: (_i, o) => o.changed === false }),
  "checklists.saveRun": rule("Work Checklists", "Checklist run", (i) => i.submit === true ? "Submitted" : "Saved draft", { idKey: "checklistId", dateKey: "date" }),
  "leave.create": rule("Leave", "Leave request", (_i, o) => o.status === "approved" ? "Created and approved" : "Created"),
  "leave.update": rule("Leave", "Leave request", "Edited"),
  "leave.cancel": rule("Leave", "Leave request", "Cancelled", { lookup: leaveVenue }),
  "leave.decide": rule("Leave", "Leave request", (i) => i.decision === "approved" ? "Approved" : "Declined", { lookup: leaveVenue }),
  "training.saveCourse": rule("Training", "Course", save),
  "training.setHidden": rule("Training", "Course", (i) => i.hidden === true ? "Hidden" : "Restored"),
  "training.deleteCourse": rule("Training", "Course", "Removed"),
  "training.saveModule": rule("Training", "Course module", save),
  "training.deleteModule": rule("Training", "Course module", "Removed"),
  "training.assign": rule("Training", "Course", "Assigned", { idKey: "courseId", count: (i) => Array.isArray(i.userIds) ? id(i.userIds.length) : null }),
  "training.saveCert": rule("Compliance", "Certificate", save, { target: "userId" }),
  "training.submitMine": rule("Compliance", "Certificate", "Submitted"),
  "training.verifyCert": rule("Compliance", "Certificate", (i) => i.verified === true ? "Verified" : "Verification removed"),
  "training.deleteCert": rule("Compliance", "Certificate", "Removed"),
  "onboarding.assign": rule("Journeys", "Journey", "Assigned", { idKey: "journeyId", target: "userId" }),
  "onboarding.changeStaffStage": rule("Journeys", "Journey stage", "Changed", { idKey: "journeyId", target: "userId" }),
  "onboarding.approve": rule("Journeys", "Journey", "Approved", { idKey: "journeyId", target: "userId" }),
  "onboarding.sendBack": rule("Journeys", "Journey step", "Sent back", { idKey: "stepId", target: "userId" }),
  "onboarding.restart": rule("Journeys", "Journey", "Restarted", { idKey: "journeyId", target: "userId" }),
  "onboardingAdmin.saveJourney": rule("Journeys", "Journey setup", save),
  "onboardingAdmin.setActive": rule("Journeys", "Journey setup", (i) => i.active === true ? "Activated" : "Deactivated"),
  "onboardingAdmin.duplicate": rule("Journeys", "Journey setup", "Duplicated"),
  "onboardingAdmin.deleteJourney": rule("Journeys", "Journey setup", "Removed"),
  "onboardingAdmin.saveStep": rule("Journeys", "Journey step", save),
  "onboardingAdmin.deleteStep": rule("Journeys", "Journey step", "Removed"),
  "onboardingAdmin.reorder": rule("Journeys", "Journey steps", "Reordered", { idKey: "journeyId" }),
  "staff.updateMilestone": rule("Staff & Progress", "Staff milestone", "Edited", { idKey: "milestoneId", target: "userId" }),
  "staff.updateProfile": rule("Staff & Progress", "Staff profile", "Edited", { target: "id" }),
  "staff.saveMilestone": rule("Staff & Progress", "Milestone setup", save),
  "staff.deleteMilestone": rule("Staff & Progress", "Milestone setup", "Removed"),
  "inventory.move": rule("Inventory", "Inventory movement", "Recorded", { idKey: "itemId" }),
  "inventory.count": rule("Inventory", "Stock count", "Recorded", { skip: (i) => Array.isArray(i.counts) && !i.counts.length }),
  "inventory.setPar": rule("Inventory", "Item par level", "Edited", { idKey: "itemId" }),
  "inventory.saveItem": rule("Inventory", "Item setup", save),
  "inventory.archiveItem": rule("Inventory", "Item setup", "Archived"),
  "inventory.saveSupplier": rule("Inventory", "Supplier setup", save),
  "inventory.importRows": rule("Inventory", "Inventory import", "Imported"),
  "sales.save": rule("Sales & Revenue", "Daily takings", "Saved", { dateKey: "date" }),
  "sales.saveImport": rule("Sales & Revenue", "Takings import", "Imported", { count: (_i, o) => id(o.savedRows) }),
  "productSales.save": rule("Product Sales", "Product sales import", "Imported", { count: (_i, o) => id(o.savedRows) }),
  "complaints.create": rule("Customer Complaints", "Complaint", "Created", { dateKey: "happenedOn" }),
  "complaints.update": rule("Customer Complaints", "Complaint", (i) => i.status === "resolved" ? "Resolved" : "Updated", { lookup: async (i) => {
    const [r] = await db.select({ venueId: customerComplaints.venueId }).from(customerComplaints).where(eq(customerComplaints.id, id(i.id) ?? -1)); return r?.venueId ?? null;
  } }),
  "announcements.save": rule("Announcements", "Announcement", save, { venueFrom: (_i, o) => id(o.venueId) }),
  "announcements.remove": rule("Announcements", "Announcement", "Removed", { lookup: async (i) => {
    const [r] = await db.select({ venueId: announcements.venueId }).from(announcements).where(eq(announcements.id, id(i.id) ?? -1)); return r?.venueId ?? null;
  } }),
  "sops.notify": rule("Procedures & SOPs", "Procedure", "Notified staff", { idKey: "docId" }),
  "sops.saveChannel": rule("Procedures & SOPs", "Procedure channel", save),
  "sops.deleteChannel": rule("Procedures & SOPs", "Procedure channel", "Removed"),
  "sops.saveDoc": rule("Procedures & SOPs", "Procedure", save),
  "sops.deleteDoc": rule("Procedures & SOPs", "Procedure", "Removed"),
  "chat.saveGroup": rule("Team Chat", "Chat group setup", save),
  "chat.deleteGroup": rule("Team Chat", "Chat group setup", "Removed"),
  "adminUsers.create": rule("Users & Access", "Account", "Created"),
  "adminUsers.update": rule("Users & Access", "Account", "Edited", { target: "id" }),
  "adminUsers.setPermissions": rule("Users & Access", "Account permissions", "Edited", { target: "id" }),
  "adminUsers.resetPassword": rule("Users & Access", "Account password", "Reset"),
  "adminUsers.bulkSetPassword": rule("Users & Access", "Account passwords", "Reset"),
  "adminUsers.setActive": rule("Users & Access", "Account", (i) => i.active === true ? "Activated" : "Deactivated", { target: "id" }),
  "adminSettings.setPasswordPolicy": rule("Group Settings", "Password policy", "Edited"),
  "adminSettings.setRoleDefaults": rule("Group Settings", "Default role permissions", "Edited"),
  "adminSettings.setModulesEnabled": rule("Group Settings", "Enabled modules", "Edited"),
  "adminSettings.updateVenue": rule("Group Settings", "Venue setup", "Edited", { venueFrom: (i) => id(i.id) }),
  "adminSettings.updateIntegration": rule("Group Settings", "Integration setup", "Edited"),
}));

async function bookingVenue(i: Data) {
  const [r] = await db.select({ venueId: events.venueId }).from(events).where(eq(events.id, id(i.eventId ?? i.id) ?? -1));
  return r?.venueId ?? null;
}

async function leaveVenue(i: Data) {
  const [r] = await db.select({ venueId: leaveRequests.venueId }).from(leaveRequests).where(eq(leaveRequests.id, id(i.id) ?? -1));
  return r?.venueId ?? null;
}

export async function activityLogReady() {
  const row = await db.get<{ total: number }>(sql`SELECT count(*) AS total FROM sqlite_master WHERE type = 'table' AND name = 'manager_activity'`);
  return Number(row.total) > 0;
}

export async function prepareActivity(me: Me, path: readonly string[], input: unknown) {
  if (me.role !== "manager") return;
  const key = path.join(".");
  const r = rules.get(key);
  if (!r) return;
  const i = data(input);
  try {
    if (!await activityLogReady()) return;
  } catch {
    console.error(`[activity-log] Storage check failed for ${key}`);
    return;
  }
  const lookupVenue = r.lookup ? await r.lookup(i).catch(() => {
    console.error(`[activity-log] Venue lookup failed for ${key}`);
    return null;
  }) : null;

  // Invoked only once the business handler succeeds. Do not fail or replay a successful edit
  // if the separate audit write fails. Never include payloads or SQL parameters in diagnostics.
  return async (output: unknown) => {
    try {
      const o = data(output);
      if (o.ok === false || r.skip?.(i, o)) return;
      const occurredAt = new Date();
      const ref = r.idKey ? id(i[r.idKey]) : (id(o.id) ?? id(i.id));
      const recordDate = r.dateKey ? date(i[r.dateKey] ?? o[r.dateKey]) : null;
      const target = r.target ? i[r.target] : null;
      let name: string | undefined;
      if (typeof target === "string" && target.length && target.length <= 200) {
        const [account] = await db.select({ name: user.name }).from(user).where(eq(user.id, target)).catch(() => []);
        name = account?.name;
      }
      const count = r.count?.(i, o);
      const venueCount = key === "eventImport.saveImport" && Array.isArray(o.venues) && o.venues.length > 1 ? o.venues.length : null;
      await db.insert(managerActivity).values({
        actorId: me.id, actorName: me.name, occurredAt, melbourneDate: today(occurredAt), area: r.area,
        action: typeof r.action === "function" ? r.action(i, o) : r.action,
        record: [r.record + (ref ? ` #${ref}` : ""), name, recordDate, count ? `${count} ${count === 1 ? "entry" : "entries"}` : null, venueCount ? `${venueCount} venues` : null].filter(Boolean).join(" · "),
        venueId: r.venueFrom ? r.venueFrom(i, o) : id(o.venueId) ?? id(i.venueId) ?? lookupVenue,
      });
    } catch {
      console.error(`[activity-log] Could not record ${key}`);
    }
  };
}
