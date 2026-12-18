/**
 * Resets the database to demo data. Run from packages/web:
 *   bun --env-file=../../.env src/api/seed.ts
 */
import { sql } from "drizzle-orm";
import { db } from "./database";
import * as s from "./database/schema";
import { auth } from "./auth";
import { today, addDays, weekStart } from "./lib/dates";
import { INTERNAL_EMAIL_DOMAIN, normalizeLoginName } from "../shared/identity";
import {
  VENUES, PEOPLE, MILESTONES, COURSES, JOURNEYS, SUPPLIERS, ITEMS, CHECKLISTS, SOPS, ANNOUNCEMENTS, CHAT, EVENTS, INTEGRATIONS,
} from "./seed-data";

const PASSWORD = "Teahouse2026!";
const COLORS = ["#D7261E", "#B8924A", "#2F6B57", "#160F3F", "#8C5A3C", "#5E6B7A", "#A23B5C", "#C98A1B"];
let seed = 42;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];

async function wipe() {
  const tables = [
    "onboarding_progress", "onboarding_assignments", "onboarding_history", "onboarding_steps", "onboarding_journeys",
    "messages", "chat_members", "chat_groups", "announcement_reads", "announcements", "sop_docs", "sop_channels",
    "checklist_runs", "checklists", "events", "daily_sales", "integrations",
    "module_completions", "course_assignments", "course_modules", "courses", "certifications",
    "stock_movements", "stock_levels", "inventory_items", "suppliers",
    "staff_milestones", "milestones", "shifts", "permissions", "user_venues", "profiles",
    "push_subscriptions", "session", "account", "verification", "user", "venues", "settings", "access_codes", "workspace",
  ];
  for (const t of tables) await db.run(sql.raw(`DELETE FROM "${t}"`));
}

