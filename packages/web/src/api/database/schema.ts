import type { ProfileTeam, RosterTeam } from "../../shared/teams";
import { COMPLAINT_STATUSES } from "../../shared/complaints";
import type { JourneyQuestion, JourneyResource } from "../../shared/journey-step";
import type { JourneyPosition } from "../../shared/journey-position";
import { sqliteTable, text, integer, real, primaryKey, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth-schema";

export * from "./auth-schema";

const now = () => new Date();
const ts = (name: string) => integer(name, { mode: "timestamp_ms" });

/* ───────────── Workspace, billing & settings ───────────── */

export const workspace = sqliteTable("workspace", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
  ownerUserId: text("owner_user_id"),
  /** "none" | "code" | "subscription" */
  accessMode: text("access_mode").notNull().default("none"),
  accessCode: text("access_code"),
  accessGrantedAt: ts("access_granted_at"),
  updatedAt: ts("updated_at").$defaultFn(now),
});

export const accessCodes = sqliteTable("access_codes", {
  code: text("code").primaryKey(),
  label: text("label").notNull(),
  maxUses: integer("max_uses").notNull().default(1),
  uses: integer("uses").notNull().default(0),
  expiresAt: ts("expires_at"),
  createdAt: ts("created_at").$defaultFn(now),
});

/** Key/value JSON settings: modulesEnabled, roleDefaults, targets */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
});

/* ───────────── Venues, people & permissions ───────────── */

export const venues = sqliteTable("venues", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  shortName: text("short_name").notNull(),
  /** "oriental" | "davids" */
  brand: text("brand").notNull(),
  address: text("address"),
  phone: text("phone"),
  email: text("email"),
  labourTarget: real("labour_target").notNull().default(30),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
});

export const profiles = sqliteTable("profiles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  /** "admin" | "manager" | "staff" */
  role: text("role").notNull().default("staff"),
  position: text("position").notNull().default("Team Member"),
  /** FOH | Kitchen | Bar | Tea | Management */
  department: text("department").notNull().default("FOH"),
  team: text("team").$type<ProfileTeam>(),
  phone: text("phone"),
  hourlyRate: real("hourly_rate"),
  employmentType: text("employment_type").notNull().default("Casual"),
  startDate: text("start_date"),
  primaryVenueId: integer("primary_venue_id").references(() => venues.id),
  avatarColor: text("avatar_color").notNull().default("#B8924A"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  mustChangePassword: integer("must_change_password", { mode: "boolean" }).notNull().default(false),
  createdAt: ts("created_at").$defaultFn(now),
});

export const userVenues = sqliteTable(
  "user_venues",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    venueId: integer("venue_id")
      .notNull()
      .references(() => venues.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.venueId] })],
);

/** Per-user overrides of role defaults. level: none | view | edit */
export const permissions = sqliteTable(
  "permissions",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    module: text("module").notNull(),
    level: text("level").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.module] })],
);

/* ───────────── Roster ───────────── */

export const shifts = sqliteTable("shifts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  venueId: integer("venue_id")
    .notNull()
    .references(() => venues.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  date: text("date").notNull(),
  start: text("start").notNull(),
  end: text("end").notNull(),
  breakMins: integer("break_mins").notNull().default(30),
  station: text("station").notNull().default("Floor"),
  published: integer("published", { mode: "boolean" }).notNull().default(false),
  notes: text("notes"),
  /** Highlighted duty from the roster sheet: runner | function | training. */
  duty: text("duty"),
});

export const rosterLaneLayouts = sqliteTable("roster_lane_layouts", {
  venueId: integer("venue_id").notNull().references(() => venues.id, { onDelete: "cascade" }),
  weekStart: text("week_start").notNull(),
  staffOrder: text("staff_order", { mode: "json" }).$type<string[]>().notNull(),
  hiddenStaff: text("hidden_staff", { mode: "json" }).$type<string[]>().notNull(),
}, (t) => [primaryKey({ columns: [t.venueId, t.weekStart] })]);

export const rosterPostedVisibility = sqliteTable("roster_posted_visibility", {
  venueId: integer("venue_id").notNull().references(() => venues.id, { onDelete: "cascade" }),
  weekStart: text("week_start").notNull(),
  hiddenStaff: text("hidden_staff", { mode: "json" }).$type<string[]>().notNull(),
}, (t) => [primaryKey({ columns: [t.venueId, t.weekStart] })]);

