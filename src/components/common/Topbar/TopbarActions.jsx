// src/components/common/Topbar/TopbarActions.jsx
import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../../Context/AuthContext";
import { LogOut, KeyRound, CircleCheck, CircleAlert, Clock } from "lucide-react";
import { requestProfilePasswordResetApi } from "../../../api/api";
import ConfirmModal from "../../Patients/modals/ConfirmModal";
import BranchFilter from "../BranchFilter";
import CriticalAlertsBell from "../CriticalAlerts/CriticalAlertsBell";

function useLiveClock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

const RESET_NOTICE_STYLES = {
  success: { Icon: CircleCheck, className: "bg-teal-50 border-teal-200 text-teal-800" },
  limit: { Icon: Clock, className: "bg-amber-50 border-amber-200 text-amber-800" },
  error: { Icon: CircleAlert, className: "bg-red-50 border-red-200 text-red-700" },
};

function ResetNotice({ type, text }) {
  const { Icon, className } = RESET_NOTICE_STYLES[type];

  return (
    <div
      role="status"
      className={`mx-3 my-1 flex items-start gap-2 rounded-md border px-3 py-2 text-xs ${className}`}
    >
      <Icon size={14} className="mt-px shrink-0" />
      <span>{text}</span>
    </div>
  );
}

export default function TopbarActions() {
  const now = useLiveClock();
  const date = now.toLocaleDateString("en-GB"); // 13/08/2026
  const time = now.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  const [sendingReset, setSendingReset] = useState(false);
  const [resetNotice, setResetNotice] = useState(null); // { type, text }
  const [confirmingLogout, setConfirmingLogout] = useState(false);

  useEffect(() => {
    function handleClickOutside(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function handleLogout() {
    logout();
    navigate("/login", { replace: true });
  }

  async function handleResetPassword() {
    setSendingReset(true);
    setResetNotice(null);
    try {
      await requestProfilePasswordResetApi();
      setResetNotice({ type: "success", text: "Reset link sent to your email." });
    } catch (err) {
      setResetNotice(
        /too many/i.test(err.message)
          ? { type: "limit", text: "Too many requests. Please try again in a few minutes." }
          : { type: "error", text: err.message || "Failed to send reset link." }
      );
    } finally {
      setSendingReset(false);
    }
  }

  return (
    <div className="flex items-center gap-4">
      <BranchFilter />

      <p className="text-sm text-gray-500">
        {date} <span className="ml-1">{time}</span>
      </p>

      <CriticalAlertsBell />

      <div className="relative" ref={menuRef}>
        <button
          onClick={() => setMenuOpen((open) => !open)}
          className="h-9 w-9 rounded-full bg-teal-600 text-white flex items-center justify-center text-xs font-bold cursor-pointer hover:bg-teal-700 transition-colors"
        >
          {user?.initials || "?"}
        </button>

        {menuOpen && (
          <div className="absolute right-0 mt-2 w-56 bg-white rounded-lg shadow-lg border border-gray-100 py-2 z-20">
            <div className="px-4 py-2 border-b border-gray-100">
              <p className="text-sm font-semibold text-gray-900 truncate">{user?.name}</p>
              <p className="text-xs text-gray-400 truncate">{user?.email}</p>
              {user?.branch && (
                <p className="text-xs text-gray-400 mt-0.5">{user.branch}</p>
              )}
            </div>

            <button
              onClick={handleResetPassword}
              disabled={sendingReset}
              className="w-full flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              <KeyRound size={15} />
              {sendingReset ? "Sending..." : "Reset Password"}
            </button>

            {resetNotice && <ResetNotice {...resetNotice} />}

            <button
              onClick={() => {
                setMenuOpen(false);
                setConfirmingLogout(true);
              }}
              className="w-full flex items-center gap-2 px-4 py-2 text-sm text-red-500 hover:bg-red-50 transition-colors cursor-pointer"
            >
              <LogOut size={15} />
              Log out
            </button>
          </div>
        )}
      </div>

      {confirmingLogout && (
        <ConfirmModal
          title="Log Out"
          message="Are you sure you want to log out?"
          confirmLabel="Log Out"
          cancelLabel="Cancel"
          danger
          onConfirm={() => {
            setConfirmingLogout(false);
            handleLogout();
          }}
          onClose={() => setConfirmingLogout(false)}
        />
      )}
    </div>
  );
}