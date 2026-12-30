import { Redirect, Route, Switch, useLocation } from "wouter";
import type { ComponentType } from "react";
import { AgentFeedback } from "@runablehq/website-runtime";
import { Provider } from "./components/provider";
import { Toaster } from "./components/toaster";
import { Shell } from "./components/shell";
import { Loading } from "./components/ui/kit";
import { Locked } from "./components/locked";
import { useMeQuery } from "./queries/me";
import { errCode } from "./lib/api";
import { canOpenUsersAccess, MeProvider, useMe } from "./lib/me";
import { VenueProvider } from "./lib/venue";
import type { ModuleKey } from "../shared/modules";
import { restoreRoute, useRememberRoute } from "./lib/route-memory";

import Login from "./pages/login";
import StaffPrivacy from "./pages/staff-privacy";
import ChangePassword from "./pages/change-password";
import Billing, { Paywall } from "./pages/billing";
import Dashboard from "./pages/dashboard";
import Sales from "./pages/sales";
import Roster from "./pages/roster";
import Staff from "./pages/staff";
import StaffDetail from "./pages/staff-detail";
import MyOnboarding from "./pages/onboarding";
import OnboardingReview from "./pages/onboarding-review";
import Training from "./pages/training";
import CoursePlayer from "./pages/course";
import Complaints from "./pages/complaints";
import Compliance from "./pages/compliance";
import ProductSalesPage from "./pages/product-sales";
import Checklists from "./pages/checklists";
import Events from "./pages/events";
import Leave from "./pages/leave";
import Announcements from "./pages/announcements";
import Procedures from "./pages/procedures";
import Chat from "./pages/chat";
import Account from "./pages/account";
import Soon from "./pages/soon";
import AdminActivityLog from "./pages/admin/activity-log";
import AdminUsers from "./pages/admin/users";
import AdminSettings from "./pages/admin/settings";
import AdminHelp from "./pages/admin/help";
import AdminOnboarding from "./pages/admin/onboarding";
import AdminIntegrations from "./pages/admin/integrations";

// Before the router reads the address: undo an app shell reloading us at "/" (e.g. on rotation).
restoreRoute();

/** Route guard: module must be at least "view" (or admin-only). */
function guard(Comp: ComponentType, mod?: ModuleKey, adminOnly?: boolean) {
  return function Guarded() {
    const me = useMe();
    if (adminOnly && me.role !== "admin") return <Locked reason="admin" />;
    if (mod === "onboarding" && me.role === "staff") return <Locked reason="permission" />;
    if (mod && me.perms[mod] === "none") return <Locked reason={me.onboardingLocked ? "onboarding" : "permission"} />;
    return <Comp />;
  };
}

function Home() {
  const me = useMe();
  if (me.onboardingLocked) return <Redirect to="/onboarding" />;
  if (me.perms.dashboard === "none") return <Redirect to="/roster" />;
  return <Dashboard />;
}

function ComplaintRoute({ params }: { params?: { id?: string } }) {
  const me = useMe();
  if (me.role !== "admin" && me.role !== "manager") return <Locked reason="permission" />;
  const id = params?.id === undefined ? undefined : Number(params.id);
  if (id !== undefined && (!Number.isSafeInteger(id) || id <= 0)) return <Redirect to="/complaints" />;
  return <Complaints id={id} />;
}

function UsersAccess() {
  return canOpenUsersAccess(useMe()) ? <AdminUsers /> : <Locked reason="permission" />;
}

function AppRoutes() {
  const [location] = useLocation();
  useRememberRoute(location);
  return (
    <Shell>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/sales" component={guard(Sales, "sales")} />
        <Route path="/roster" component={guard(Roster, "roster")} />
        <Route path="/staff" component={guard(Staff, "staff")} />
        <Route path="/staff/:id" component={guard(StaffDetail, "staff")} />
        <Route path="/onboarding" component={MyOnboarding} />
        <Route path="/onboarding/review" component={guard(OnboardingReview, "onboarding")} />
        <Route path="/training" component={guard(Training, "training")} />
        <Route path="/training/:id" component={CoursePlayer} />
        <Route path="/complaints/:id" component={ComplaintRoute} />
        <Route path="/complaints" component={ComplaintRoute} />
        <Route path="/compliance" component={guard(Compliance, "compliance")} />
        <Route path="/inventory" component={ProductSalesPage} />
        <Route path="/checklists" component={guard(Checklists, "checklists")} />
        <Route path="/events" component={guard(Events, "events")} />
        <Route path="/leave" component={guard(Leave, "leave")} />
        <Route path="/announcements" component={guard(Announcements, "announcements")} />
        <Route path="/procedures" component={guard(Procedures, "procedures")} />
        <Route path="/chat" component={guard(Chat, "chat")} />
        <Route path="/account" component={Account} />
        <Route path="/soon/:key" component={Soon} />
        <Route path="/billing" component={guard(Billing, undefined, true)} />
        <Route path="/admin/activity-log" component={guard(AdminActivityLog, undefined, true)} />
        <Route path="/admin/users" component={UsersAccess} />
        <Route path="/admin/settings" component={guard(AdminSettings, undefined, true)} />
        <Route path="/admin/help" component={guard(AdminHelp, undefined, true)} />
        <Route path="/admin/onboarding" component={guard(AdminOnboarding, undefined, true)} />
        <Route path="/admin/integrations" component={guard(AdminIntegrations, "integrations")} />
        <Route path="/login">
          <Redirect to="/" />
        </Route>
        <Route>
          <Locked reason="missing" />
        </Route>
      </Switch>
    </Shell>
  );
}

function Gate() {
  const me = useMeQuery();
  if (me.isLoading) return <Loading label="Opening the teahouse…" className="min-h-screen" />;
  if (me.isError || !me.data) {
    const code = errCode(me.error);
    if (code === "UNAUTHORIZED" || !me.data) return <Login />;
  }
  const data = me.data;
  if (data.mustChangePassword) return <ChangePassword />;
  return (
    <MeProvider me={data}>
      <VenueProvider venues={data.venues} venueOnly={data.teamViews && data.role === "staff"}>{data.workspace.active ? <AppRoutes /> : <Paywall />}</VenueProvider>
    </MeProvider>
  );
}

function App() {
  return (
    <Provider>
      <Switch>
        <Route path="/staff-privacy" component={StaffPrivacy} />
        <Route component={Gate} />
      </Switch>
      <Toaster />
      {/* Do not remove — off by default, activated by parent iframe via postMessage */}
      {import.meta.env.DEV && <AgentFeedback />}
    </Provider>
  );
}

export default App;