export const rosterPdfs = sqliteTable("roster_pdfs", {
  venueId: integer("venue_id").notNull().references(() => venues.id, { onDelete: "cascade" }),
  weekStart: text("week_start").notNull(),
  team: text("team").$type<RosterTeam>().notNull(),
  key: text("object_key").notNull(),
  filename: text("filename").notNull(),
  size: integer("size").notNull(),
  postedAt: integer("posted_at").notNull(),
}, (t) => [primaryKey({ columns: [t.venueId, t.weekStart, t.team] })]);

/* ───────────── Progress tracker ───────────── */

export const milestones = sqliteTable("milestones", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  description: text("description"),
  /** Stage grouping on the path, e.g. "Induction", "Floor", "Tea Mastery" */
  stage: text("stage").notNull(),
  department: text("department"),
  sortOrder: integer("sort_order").notNull().default(0),
  icon: text("icon").notNull().default("star"),
});

export const staffMilestones = sqliteTable(
  "staff_milestones",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    milestoneId: integer("milestone_id")
      .notNull()
      .references(() => milestones.id, { onDelete: "cascade" }),
    /** "in_progress" | "completed" */
    status: text("status").notNull(),
    progress: integer("progress").notNull().default(0),
    note: text("note"),
    signedOffBy: text("signed_off_by"),
    updatedAt: ts("updated_at").$defaultFn(now),
  },
  (t) => [primaryKey({ columns: [t.userId, t.milestoneId] })],
);

/* ───────────── Inventory ───────────── */

export const suppliers = sqliteTable("suppliers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  contact: text("contact"),
  email: text("email"),
  phone: text("phone"),
  leadDays: integer("lead_days").notNull().default(2),
});

export const inventoryItems = sqliteTable("inventory_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  category: text("category").notNull(),
  unit: text("unit").notNull(),
  unitCost: real("unit_cost").notNull().default(0),
  sku: text("sku"),
  supplierId: integer("supplier_id").references(() => suppliers.id, { onDelete: "set null" }),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
});

export const stockLevels = sqliteTable(
  "stock_levels",
  {
    itemId: integer("item_id")
      .notNull()
      .references(() => inventoryItems.id, { onDelete: "cascade" }),
    venueId: integer("venue_id")
      .notNull()
      .references(() => venues.id, { onDelete: "cascade" }),
    onHand: real("on_hand").notNull().default(0),
    par: real("par").notNull().default(0),
    lastCountedAt: ts("last_counted_at"),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.venueId] })],
);

export const stockMovements = sqliteTable("stock_movements", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  itemId: integer("item_id")
    .notNull()
    .references(() => inventoryItems.id, { onDelete: "cascade" }),
  venueId: integer("venue_id")
    .notNull()
    .references(() => venues.id, { onDelete: "cascade" }),
  /** count | receive | waste | transfer_in | transfer_out */
  type: text("type").notNull(),
  qty: real("qty").notNull(),
  note: text("note"),
  userId: text("user_id"),
  createdAt: ts("created_at").$defaultFn(now),
});

/* ───────────── Training & compliance ───────────── */

export const courses = sqliteTable("courses", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  description: text("description"),
  category: text("category").notNull().default("General"),
  audience: text("audience").notNull().default("All"),
  estMinutes: integer("est_minutes").notNull().default(15),
  required: integer("required", { mode: "boolean" }).notNull().default(false),
  color: text("color").notNull().default("#D7261E"),
  published: integer("published", { mode: "boolean" }).notNull().default(true),
  venueId: integer("venue_id").references(() => venues.id, { onDelete: "set null" }),
  createdAt: ts("created_at").$defaultFn(now),
});

export const hiddenCourses = sqliteTable("hidden_courses", {
  courseId: integer("course_id").primaryKey().references(() => courses.id, { onDelete: "cascade" }),
});

export type QuizQuestion = { q: string; options: string[]; answer: number };

export const courseModules = sqliteTable("course_modules", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  courseId: integer("course_id")
    .notNull()
    .references(() => courses.id, { onDelete: "cascade" }),
  sortOrder: integer("sort_order").notNull().default(0),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  videoUrl: text("video_url"),
  quiz: text("quiz", { mode: "json" }).$type<QuizQuestion[]>(),
});