async function main() {
  console.log("Wiping…");
  await wipe();
  const t = today();

  await db.insert(s.workspace).values({ id: 1, name: "Oriental Teahouse Group", accessMode: "none" });
  // Founders code is kept for a future paid tier; the base plan is currently $0 (see shared/pricing.ts).
  await db.insert(s.accessCodes).values({ code: "OTG-FOUNDERS-2026", label: "Founders — free ongoing access", maxUses: 1 });

  const vs = await db.insert(s.venues).values(VENUES).returning();
  const vid = (slug: string) => vs.find((v) => v.slug === slug)!.id;

  /* People */
  const ctx = await auth.$context;
  const hash = await ctx.password.hash(PASSWORD);
  const uid: Record<string, string> = {};
  for (const [i, [name, local, role, position, department, rate, type, vlist]] of PEOPLE.entries()) {
    const id = crypto.randomUUID();
    uid[local] = id;
    // Staff sign in with their full legal name — no email needed.
    const email = `${id}@${INTERNAL_EMAIL_DOMAIN}`;
    await db.insert(s.user).values({ id, name, email, emailVerified: true, username: normalizeLoginName(name), displayUsername: name });
    await db.insert(s.account).values({ id: crypto.randomUUID(), accountId: id, providerId: "credential", userId: id, password: hash });
    await db.insert(s.profiles).values({
      userId: id, role, position, department, hourlyRate: rate || 45, employmentType: type,
      startDate: addDays(t, local === "newstarter" ? -3 : -60 - Math.floor(rnd() * 700)),
      primaryVenueId: vid(vlist[0]), avatarColor: COLORS[i % COLORS.length],
    });
    await db.insert(s.userVenues).values(vlist.map((v) => ({ userId: id, venueId: vid(v) })));
  }
  const staffIds = PEOPLE.filter((p) => p[2] !== "admin").map((p) => uid[p[1]]);
  const peopleAt = (slug: string) => PEOPLE.filter((p) => p[7].includes(slug) && p[2] !== "admin");

  /* Milestones */
  const ms = await db.insert(s.milestones).values(MILESTONES.map((m, i) => ({ ...m, sortOrder: i }))).returning();
  for (const p of PEOPLE) {
    if (p[2] === "admin" || p[1] === "newstarter") continue;
    const relevant = ms.filter((m) => !m.department || m.department === p[4]);
    const n = p[2] === "manager" ? relevant.length : 2 + Math.floor(rnd() * (relevant.length - 2));
    const rows = relevant.slice(0, n).map((m) => ({ userId: uid[p[1]], milestoneId: m.id, status: "completed", progress: 100 }));
    if (relevant[n]) rows.push({ userId: uid[p[1]], milestoneId: relevant[n].id, status: "in_progress", progress: 30 + Math.floor(rnd() * 50) });
    await db.insert(s.staffMilestones).values(rows);
  }

  /* Courses */
  const courseId: Record<string, number> = {};
  const modsByCourse: Record<number, number[]> = {};
  for (const c of COURSES) {
    const { modules, ...rest } = c;
    const [row] = await db.insert(s.courses).values(rest).returning();
    courseId[c.title] = row.id;
    const mrows = await db.insert(s.courseModules).values(modules.map((m, i) => ({ courseId: row.id, sortOrder: i, title: m.title, content: m.content, videoUrl: m.videoUrl ?? null, quiz: m.quiz ?? null }))).returning();
    modsByCourse[row.id] = mrows.map((m) => m.id);
  }
  for (const id of staffIds) {
    const required = COURSES.filter((c) => c.required).map((c) => courseId[c.title]);
    const extra = rnd() > 0.5 ? [courseId["Tea Knowledge 101"]] : [];
    await db.insert(s.courseAssignments).values([...required, ...extra].map((courseId) => ({ courseId, userId: id, dueDate: addDays(t, 14), assignedBy: uid.admin })));
    if (id === uid.newstarter) continue;
    for (const cid of [...required, ...extra]) {
      const mods = modsByCourse[cid];
      const k = rnd() > 0.3 ? mods.length : Math.floor(rnd() * mods.length);
      if (k) await db.insert(s.moduleCompletions).values(mods.slice(0, k).map((moduleId) => ({ userId: id, moduleId, score: 100 })));
    }
  }

  /* Certifications */
  for (const p of PEOPLE) {
    if (p[2] === "admin" || p[1] === "newstarter") continue;
    const types = ["Food Safety Handler", ...(p[4] === "Bar" || p[4] === "FOH" || p[2] === "manager" ? ["RSA"] : []), ...(p[2] === "manager" ? ["Food Safety Supervisor", "First Aid"] : [])];
    await db.insert(s.certifications).values(types.map((type) => {
      const exp = addDays(t, Math.floor(rnd() * 500) - 40);
      return { userId: uid[p[1]], type, number: `VIC-${Math.floor(100000 + rnd() * 899999)}`, issuedAt: addDays(exp, -1095), expiresAt: exp, verified: rnd() > 0.2 };
    }));
  }

  /* Onboarding journeys */
  const jIds: number[] = [];
  const stepIds: Record<number, number[]> = {};
  for (const [i, j] of JOURNEYS.entries()) {
    const [row] = await db.insert(s.onboardingJourneys).values({ name: j.name, description: j.description, color: j.color, stageOrder: i === 0 ? 1 : 0 }).returning();
    jIds.push(row.id);
    const steps = await db.insert(s.onboardingSteps).values(j.steps.map((st, i) => ({
      journeyId: row.id, sortOrder: i, type: st.type, title: st.title, body: st.body, links: st.links ?? [],
      videoUrl: st.videoUrl ?? null, courseId: st.course ? courseId[st.course] : null, quiz: st.quiz ?? null,
    }))).returning();
    stepIds[row.id] = steps.map((x) => x.id);
  }
  const [foh] = jIds;
  await db.insert(s.onboardingAssignments).values({ userId: uid.staff, journeyId: foh, status: "approved", approvedBy: uid["manager.sy"], approvedAt: new Date(Date.now() - 40 * 864e5), startedAt: new Date(Date.now() - 50 * 864e5) });
  await db.insert(s.onboardingProgress).values(stepIds[foh].map((stepId, i) => ({ userId: uid.staff, stepId, status: "done", score: JOURNEYS[0].steps[i].type === "quiz" ? 100 : null, signature: JOURNEYS[0].steps[i].type === "acknowledge" ? "Jason Tran" : null })));
  await db.insert(s.onboardingAssignments).values({ userId: uid.newstarter, journeyId: foh, status: "in_progress", startedAt: new Date(Date.now() - 3 * 864e5) });
  await db.insert(s.onboardingProgress).values([
    { userId: uid.newstarter, stepId: stepIds[foh][0], status: "done" },
    { userId: uid.newstarter, stepId: stepIds[foh][1], status: "done" },
    { userId: uid.newstarter, stepId: stepIds[foh][2], status: "done", signature: "Emily Nguyen" },
  ]);
  const onbMilestone = ms.find((m) => m.title === "Onboarding complete")!;
  await db.insert(s.staffMilestones).values({ userId: uid.staff, milestoneId: onbMilestone.id, status: "completed", progress: 100, signedOffBy: uid["manager.sy"] }).onConflictDoNothing();

  /* Inventory */
  const sups = await db.insert(s.suppliers).values(SUPPLIERS).returning();
  const items = await db.insert(s.inventoryItems).values(ITEMS.map(([name, category, unit, unitCost, si]) => ({ name, category, unit, unitCost, supplierId: sups[si].id, sku: `OT-${name.slice(0, 3).toUpperCase()}${Math.floor(rnd() * 900 + 100)}` }))).returning();
  for (const v of vs) {
    await db.insert(s.stockLevels).values(items.map((it, i) => {
      const par = ITEMS[i][5] * (v.slug === "davids" ? 0.8 : 1);
      const ratio = rnd() < 0.18 ? 0.2 + rnd() * 0.5 : 0.9 + rnd() * 0.8;
      return { itemId: it.id, venueId: v.id, par, onHand: Math.round(par * ratio * 10) / 10, lastCountedAt: new Date(Date.now() - Math.floor(rnd() * 5) * 864e5) };
    }));
    await db.insert(s.stockMovements).values(items.slice(0, 8).map((it) => ({ itemId: it.id, venueId: v.id, type: pick(["receive", "waste", "count"]), qty: Math.round(rnd() * 10 + 1), userId: staffIds[0], note: "Seeded", createdAt: new Date(Date.now() - Math.floor(rnd() * 7) * 864e5) })));
  }

  /* Roster: this week (published) and next week (draft) */
  const ws = weekStart(t);
  const tmpl: Record<string, [string, string, string][]> = {
    FOH: [["11:00", "16:00", "Floor"], ["17:00", "22:30", "Floor"], ["11:30", "21:00", "Floor"]],
    Kitchen: [["10:00", "15:30", "Steam"], ["16:00", "22:30", "Wok"], ["09:30", "17:30", "Prep"]],
    Bar: [["17:00", "23:00", "Bar"]], Tea: [["10:30", "17:00", "Tea bar"]], Management: [["10:00", "18:30", "Manager"], ["15:00", "23:00", "Manager"]],
  };
  for (const v of vs) {
    const rows: (typeof s.shifts.$inferInsert)[] = [];
    for (const p of peopleAt(v.slug)) {
      for (let d = -14; d < 14; d++) {
        if (rnd() < (p[6] === "Full-time" ? 0.2 : 0.45)) continue;
        const [start, end, station] = pick(tmpl[p[4]] ?? tmpl.FOH);
        rows.push({ venueId: v.id, userId: uid[p[1]], date: addDays(ws, d), start, end, station, breakMins: 30, published: d < 9 });
      }
    }
    // make sure demo staff have upcoming shifts
    if (v.slug === "south-yarra") {
      for (const d of [0, 1, 3, 5]) {
        rows.push({ venueId: v.id, userId: uid.newstarter, date: addDays(t, d), start: "17:00", end: "22:00", station: "Floor (buddy shift)", breakMins: 30, published: true });
        rows.push({ venueId: v.id, userId: uid.staff, date: addDays(t, d + 1), start: "11:00", end: "17:00", station: "Floor", breakMins: 30, published: true });
      }
    }
    await db.insert(s.shifts).values(rows);
  }

  /* Sales: 60 days */
  const base: Record<string, number> = { "south-yarra": 3900, cbd: 4700, davids: 3600 };
  for (const v of vs) {
    const rows = [];
    for (let d = 60; d >= 1; d--) {
      const date = addDays(t, -d);
      const dow = new Date(date + "T00:00:00Z").getUTCDay();
      const mult = dow === 5 || dow === 6 ? 1.45 : dow === 0 ? 1.25 : dow === 1 ? 0.75 : 1;
      const revenue = Math.round(base[v.slug] * mult * (0.85 + rnd() * 0.3));
      rows.push({ venueId: v.id, date, revenue, covers: Math.round(revenue / (v.slug === "davids" ? 68 : 52)), source: "nomni" });
    }
    await db.insert(s.dailySales).values(rows);
  }

  /* Checklists */
  const cls = await db.insert(s.checklists).values(CHECKLISTS.map((c) => ({ ...c, venueId: null }))).returning();
  for (const v of vs) {
    for (let d = 1; d <= 6; d++) {
      for (const c of cls) {
        const answers = Object.fromEntries(c.items.map((i) => [i.id, rnd() > 0.08 ? "yes" : pick(["no", "na"])]));
        await db.insert(s.checklistRuns).values({ checklistId: c.id, venueId: v.id, date: addDays(t, -d), userId: peopleAt(v.slug)[0] ? uid[peopleAt(v.slug)[0][1]] : null, answers, status: "submitted", submittedAt: new Date(Date.now() - d * 864e5) });
      }
    }
  }

  /* SOPs */
  for (const [i, c] of SOPS.entries()) {
    const [ch] = await db.insert(s.sopChannels).values({ name: c.name, description: c.description, icon: c.icon, managersOnly: c.managersOnly, sortOrder: i }).returning();
    await db.insert(s.sopDocs).values(c.docs.map(([title, body]) => ({ channelId: ch.id, title, body, authorId: uid.admin })));
  }

  /* Announcements */
  for (const [i, a] of ANNOUNCEMENTS.entries()) {
    const [row] = await db.insert(s.announcements).values({ title: a.title, body: a.body, pinned: a.pinned, venueId: a.venue ? vid(a.venue) : null, authorId: uid.admin, createdAt: new Date(Date.now() - i * 2 * 864e5) }).returning();
    const readers = staffIds.filter(() => rnd() > 0.45);
    if (readers.length) await db.insert(s.announcementReads).values(readers.map((userId) => ({ announcementId: row.id, userId })));
  }

  /* Chat */
  for (const g of CHAT) {
    const [grp] = await db.insert(s.chatGroups).values({ name: g.name, color: g.color, createdBy: uid.admin, description: g.venue ? "Venue team chat" : "Venue managers" }).returning();
    const members = g.venue ? peopleAt(g.venue).map((p) => uid[p[1]]) : PEOPLE.filter((p) => p[2] !== "staff").map((p) => uid[p[1]]);
    const all = [...new Set([...members, uid.admin])];
    await db.insert(s.chatMembers).values(all.map((userId) => ({ groupId: grp.id, userId })));
    for (const [i, body] of g.msgs.entries()) {
      await db.insert(s.messages).values({ groupId: grp.id, userId: all[i % all.length], body, createdAt: new Date(Date.now() - (g.msgs.length - i) * 3600e3) });
    }
  }

  /* Events */
  await db.insert(s.events).values(EVENTS.map(({ venue, day, ...e }) => ({ ...e, venueId: vid(venue), date: addDays(t, day), notes: "Set menu confirmed. Dietaries: 2 vegetarian, 1 gluten-free." })));

  /* Integrations */
  await db.insert(s.integrations).values(INTEGRATIONS.map((i) => ({ ...i, status: i.key === "excel" ? "connected" : "not_connected", config: {} })));

  console.log(`Seeded ${PEOPLE.length} people across ${vs.length} venues. Password: ${PASSWORD}`);
}

await main();
process.exit(0);
