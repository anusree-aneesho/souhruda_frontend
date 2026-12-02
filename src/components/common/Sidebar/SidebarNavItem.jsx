// src/components/common/Sidebar/SidebarNavItem.jsx
import { NavLink } from "react-router-dom";

const TONES = {
  danger: "bg-red-100 text-red-600",
  warning: "bg-amber-100 text-amber-800",
};

export default function SidebarNavItem({ label, icon: Icon, path, badge, badgeTone = "danger", forceActive }) {
  return (
    <NavLink
      to={path}
      end={path === "/"}
      className={({ isActive }) => {
        const active = forceActive ?? isActive;
        return `flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
          active
            ? "bg-teal-600 text-white"
            : "text-gray-600 hover:bg-gray-100"
        }`;
      }}
    >
      <span className="flex items-center gap-3">
        <Icon size={18} />
        {label}
      </span>
      {badge > 0 && (
        <span className={`text-xs font-semibold px-1.5 py-0.5 rounded-full ${TONES[badgeTone]}`}>
          {badge > 99 ? "99+" : badge}
        </span>
      )}
    </NavLink>
  );
}