export const moduleCompletions = sqliteTable(
  "module_completions",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    moduleId: integer("module_id")
      .notNull()
      .references(() => courseModules.id, { onDelete: "cascade" }),
    score: integer("score"),
    completedAt: ts("completed_at").$defaultFn(now),
  },
  (t) => [primaryKey({ columns: [t.userId, t.moduleId] })],
);

export const courseAssignments = sqliteTable(
  "course_assignments",
  {
    courseId: integer("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    dueDate: text("due_date"),
    assignedBy: text("assigned_by"),
  },
  (t) => [primaryKey({ columns: [t.courseId, t.userId] })],
);

export const certifications = sqliteTable("certifications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  number: text("number"),
  issuedAt: text("issued_at"),
  expiresAt: text("expires_at"),
  verified: integer("verified", { mode: "boolean" }).notNull().default(false),
  /** Who added the record (staff self-submissions show here). */
  submittedBy: text("submitted_by"),
  submittedAt: ts("submitted_at"),
  verifiedBy: text("verified_by"),
  verifiedAt: ts("verified_at"),
});

/* ───────────── Communication ───────────── */

export const announcements = sqliteTable("announcements", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  body: text("body").notNull(),
  venueId: integer("venue_id").references(() => venues.id, { onDelete: "cascade" }),
  pinned: integer("pinned", { mode: "boolean" }).notNull().default(false),
  authorId: text("author_id"),
  createdAt: ts("created_at").$defaultFn(now),
});

export const announcementReads = sqliteTable(
  "announcement_reads",
  {
    announcementId: integer("announcement_id")
      .notNull()
      .references(() => announcements.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    readAt: ts("read_at").$defaultFn(now),
  },
  (t) => [primaryKey({ columns: [t.announcementId, t.userId] })],
);

/** Web Push subscriptions — one per device/browser a user enabled notifications on. */
export const pushSubscriptions = sqliteTable("push_subscriptions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  device: text("device"),
  createdAt: ts("created_at").$defaultFn(now),
  lastUsedAt: ts("last_used_at"),
});

export const sopChannels = sqliteTable("sop_channels", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  description: text("description"),
  icon: text("icon").notNull().default("book"),
  managersOnly: integer("managers_only", { mode: "boolean" }).notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const sopDocs = sqliteTable("sop_docs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  channelId: integer("channel_id")
    .notNull()
    .references(() => sopChannels.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  body: text("body").notNull(),
  authorId: text("author_id"),
  updatedAt: ts("updated_at").$defaultFn(now),
});

export const chatGroups = sqliteTable("chat_groups", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  description: text("description"),
  color: text("color").notNull().default("#D7261E"),
  createdBy: text("created_by"),
  createdAt: ts("created_at").$defaultFn(now),
});

export const chatMembers = sqliteTable(
  "chat_members",
  {
    groupId: integer("group_id")
      .notNull()
      .references(() => chatGroups.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Member turned off phone alerts for this group (they still see messages in the app). */
    muted: integer("muted", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] })],
);

export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  groupId: integer("group_id")
    .notNull()
    .references(() => chatGroups.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  createdAt: ts("created_at").$defaultFn(now),
});

/* ───────────── Attachments (chat, announcements, certificates, course PDFs) ───────────── */

export const customerComplaints = sqliteTable("customer_complaints", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  venueId: integer("venue_id").notNull().references(() => venues.id),
  happenedOn: text("happened_on").notNull(),
  complaint: text("complaint").notNull(),
  status: text("status", { enum: COMPLAINT_STATUSES }).notNull().default("new"),
  response: text("response"),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: ts("created_at").notNull().$defaultFn(now),
  updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
  updatedAt: ts("updated_at").notNull().$defaultFn(now),
}, (t) => [index("customer_complaints_venue_status_idx").on(t.venueId, t.status)]);

/** ownerType: message | announcement | cert | complaint | course_module · kind: image | video | audio | pdf */
export const attachments = sqliteTable("attachments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerType: text("owner_type").notNull(),
  ownerId: integer("owner_id").notNull(),
  kind: text("kind").notNull(),
  /** Object key in the bucket. */
  key: text("key").notNull(),
  /** Public URL — null for private files, which are served through gated routes or signed links. */
  url: text("url"),
  name: text("name"),
  mime: text("mime").notNull(),
  size: integer("size").notNull().default(0),
  width: integer("width"),
  height: integer("height"),
  durationSec: real("duration_sec"),
  sortOrder: integer("sort_order").notNull().default(0),
  uploadedBy: text("uploaded_by"),
  createdAt: ts("created_at").$defaultFn(now),
});

