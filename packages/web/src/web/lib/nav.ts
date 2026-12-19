import {
  LayoutDashboard, BadgeDollarSign, CalendarDays, Users, Route as RouteIcon, GraduationCap, ShieldCheck, ChartNoAxesColumnDecreasing,
  ListChecks, PartyPopper, Megaphone, BookOpen, MessagesSquare, Plug, Settings2, Search, UserCog, CreditCard, Workflow,
  ChefHat, UtensilsCrossed, Plane, PieChart, Sparkles, HeartHandshake, MessageSquareWarning, History, type LucideIcon,
} from "lucide-react";
import type { ModuleKey } from "../../shared/modules";

export type NavItem = { label: string; href: string; icon: LucideIcon; module?: ModuleKey; alternateModule?: ModuleKey; adminOnly?: boolean; managementOnly?: boolean; soon?: boolean; minLevel?: "view" | "edit" };
export type NavGroup = { title: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  {
    title: "Overview",
    items: [
      { label: "Group Dashboard", href: "/", icon: LayoutDashboard, module: "dashboard" },
      { label: "My Journey", href: "/onboarding", icon: RouteIcon },
      { label: "Sales & Revenue", href: "/sales", icon: BadgeDollarSign, module: "sales" },
    ],
  },
  {
    title: "People",
    items: [
      { label: "Roster", href: "/roster", icon: CalendarDays, module: "roster" },
      { label: "Request Holiday", href: "/leave", icon: Plane, module: "leave" },
      { label: "Staff & Progress", href: "/staff", icon: Users, module: "staff" },
      { label: "Journey Tracker", href: "/onboarding/review", icon: RouteIcon, module: "onboarding" },
      { label: "Training", href: "/training", icon: GraduationCap, module: "training" },
      { label: "Compliance", href: "/compliance", icon: ShieldCheck, module: "compliance" },
    ],
  },
  {
    title: "Operations",
    items: [
      { label: "Top Selling Products", href: "/inventory", icon: ChartNoAxesColumnDecreasing, module: "inventory", alternateModule: "sales" },
      { label: "Customer Complaint", href: "/complaints", icon: MessageSquareWarning, managementOnly: true },
      { label: "Work Checklists", href: "/checklists", icon: ListChecks, module: "checklists" },
      { label: "Functions & Events", href: "/events", icon: PartyPopper, module: "events" },
    ],
  },
  {
    title: "Team Hub",
    items: [
      { label: "Announcements", href: "/announcements", icon: Megaphone, module: "announcements" },
      { label: "Procedures & SOPs", href: "/procedures", icon: BookOpen, module: "procedures" },
      { label: "Team Chat", href: "/chat", icon: MessagesSquare, module: "chat" },
    ],
  },
  {
    title: "Admin",
    items: [
      { label: "Users & Access", href: "/admin/users", icon: UserCog },
      { label: "Activity Log", href: "/admin/activity-log", icon: History, adminOnly: true },
      { label: "Journey Builder", href: "/admin/onboarding", icon: Workflow, adminOnly: true },
      { label: "Search & Ask AI", href: "/admin/help", icon: Search, adminOnly: true },
      { label: "Group Settings", href: "/admin/settings", icon: Settings2, adminOnly: true },
      { label: "Integrations", href: "/admin/integrations", icon: Plug, module: "integrations" },
      { label: "Billing", href: "/billing", icon: CreditCard, adminOnly: true },
    ],
  },
  {
    title: "Coming soon",
    items: [
      { label: "Restaurant Operations", href: "/soon/operations", icon: ChefHat, module: "operations", soon: true },
      { label: "Functions & Catering", href: "/soon/catering", icon: UtensilsCrossed, module: "catering", soon: true },
      { label: "Food & Bev COGS", href: "/soon/cogs", icon: PieChart, module: "cogs", soon: true },
      { label: "AI Reporting", href: "/soon/ai_reports", icon: Sparkles, module: "ai_reports", soon: true },
      { label: "Customer CRM", href: "/soon/crm", icon: HeartHandshake, module: "crm", soon: true },
    ],
  },
];

/** Modules a staff member would normally have — shown locked while onboarding. */
export const STAFF_LOCKED_PREVIEW: ModuleKey[] = ["dashboard", "training", "compliance", "checklists", "events", "announcements", "procedures", "leave"];
