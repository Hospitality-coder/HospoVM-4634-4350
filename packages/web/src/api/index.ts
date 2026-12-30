import { coursePdfStream } from "./routes/course-pdf-stream";
import type { RouterClient } from "@orpc/server";
import { createApp } from "./__core/app";
import { auth } from "./auth";
import { ping } from "./routes/ping";
import { me } from "./routes/me";
import { billing } from "./routes/billing";
import { adminUsers } from "./routes/admin-users";
import { adminSettings } from "./routes/admin-settings";
import { roster } from "./routes/roster";
import { rosterImport } from "./routes/roster-import";
import { rosterPdfs, rosterPdfStream } from "./routes/roster-pdfs";
import { staff } from "./routes/staff";
import { inventory } from "./routes/inventory";
import { training } from "./routes/training";
import { onboarding } from "./routes/onboarding";
import { adminHelp } from "./routes/admin-help";
import { onboardingAdmin } from "./routes/onboarding-admin";
import { dashboard } from "./routes/dashboard";
import { sales } from "./routes/sales";
import { productSales } from "./routes/product-sales";
import { announcements } from "./routes/announcements";
import { sops } from "./routes/sops";
import { chat } from "./routes/chat";
import { checklists } from "./routes/checklists";
import { events } from "./routes/events";
import { eventImport } from "./routes/event-import";
import { eventRunsheets as eventRunsheet } from "./routes/event-runsheets";
import { leave } from "./routes/leave";
import { push } from "./routes/push";
import { account } from "./routes/account";
import { complaints } from "./routes/complaints";
import { activityLog } from "./routes/activity-log";
import { upload } from "./routes/upload";

// API features are oRPC procedures, one file per feature in ./routes/.
export const router = {
  ping,
  me,
  billing,
  adminUsers,
  adminSettings,
  roster: { ...roster, ...rosterImport, ...rosterPdfs },
  staff,
  inventory,
  training,
  onboarding,
  onboardingAdmin,
  adminHelp,
  dashboard,
  sales,
  productSales,
  announcements,
  sops,
  chat,
  checklists,
  events,
  eventImport,
  eventRunsheet,
  leave,
  push,
  account,
  upload,
  complaints,
  activityLog,
};

export type AppRouter = typeof router;
/** Typed client for the router — used by the web and mobile api clients. */
export type AppRouterClient = RouterClient<AppRouter>;

const app = createApp(router);
app.get("/api/training/modules/:moduleId/pdf/:pdfId", coursePdfStream);
app.get("/api/roster/pdfs/:venueId/:week/:team", rosterPdfStream);
// No public sign-up: admin creates accounts server-side.
app.post("/api/auth/sign-up/*", (c) => c.json({ message: "Sign-up is disabled." }, 403));
app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));

export default app;