/* ───────────── Procedure notifications ───────────── */

export const sopNotices = sqliteTable("sop_notices", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  docId: integer("doc_id")
    .notNull()
    .references(() => sopDocs.id, { onDelete: "cascade" }),
  sentBy: text("sent_by"),
  message: text("message").notNull(),
  /** Human summary of who it went to, e.g. "South Yarra · Staff". */
  audienceLabel: text("audience_label").notNull(),
  recipientCount: integer("recipient_count").notNull().default(0),
  pushDevices: integer("push_devices").notNull().default(0),
  createdAt: ts("created_at").$defaultFn(now),
});

export const sopNoticeRecipients = sqliteTable(
  "sop_notice_recipients",
  {
    noticeId: integer("notice_id")
      .notNull()
      .references(() => sopNotices.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    readAt: ts("read_at"),
  },
  (t) => [primaryKey({ columns: [t.noticeId, t.userId] })],
);

/* ───────────── Checklists & events ───────────── */

export type ChecklistItem = { id: string; text: string; section: string };

export const checklists = sqliteTable("checklists", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  venueId: integer("venue_id").references(() => venues.id, { onDelete: "cascade" }),
  dueTime: text("due_time").notNull().default("09:00"),
  categories: text("categories", { mode: "json" }).$type<string[]>(),
  items: text("items", { mode: "json" }).$type<ChecklistItem[]>().notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
});

export const checklistRuns = sqliteTable("checklist_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  checklistId: integer("checklist_id")
    .notNull()
    .references(() => checklists.id, { onDelete: "cascade" }),
  venueId: integer("venue_id")
    .notNull()
    .references(() => venues.id, { onDelete: "cascade" }),
  date: text("date").notNull(),
  userId: text("user_id"),
  answers: text("answers", { mode: "json" }).$type<Record<string, string>>().notNull(),
  /** draft | submitted */
  status: text("status").notNull().default("draft"),
  submittedAt: ts("submitted_at"),
});

export const checklistRunDetails = sqliteTable("checklist_run_details", {
  runId: integer("run_id").primaryKey().references(() => checklistRuns.id, { onDelete: "cascade" }),
  checklistName: text("checklist_name").notNull(),
  items: text("items", { mode: "json" }).$type<ChecklistItem[]>().notNull(),
  answeredAt: text("answered_at", { mode: "json" }).$type<Record<string, number>>().notNull(),
  proofIds: text("proof_ids", { mode: "json" }).$type<Record<string, string>>().notNull(),
});

export const checklistProofUploads = sqliteTable("checklist_proof_uploads", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  venueId: integer("venue_id").notNull().references(() => venues.id, { onDelete: "cascade" }),
  checklistId: integer("checklist_id").notNull().references(() => checklists.id, { onDelete: "cascade" }),
  date: text("date").notNull(),
  itemId: text("item_id").notNull(),
  bytes: integer("bytes").notNull(),
  createdAt: ts("created_at").notNull(),
}, (t) => [index("checklist_proof_created_idx").on(t.createdAt)]);

export const events = sqliteTable("events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  venueId: integer("venue_id")
    .notNull()
    .references(() => venues.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  /** function | event | private */
  type: text("type").notNull().default("function"),
  date: text("date").notNull(),
  start: text("start").notNull(),
  end: text("end").notNull(),
  guests: integer("guests").notNull().default(0),
  area: text("area"),
  notes: text("notes"),
  /** Manager-only fields */
  contactName: text("contact_name"),
  contactPhone: text("contact_phone"),
  value: real("value"),
});

/* ───────────── Sales & integrations ───────────── */

