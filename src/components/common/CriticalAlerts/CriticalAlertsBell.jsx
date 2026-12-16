// src/components/common/CriticalAlerts/CriticalAlertsBell.jsx
// Bell dropdown for today's critical results (replaces static HTML bell).
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, X } from "lucide-react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  getCriticalAlertsApi,
  getCriticalAlertDetailApi,
  getTatAlertsApi,
  getNotificationsApi,
  markNotificationReadApi,
  markAllNotificationsReadApi,
} from "../../../api/insightsApi";
import startPolling from "../../../utils/startPolling";

const SEEN_KEY = "souhruda_critical_seen_ids";
const REFRESH_MS = 30_000; // pauses while the tab is hidden
const TOAST_MS = 8_000; // how long a pop-up box stays on screen
const MAX_TOASTS = 3;

// An ops alert is "seen" for the day it was shown, so it can come back tomorrow.
function tatKey(a) {
  return `tat-${a.test_id}-${a.severity}-${new Date().toISOString().slice(0, 10)}`;
}

function loadSeenIds() {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

function markSeen(ids) {
  const seen = loadSeenIds();
  for (const id of ids) seen.add(String(id));
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-200)));
  } catch {
    /* ignore */
  }
}

// Keys of pop-ups already shown in this browser tab, so a page refresh doesn't repeat them.
const TOASTED_KEY = "souhruda_toasted_keys";
function loadToasted() {
  try {
    const raw = sessionStorage.getItem(TOASTED_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}
function saveToasted(set) {
  try {
    sessionStorage.setItem(TOASTED_KEY, JSON.stringify([...set].slice(-200)));
  } catch {
    /* ignore */
  }
}

function timeAgo(iso) {
  if (!iso) return "";
  const mins = Math.max(
    0,
    Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  );
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  return `${Math.floor(mins / 60)} h ago`;
}

function DetailModal({ orderItemId, onClose }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [d, setD] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await getCriticalAlertDetailApi(orderItemId);
        if (!cancelled) setD(data);
      } catch (err) {
        if (!cancelled) setError(err.message || "Failed to load");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [orderItemId]);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[85vh] overflow-y-auto p-5">
        <div className="flex justify-between items-start mb-3">
          <div>
            <h3 className="font-semibold text-gray-900">
              {d?.test_name || "Critical result"}
            </h3>
            <p className="text-xs text-gray-400">
              {d?.category ? `${d.category} · ` : ""}Critical result
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 cursor-pointer"
          >
            ✕
          </button>
        </div>
        {loading && (
          <div className="space-y-2">
            <div className="h-10 bg-gray-100 rounded animate-pulse" />
            <div className="h-10 bg-gray-100 rounded animate-pulse" />
          </div>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
        {d && !loading && (
          <div className="space-y-3 text-sm">
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate(`/lab-orders/${d.order_no}`);
              }}
              className="font-medium text-gray-900 hover:text-teal-700 hover:underline text-left cursor-pointer"
              title="Open patient report"
            >
              {d.patient_name}
            </button>
            <p className="text-xs text-gray-400">
              Patient · {d.patient_number}
              {d.gender ? ` · ${d.gender}` : ""}
              {d.age != null ? ` · ${d.age} yrs` : ""}
            </p>
            <div className="rounded-xl bg-gray-50 p-3">
              <p className="text-xs text-gray-400">Result</p>
              <p className="text-lg font-semibold">
                {d.result_value}
                {d.unit ? ` ${d.unit}` : ""}
              </p>
            </div>
            {(d.message || d.insight) && (
              <p className="text-red-600 text-sm">{d.message || d.insight}</p>
            )}
            {d.order_no && (
              <p className="text-xs text-gray-400">Order {d.order_no}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function CriticalAlertsBell() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [detailId, setDetailId] = useState(null);
  const [seenTick, setSeenTick] = useState(0);
  const panelRef = useRef(null);
  const [tat, setTat] = useState([]);
  // Server-side bell feed: gives us read state that follows the user across devices.
  const [notifs, setNotifs] = useState([]);
  // Pop-up boxes for notifications that arrive while the page is open.
  const [toasts, setToasts] = useState([]);
  const toastedRef = useRef(null);

  const dismissToast = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.key !== id));
  }, []);

  const load = useCallback(async () => {
    let alertList = [];
    let notifList = [];
    let tatList = [];
    try {
      const res = await getCriticalAlertsApi(20);
      setData(res);
      setError("");
      alertList = res?.alerts || [];
    } catch (err) {
      setError(err.message || "Failed to load alerts");
    }
    // Read state comes from the AI service. Fetched after critical-alerts, which is
    // what records new critical results as notifications. Optional: if it fails we
    // fall back to the browser-local "seen" list.
    try {
      const n = await getNotificationsApi({ limit: 50 });
      notifList = n?.notifications || [];
      setNotifs(notifList);
    } catch {
      setNotifs([]);
    }
    // Ops delays are secondary: if this fails the clinical alerts must still work.
    try {
      const t = await getTatAlertsApi();
      tatList = t?.alerts || [];
      setTat(tatList);
    } catch {
      setTat([]);
    }

    // ---- Pop-up boxes: anything unread that hasn't been shown in this tab yet ----
    if (toastedRef.current === null) toastedRef.current = loadToasted();
    const seenLocal = loadSeenIds();
    const notifByItem = new Map(
      notifList
        .filter((n) => n.source === "critical_alert" && n.source_id != null)
        .map((n) => [String(n.source_id), n])
    );
    const candidates = [];
    for (const a of alertList) {
      const n = notifByItem.get(String(a.order_item_id));
      const read = n ? n.is_read : seenLocal.has(String(a.order_item_id));
      if (read) continue;
      candidates.push({
        key: `ci-${a.order_item_id}`,
        kind: "critical",
        severity: "critical",
        title: n?.title || "Critical result",
        body: n?.body || a.message || a.insight || "A result needs attention.",
        itemId: a.order_item_id,
        notifId: n?.id,
      });
    }
    for (const a of tatList) {
      if (a.severity !== "critical" || seenLocal.has(tatKey(a))) continue;
      candidates.push({
        key: tatKey(a),
        kind: "tat",
        severity: "critical",
        title: "Turnaround delay",
        body: a.message || `${a.test_name} is running slower than normal`,
      });
    }
    for (const n of notifList) {
      if (n.source === "critical_alert" || n.is_read) continue;
      candidates.push({
        key: `n-${n.id}`,
        kind: "notif",
        severity: n.severity,
        title: n.title,
        body: n.body,
        notifId: n.id,
      });
    }
    const fresh = candidates.filter((c) => !toastedRef.current.has(c.key));
    if (fresh.length) {
      fresh.forEach((c) => toastedRef.current.add(c.key));
      saveToasted(toastedRef.current);
      setToasts((cur) => [...cur, ...fresh].slice(-MAX_TOASTS));
      fresh.forEach((c) => setTimeout(() => dismissToast(c.key), TOAST_MS));
    }
  }, [dismissToast]);

  useEffect(() => {
    // Deferred one tick so the first fetch doesn't set state synchronously
    // inside the effect body (react-hooks/set-state-in-effect).
    const first = setTimeout(load, 0);
    const stopPolling = startPolling(load, REFRESH_MS);
    return () => {
      clearTimeout(first);
      stopPolling();
    };
  }, [load]);

  useEffect(() => {
    function onDocClick(e) {
      if (panelRef.current && !panelRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    if (open) document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  const alerts = data?.alerts || [];
  const seen = loadSeenIds();
  const notifByItem = new Map(
    notifs
      .filter((n) => n.source === "critical_alert" && n.source_id != null)
      .map((n) => [String(n.source_id), n])
  );
  const isClinicalRead = (a) => {
    const n = notifByItem.get(String(a.order_item_id));
    return n ? n.is_read : seen.has(String(a.order_item_id));
  };
  const markClinicalRead = (a) => {
    markSeen([a.order_item_id]);
    const n = notifByItem.get(String(a.order_item_id));
    if (n && !n.is_read) {
      setNotifs((list) =>
        list.map((x) => (x.id === n.id ? { ...x, is_read: true } : x))
      );
      markNotificationReadApi(n.id).catch(() => {});
    }
  };
  const markEverythingRead = () => {
    markSeen([
      ...alerts.map((a) => a.order_item_id),
      ...tat.map(tatKey),
    ]);
    setNotifs((list) => list.map((x) => ({ ...x, is_read: true })));
    setSeenTick((t) => t + 1);
    markAllNotificationsReadApi().catch(() => {});
  };
  const unreadClinical = alerts.filter((a) => !isClinicalRead(a)).length;
  // Only critical delays raise the badge; "watch" delays are listed but stay quiet.
  const unreadOps = tat.filter((a) => a.severity === "critical" && !seen.has(tatKey(a))).length;
  const unread = unreadClinical + unreadOps;
  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        className="relative text-gray-500 hover:text-gray-700 cursor-pointer"
        aria-label="Critical alerts"
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v);
          if (!open) load();
        }}
      >
        <Bell size={20} />
        {unread > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center border-2 border-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-9 w-[min(22rem,calc(100vw-2rem))] bg-white rounded-xl shadow-xl border border-gray-100 z-50 overflow-hidden">
          <div className="flex items-center gap-3 px-2 py-2.5 rounded-lg hover:bg-gray-50 transition cursor-pointer">
            <span className="text-sm font-semibold text-gray-900">
              Critical results today
            </span>
            <span className="flex items-center gap-2 text-xs text-gray-400">
              {unread > 0
                ? `${unread} unread · ${data?.total ?? 0} today`
                : `${data?.total ?? 0} today`}
              {unread > 0 && (
                <button
                  type="button"
                  onClick={markEverythingRead}
                  className="text-teal-700 hover:underline cursor-pointer"
                >
                  Mark all read
                </button>
              )}
            </span>
          </div>

          {error && (
            <p className="text-sm text-red-600 px-4 py-3">{error}</p>
          )}

          {!error && alerts.length === 0 && tat.length === 0 && (
            <p className="text-sm text-gray-400 px-4 py-4">
              No critical results or delays today.
            </p>
          )}

          {alerts.length > 0 && (
            <p className="px-4 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
              Critical results
            </p>
          )}

          <ul className="max-h-80 overflow-y-auto py-1">
            {alerts.map((a) => {
              const isRead = isClinicalRead(a);
              const sentence =
                a.message || a.insight || "Result needs attention.";
              return (
                <li key={a.order_item_id}>
                  <button
                    type="button"
                    className={`w-full text-left px-4 py-2.5 flex gap-2.5 hover:bg-red-50/60 cursor-pointer ${
                      isRead ? "opacity-70" : ""
                    }`}
                    onClick={() => {
                      markClinicalRead(a);
                      setSeenTick((t) => t + 1);
                      setOpen(false);
                      setDetailId(a.order_item_id);
                    }}
                  >
                    <span
                      className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${
                        isRead ? "bg-slate-300" : "bg-red-500"
                      }`}
                    />
                    <span className="min-w-0">
                      <span
                        className={`block text-sm ${
                          isRead
                            ? "text-gray-500"
                            : "text-gray-900 font-medium"
                        }`}
                      >
                        {a.patient_name || "Patient"}
                        {a.test_name ? ` · ${a.test_name}` : ""}
                      </span>
                      <span className="block text-xs text-gray-500 mt-0.5">
                        {sentence}
                      </span>
                      <span className="block text-[11px] text-gray-400 mt-0.5">
                        {timeAgo(a.entered_at)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {tat.length > 0 && (
            <>
              <p className="px-4 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400 border-t border-gray-50">
                Ops delays
              </p>
              <ul className="max-h-48 overflow-y-auto pb-1">
                {tat.map((a) => {
                  const key = tatKey(a);
                  const isRead = seen.has(key);
                  const isCritical = a.severity === "critical";
                  return (
                    <li key={key}>
                      <button
                        type="button"
                        className={`w-full text-left px-4 py-2.5 flex gap-2.5 hover:bg-gray-50 ${
                          isRead ? "opacity-70" : ""
                        }`}
                        onClick={() => {
                          markSeen([key]);
                          setSeenTick((t) => t + 1);
                        }}
                      >
                        <span
                          className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${
                            isRead
                              ? "bg-slate-300"
                              : isCritical
                                ? "bg-red-500"
                                : "bg-amber-500"
                          }`}
                        />
                        <span className="min-w-0">
                          <span
                            className={`block text-xs ${
                              isCritical ? "text-red-600" : "text-amber-700"
                            }`}
                          >
                            {a.message}
                          </span>
                          <span className="block text-[11px] text-gray-400 mt-0.5">
                            Based on {a.recent_samples} results in the last 24 h
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {/* force re-read of localStorage after markSeen */}
          <span className="hidden">{seenTick}</span>
        </div>
      )}

      {toasts.length > 0 &&
        createPortal(
          <div className="fixed top-20 right-6 z-[70] flex flex-col gap-2 w-[min(22rem,calc(100vw-2rem))]">
            {toasts.map((t) => {
              const critical = t.severity === "critical";
              return (
                <div
                  key={t.key}
                  role="alert"
                  className={`flex items-start gap-3 rounded-xl bg-white shadow-xl border border-gray-100 border-l-4 px-4 py-3 cursor-pointer ${
                    critical ? "border-l-red-500" : "border-l-amber-400"
                  }`}
                  onClick={() => {
                    dismissToast(t.key);
                    if (t.kind === "critical") {
                      markClinicalRead({ order_item_id: t.itemId });
                      setSeenTick((x) => x + 1);
                      setDetailId(t.itemId);
                    } else if (t.kind === "tat") {
                      markSeen([t.key]);
                      setSeenTick((x) => x + 1);
                      setOpen(true);
                    } else {
                      if (t.notifId) markNotificationReadApi(t.notifId).catch(() => {});
                      setOpen(true);
                    }
                  }}
                >
                  <Bell
                    size={16}
                    className={`mt-0.5 shrink-0 ${critical ? "text-red-500" : "text-amber-500"}`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-gray-900 truncate">
                      {t.title}
                    </p>
                    <p className="text-xs text-gray-600 line-clamp-2">{t.body}</p>
                  </div>
                  <button
                    type="button"
                    aria-label="Dismiss"
                    className="text-gray-400 hover:text-gray-600 cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      dismissToast(t.key);
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              );
            })}
          </div>,
          document.body
        )}

      {detailId != null && (
        <DetailModal
          orderItemId={detailId}
          onClose={() => setDetailId(null)}
        />
      )}
    </div>
  );
}