// src/components/Dashboard/ActivityLogPage.jsx
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import ActivityItem from "./ActivityItem";
import { getActivityLogsApi } from "../../api/api";

function formatDate(isoString) {
  const d = new Date(isoString);
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

// Same mapping used in LatestActivities.jsx — keep these in sync.
function mapSubjectType(subjectType) {
  if (subjectType === "order") return "order";
  if (subjectType === "home_collection_request") return "homeCollection";
  if (subjectType === "patient") return "patient";
  if (subjectType === "follow_up_reminder") return "followUp";
  return null;
}

// Old follow-up logs have no subject, so borrow the order number from the
// closest log on the page that mentions the same patient and has "Order #123".
function findNearbyOrderNo(logs, index) {
  const patientName = /scheduled for (.+?)\s+[—–-]\s/i.exec(
    logs[index].description || ""
  )?.[1];
  if (!patientName) return null;

  let found = null;
  let bestDistance = Infinity;
  logs.forEach((other, i) => {
    if (i === index) return;
    const text = other.description || "";
    const orderNo = /order\s*#(\d+)/i.exec(text)?.[1];
    if (orderNo && text.includes(patientName) && Math.abs(i - index) < bestDistance) {
      found = orderNo;
      bestDistance = Math.abs(i - index);
    }
  });
  return found;
}

function groupByDate(logs) {
  const groups = [];
  const indexByDate = new Map();

  for (const log of logs) {
    if (!indexByDate.has(log.date)) {
      indexByDate.set(log.date, groups.length);
      groups.push({ date: log.date, items: [] });
    }
    groups[indexByDate.get(log.date)].items.push(log);
  }

  return groups;
}

export default function ActivityLogPage() {
  const navigate = useNavigate();

  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState(null);

  useEffect(() => {
    async function fetchLogs() {
      setLoading(true);
      setError(null);
      try {
        const result = await getActivityLogsApi(20, page, 7);
        const rawLogs = result.data;

        const mapped = rawLogs.map((log, index) => {
          const isOrder = log.subject_type === "order";
          const isDeletedEntry = /deleted/i.test(log.description || "");
          const subjectGone = log.subject_exists === false;

          const orderNoFromText = /order\s*#(\d+)/i.exec(log.description || "")?.[1];
          const isOrderDeletedEntry =
            !log.subject_type && isDeletedEntry && Boolean(orderNoFromText);

          const isFollowUpEntry =
            /follow-up reminder/i.test(log.description || "") ||
            log.subject_type === "follow_up_reminder";

          // ADDED: new follow-up logs point at the reminder itself
          const isFollowUpReminderLog =
            log.subject_type === "follow_up_reminder" && log.subject_exists !== false;

          const followUpOrderNo = isFollowUpEntry
            ? (log.subject_type === "follow_up_reminder"
                ? (log.subject_reference ?? findNearbyOrderNo(rawLogs, index))
                : findNearbyOrderNo(rawLogs, index))
            : null;

          const clickable =
            isOrder ||
            isOrderDeletedEntry ||
            isFollowUpEntry ||
            (!isDeletedEntry && !subjectGone);

          let type = null;
          if (isOrderDeletedEntry) type = "order";
          else if (isFollowUpReminderLog) type = "followUpReminder"; // ADDED: open Follow-ups + highlight
          else if (isFollowUpEntry) type = followUpOrderNo ? "order" : "followUp";
          else if (clickable) type = mapSubjectType(log.subject_type);

          let targetId;
          if (isOrderDeletedEntry) targetId = orderNoFromText;
          else if (isFollowUpReminderLog) targetId = log.subject_id; // ADDED: the reminder id
          else if (isFollowUpEntry) targetId = followUpOrderNo;
          else targetId = log.subject_reference ?? log.subject_id;

          return {
            id: log.id,
            date: formatDate(log.created_at),
            text: log.description,
            userName: log.user_name,
            type,
            targetId,
            patientNumber: log.follow_up_patient_number ?? null, // ADDED
            // ADDED: current status of the linked order / home collection request, used
            // by ActivityItem to decide whether restricted roles (front office) may open it.
            // Same field LatestActivities.jsx uses.
            subjectStatus: log.subject_status ?? null,
            // ADDED: branch tag. Use the same field LatestActivities.jsx uses.
            branchName: log.branch_name ?? log.branch?.name ?? null,
          };
        });

        setLogs(mapped);
        setMeta(result.meta);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }

    fetchLogs();

    // NEW: reload when a patient is edited or deleted from the popup
    window.addEventListener("patient-changed", fetchLogs);
    return () => window.removeEventListener("patient-changed", fetchLogs);
  }, [page]);

  const groups = groupByDate(logs);

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-5">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Activity Log</h1>
          <p className="text-sm text-gray-500 mt-0.5">
             Everything that's happened in the last 7 days across patients, orders, and home collections.
          </p>
        </div>
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-1.5 text-xs font-medium text-gray-600 hover:text-teal-600 cursor-pointer shrink-0"
        >
          <ArrowLeft size={14} />
          Back
        </button>
      </div>

      <div className="bg-white rounded-xl shadow-[0_1px_3px_rgba(0,0,0,0.06)] p-5">
        {loading && <p className="text-sm text-gray-400 py-6 text-center">Loading...</p>}
        {error && (
          <p className="text-sm text-red-500 py-6 text-center">Failed to load activity log.</p>
        )}
        {!loading && !error && logs.length === 0 && (
          <p className="text-sm text-gray-400 py-6 text-center">No activity found.</p>
        )}

        {!loading && !error && groups.length > 0 && (
          <div className="space-y-5">
            {groups.map((group) => (
              <div key={group.date}>
                <div className="flex items-center gap-3 mb-1.5">
                  <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide shrink-0">
                    {group.date}
                  </span>
                  <div className="flex-1 h-px bg-gray-100" />
                </div>
                <div>
                  {group.items.map((log) => (
                    <ActivityItem
                      key={log.id}
                      date={log.date}
                      text={log.text}
                      type={log.type}
                      targetId={log.targetId}
                      patientNumber={log.patientNumber} // ADDED
                      subjectStatus={log.subjectStatus} // ADDED: lets front office open completed / report-ready / sent items
                      branchName={log.branchName} // ADDED
                      isLatest={false}
                      hideDate
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {meta && meta.last_page > 1 && (
        <div className="flex items-center justify-between mt-4">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
            className="text-sm px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-gray-50 cursor-pointer"
          >
            ← Previous
          </button>
          <span className="text-xs text-gray-400">
            Page {meta.current_page} of {meta.last_page}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(meta.last_page, p + 1))}
            disabled={page === meta.last_page}
            className="text-sm px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-gray-50 cursor-pointer"
          >
            Next →
          </button>
        </div>
      )}
    </div>
  );
}