export const dailySales = sqliteTable(
  "daily_sales",
  {
    venueId: integer("venue_id")
      .notNull()
      .references(() => venues.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    revenue: real("revenue").notNull(),
    covers: integer("covers").notNull().default(0),
    source: text("source").notNull().default("manual"),
  },
  (t) => [primaryKey({ columns: [t.venueId, t.date] })],
);

export const integrations = sqliteTable("integrations", {
  key: text("key").primaryKey(),
  name: text("name").notNull(),
  status: text("status").notNull().default("not_connected"),
  config: text("config", { mode: "json" }).$type<Record<string, string>>(),
  updatedAt: ts("updated_at").$defaultFn(now),
});

/* ───────────── Onboarding journeys ───────────── */

export const onboardingJourneys = sqliteTable("onboarding_journeys", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  description: text("description"),
  color: text("color").notNull().default("#D7261E"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  venueId: integer("venue_id").references(() => venues.id, { onDelete: "set null" }),
  position: text("position").$type<JourneyPosition>(),
  stageOrder: integer("stage_order").notNull().default(1),
  createdAt: ts("created_at").$defaultFn(now),
});

export const onboardingSteps = sqliteTable("onboarding_steps", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  journeyId: integer("journey_id")
    .notNull()
    .references(() => onboardingJourneys.id, { onDelete: "cascade" }),
  sortOrder: integer("sort_order").notNull().default(0),
  /** document | video | course | quiz | acknowledge */
  type: text("type").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  links: text("links", { mode: "json" }).$type<JourneyResource[]>().notNull().default([]),
  videoUrl: text("video_url"),
  courseId: integer("course_id").references(() => courses.id, { onDelete: "set null" }),
  quiz: text("quiz", { mode: "json" }).$type<JourneyQuestion[]>(),
  passMark: integer("pass_mark").notNull().default(80),
  required: integer("required", { mode: "boolean" }).notNull().default(true),
});

export const onboardingAssignments = sqliteTable("onboarding_assignments", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  journeyId: integer("journey_id")
    .notNull()
    .references(() => onboardingJourneys.id, { onDelete: "cascade" }),
  isOnboarding: integer("is_onboarding", { mode: "boolean" }).notNull().default(true),
  stageOrder: integer("stage_order").notNull().default(1),
  /** in_progress | awaiting_approval | approved */
  status: text("status").notNull().default("in_progress"),
  approvedBy: text("approved_by"),
  approvedAt: ts("approved_at"),
  note: text("note"),
  startedAt: ts("started_at").$defaultFn(now),
});

export const onboardingHistory = sqliteTable("onboarding_history", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  journeyId: integer("journey_id").notNull().references(() => onboardingJourneys.id, { onDelete: "restrict" }),
  isOnboarding: integer("is_onboarding", { mode: "boolean" }).notNull(),
  stageOrder: integer("stage_order").notNull(),
  approvedBy: text("approved_by"),
  approvedAt: ts("approved_at"),
  note: text("note"),
  startedAt: ts("started_at"),
}, (t) => [primaryKey({ columns: [t.userId, t.journeyId] }), index("onboarding_history_journey_idx").on(t.journeyId)]);

export type ArchivedJourneyStep = { id: number; title: string; status: string; score: number | null; signature: string | null; reviewerNote: string | null; completedAt: number | null; modulesDone?: number; modulesTotal?: number };

export const onboardingStageAttempts = sqliteTable("onboarding_stage_attempts", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  journeyId: integer("journey_id").notNull(),
  name: text("name").notNull(),
  stageOrder: integer("stage_order").notNull(),
  startedAt: ts("started_at"),
  approvedBy: text("approved_by"),
  approvedAt: ts("approved_at"),
  note: text("note"),
  stepSnapshot: text("step_snapshot", { mode: "json" }).$type<ArchivedJourneyStep[]>().notNull(),
  restartedAt: ts("restarted_at").notNull(),
}, (t) => [index("onboarding_stage_attempt_user_idx").on(t.userId, t.journeyId, t.restartedAt)]);

export const onboardingRetryModules = sqliteTable("onboarding_retry_modules", {
  attemptId: text("attempt_id").notNull().references(() => onboardingStageAttempts.id, { onDelete: "cascade" }),
  moduleId: integer("module_id").notNull().references(() => courseModules.id, { onDelete: "cascade" }),
  score: integer("score"),
  completedAt: ts("completed_at").notNull(),
}, (t) => [primaryKey({ columns: [t.attemptId, t.moduleId] })]);

