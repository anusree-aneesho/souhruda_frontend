// src/components/common/Sidebar/Sidebar.jsx
import { useState } from "react";
import SidebarLogo from "./SidebarLogo";
import SidebarNavItem from "./SidebarNavItem";
import SidebarFooterHint from "./SidebarFooterHint";
import SidebarNavDropdown from "./SidebarNavDropdown";
import ConfirmModal from "../Modal/ConfirmModal";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../../../Context/AuthContext";
import useSidebarCounts from "../../../hooks/useSidebarCounts"; // adjust path to where you create the hook
import { REPORT_CATEGORIES } from "../../Reports/reportConfig";
import { LogOut } from "lucide-react";
import {
  LayoutDashboard,
  ClipboardList,
  MapPin,
  FlaskConical,
  Users,
  Clock,
  Settings,
  Receipt,
  UserCog,
  Package,
  Beaker,
  BarChart3,
  TrendingUp,
  SlidersHorizontal,
  FileText,
} from "lucide-react";

// Roles that can see Statistics and Reports in the sidebar
const ANALYTICS_ROLES = ["super_admin", "superadmin", "admin", "accountant", "lab_incharge"];

const allNavItems = [
  { label: "Dashboard", icon: LayoutDashboard, path: "/" },
  { label: "Patients", icon: Users, path: "/patients" },
  { label: "Lab Orders", icon: ClipboardList, path: "/lab-orders" },
  { label: "Home Collection", icon: MapPin, path: "/home-collection" },
  // { label: "Front Office", icon: UserCog, path: "/staff" },
  // { label: "Lab Assistant", icon: Beaker, path: "/lab-assistants" },
  { label: "Test Master", icon: FlaskConical, path: "/test-master" },
  { label: "Follow-ups", icon: Clock, path: "/follow-ups" },
  { label: "Statistics", icon: BarChart3, path: "/statistics", roles: ANALYTICS_ROLES },
  { label: "Demand Forecast", icon: TrendingUp, path: "/demand-forecast", roles: ["admin", "super_admin", "superadmin"] },
  // Reports is rendered separately below as a dropdown, not a flat link.
];

// One sidebar sub-item per category — NOT per individual report.
// Clicking a category opens its report list as page content (ReportItemGrid),
// not further sidebar nesting.
const reportSubItems = REPORT_CATEGORIES.map((category) => ({
  label: category.title,
  path: `/reports/${category.key}`,
  icon: category.icon,
}));

// `roles` = who can see the item. Leave it out to show the item to everyone.
const settingsSubItems = [
  {
    label: "Lab Settings",
    path: "/settings/lab-settings",
    icon: Beaker,
  },
  {
    label: "GST Settings",
    path: "/settings/gst",
    icon: Receipt,
  },
  {
    label: "Staff Management",
    path: "/settings/staff-management",
    icon: UserCog,
    roles: ["admin", "super_admin", "superadmin"],
  },
  {
    label: "Test Configuration",
    path: "/settings/test-configuration",
    icon: SlidersHorizontal,
  },
  // {
  //   label: "Stock",
  //   path: "/settings/stock",
  //   icon: Package,
  // },
];

export default function Sidebar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  // Counts come from the database via one lightweight endpoint, e.g.
  // { followUpsOverdue, pendingResults, homeCollectionsUnassigned }.
  // The hook should return zeros while loading or on error so no badge shows.
  const counts = useSidebarCounts();

  // Badge = items that need action, not totals. Hidden automatically at 0
  // (SidebarNavItem renders the badge only when the count is above 0).
  // danger = overdue / deadline risk, warning = needs action but not late.
  const badgeByPath = {
    "/follow-ups": { badge: counts?.followUpsOverdue ?? 0, badgeTone: "danger" },
    "/lab-orders": { badge: counts?.pendingResults ?? 0, badgeTone: "warning" },
    "/home-collection": { badge: counts?.homeCollectionsUnassigned ?? 0, badgeTone: "danger" },
  };

  const fromDashboard =
    pathname.startsWith("/lab-orders") &&
    new URLSearchParams(search).get("from") === "dashboard";

  // Normalise so "Super Admin", "super-admin" and "super_admin" all match
  const role = String(user?.role ?? "")
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, "_");

  const canSeeReports = ANALYTICS_ROLES.includes(role);

  const navItems = allNavItems.filter((item) => !item.roles || item.roles.includes(role));

  const visibleSettingsItems = settingsSubItems.filter(
    (item) => !item.roles || item.roles.includes(role)
  );

  function handleLogout() {
    setShowLogoutConfirm(false);
    logout();
    navigate("/login", { replace: true });
  }

  return (
    <aside className="sticky top-0 h-screen w-64 shrink-0 border-r border-gray-200 bg-white flex flex-col">
      <SidebarLogo />

      <nav className="flex-1 px-3 space-y-1 overflow-y-auto">
        {navItems.map(({ roles, ...item }) => (
          <SidebarNavItem
            key={item.path}
            {...item}
            {...badgeByPath[item.path]}
            forceActive={fromDashboard ? item.path === "/" : undefined}
          />
        ))}

        {canSeeReports && (
          <SidebarNavDropdown
            label="Reports"
            icon={FileText}
            basePath="/reports"
            children={reportSubItems}
          />
        )}

        <SidebarNavDropdown
          label="Settings"
          icon={Settings}
          basePath="/settings"
          children={visibleSettingsItems}
        />
      </nav>

      <div className="px-3 pb-2">
        <button
          onClick={() => setShowLogoutConfirm(true)}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-red-500 hover:bg-red-50 transition-colors cursor-pointer"
        >
          <LogOut size={18} />
          Log out
        </button>
      </div>

      <SidebarFooterHint />

      {showLogoutConfirm && (
        <ConfirmModal
          variant="simple"
          title="Log Out"
          message="Are you sure you want to log out?"
          confirmLabel="Log Out"
          onConfirm={handleLogout}
          onClose={() => setShowLogoutConfirm(false)}
        />
      )}
    </aside>
  );
}