export const onboardingProgress = sqliteTable(
  "onboarding_progress",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    stepId: integer("step_id")
      .notNull()
      .references(() => onboardingSteps.id, { onDelete: "cascade" }),
    /** done | returned */
    status: text("status").notNull().default("done"),
    score: integer("score"),
    signature: text("signature"),
    reviewerNote: text("reviewer_note"),
    completedAt: ts("completed_at").$defaultFn(now),
  },
  (t) => [primaryKey({ columns: [t.userId, t.stepId] })],
);

/* ───────────── Leave / holiday requests ───────────── */

export const leaveRequests = sqliteTable("leave_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  venueId: integer("venue_id")
    .notNull()
    .references(() => venues.id, { onDelete: "cascade" }),
  /** annual | sick | other | lunch_off | dinner_off */
  type: text("type").notNull().default("annual"),
  /** Custom name when type is "other", e.g. "Bereavement". */
  label: text("label"),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  reason: text("reason").notNull().default(""),
  /** pending | approved | declined | cancelled */
  status: text("status").notNull().default("pending"),
  decidedBy: text("decided_by").references(() => user.id, { onDelete: "set null" }),
  decidedAt: ts("decided_at"),
  decisionNote: text("decision_note"),
  /** Set when a manager / admin added the request on the staff member's behalf. */
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: ts("created_at").$defaultFn(now),
});

/* ───────────── Roster import name aliases ───────────── */

/** "Chi" on Kathy's sheet → Chi Le at South Yarra. Saved when a manager matches a name on import. */
export const rosterAliases = sqliteTable(
  "roster_aliases",
  {
    venueId: integer("venue_id")
      .notNull()
      .references(() => venues.id, { onDelete: "cascade" }),
    /** Lower-cased, single-spaced name as printed on the sheet. */
    alias: text("alias").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: ts("created_at").$defaultFn(now),
  },
  (t) => [primaryKey({ columns: [t.venueId, t.alias] })],
);

/* ───────────── Product sales snapshots (independent of daily revenue) ───────────── */

export const productSaleDays = sqliteTable("product_sale_days", {
  id: text("id").primaryKey(),
  venueId: integer("venue_id").notNull().references(() => venues.id),
  date: text("date").notNull(),
  source: text("source").notNull(),
  filename: text("filename").notNull(),
  importedBy: text("imported_by").references(() => user.id, { onDelete: "set null" }),
  importedAt: ts("imported_at").notNull().$defaultFn(now),
}, (t) => [uniqueIndex("product_sale_days_venue_date").on(t.venueId, t.date)]);

export const productSaleLines = sqliteTable("product_sale_lines", {
  id: integer("id").primaryKey(),
  dayId: text("day_id").notNull().references(() => productSaleDays.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  category: text("category").notNull(),
  group: text("product_group", { enum: ["food", "drinks", "uncategorised"] }).notNull(),
  quantityMilli: integer("quantity_milli").notNull(),
  totalCents: integer("total_cents").notNull(),
}, (t) => [index("product_sale_lines_day").on(t.dayId)]);

export const eventBookingStatus = sqliteTable("event_booking_status", {
  eventId: integer("event_id").primaryKey().notNull().references(() => events.id, { onDelete: "cascade" }),
  status: text("status", { enum: ["definite", "tentative"] }),
  functionType: text("function_type"),
});

export const eventRunsheets = sqliteTable("event_runsheets", {
  id: text("id").primaryKey().notNull(),
  eventId: integer("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
  objectKey: text("object_key").notNull().unique(),
  filename: text("filename").notNull(),
}, (t) => [index("event_runsheets_event_idx").on(t.eventId)]);

export const eventRunsheetGrants = sqliteTable("event_runsheet_grants", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  venueId: integer("venue_id").notNull().references(() => venues.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.userId, t.venueId] })]);

/* ───────────── Manager activity ───────────── */

// No cascading references: account changes or deleted records must not erase history.
export const managerActivity = sqliteTable("manager_activity", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  actorId: text("actor_id").notNull(),
  actorName: text("actor_name").notNull(),
  occurredAt: ts("occurred_at").notNull(),
  melbourneDate: text("melbourne_date").notNull(),
  area: text("area").notNull(),
  action: text("action").notNull(),
  record: text("record").notNull(),
  venueId: integer("venue_id"),
}, (t) => [index("manager_activity_day_idx").on(t.melbourneDate, t.id), index("manager_activity_area_idx").on(t.area, t.id)]);
