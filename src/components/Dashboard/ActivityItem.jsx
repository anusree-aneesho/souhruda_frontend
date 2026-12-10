// src/components/Dashboard/ActivityItem.jsx
import { useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { usePatientModal } from "../../Context/PatientModalContext";
import {
  Activity,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  MapPin,
  MessageCircle,
} from "lucide-react";
import { useHomeCollectionModal } from "../../Context/HomeCollectionModalContext";
import { useAuth } from "../../Context/AuthContext";
import SampleCollectionModal from "../LabOrders/SampleCollectionModal";
import CancelledOrderModal from "../LabOrders/CancelledOrderModal";
import { getOrderApi } from "../../api/api";
import { BranchTag } from "./TodaysOrders/StatusBadge";

// Roles that can only open completed orders and report-ready or sent home collections.
// Compared after lower-casing and turning spaces/hyphens into underscores.
const OPEN_RESTRICTED_ROLES = ["front_office"];

// Home collection statuses that restricted roles are allowed to open.
const OPENABLE_HC_STATUSES = ["report_ready", "sent"];

function normalizeRole(role) {
  return String(role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function getIconMeta(text = "") {
  const t = text.toLowerCase();

  if (t.includes("via whatsapp")) {
    return { Icon: MessageCircle, bg: "bg-green-50", color: "text-green-600" };
  }
  if (t.includes("assigned to home collection")) {
    return { Icon: MapPin, bg: "bg-blue-50", color: "text-blue-600" };
  }
  if (t.includes("report ready")) {
    return { Icon: FileText, bg: "bg-teal-50", color: "text-teal-600" };
  }
  if (t.includes("completed for") || t.includes("completed")) {
    return { Icon: CheckCircle2, bg: "bg-green-50", color: "text-green-600" };
  }
  if (t.includes("follow-up reminder")) {
    return { Icon: Clock, bg: "bg-amber-50", color: "text-amber-600" };
  }
  if (t.includes("created for") || t.includes("created")) {
    return { Icon: ClipboardList, bg: "bg-indigo-50", color: "text-indigo-600" };
  }
  return { Icon: Activity, bg: "bg-gray-100", color: "text-gray-500" };
}

// ADDED: patientNumber is used by type "followUpReminder" to open Follow-ups for that patient
// ADDED: subjectStatus is the current status of the linked order / home collection request
// (from the activity log API's subject_status); restricted roles use it to decide if the item can be opened.
export default function ActivityItem({ date, text, type, targetId, patientNumber, subjectStatus = null, branchName, fromDashboard = false, isLatest, hideDate = false }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  // ADDED: tells the next page where we came from, so it can show a "Back" button
  // that returns here (the dashboard, or the Activity Log page).
  const backState = {
    from: location.pathname,
    fromLabel:
      location.pathname === "/"
        ? "Back to dashboard"
        : location.pathname.startsWith("/activity-logs")
          ? "Back to activity log"
          : "Back",
  };
  const { open } = useHomeCollectionModal();
  const { open: openPatient } = usePatientModal();
  const [modalOrder, setModalOrder] = useState(null);
  const [cancelledOrder, setCancelledOrder] = useState(null);
  const [checkingOrder, setCheckingOrder] = useState(false);

  // Front office: orders open only when Completed, home collections only when
  // Report Ready or Sent. Everything else (patients, follow-ups) stays clickable.
  // Unknown status = not allowed.
  const isRestricted = OPEN_RESTRICTED_ROLES.includes(normalizeRole(user?.role));
  const statusAllowsOpen =
    type === "order"
      ? subjectStatus === "completed"
      : type === "homeCollection"
        ? OPENABLE_HC_STATUSES.includes(subjectStatus)
        : true;
  const canOpen = !isRestricted || statusAllowsOpen;
  const blockedTitle =
    type === "homeCollection"
      ? "Only report-ready or sent requests can be opened"
      : "Only completed orders can be opened";

  async function handleClick() {
    if (!canOpen) return;

    if (type === "order") {
      setCheckingOrder(true);
      try {
        const res = await getOrderApi(targetId);
        const o = res.data;
        const patientName = [o.patient?.title, o.patient?.first_name, o.patient?.last_name]
          .filter(Boolean)
          .join(" ");

        // Safety net: the list may be out of date, so check the live status too.
        if (isRestricted && o.status !== "completed") return;

        // Deleted orders are soft-deleted, so check both the status and deleted_at.
        if (o.status === "cancelled" || o.deleted_at) {
          setCancelledOrder({
            orderId: o.order_no,
            patient: patientName,
            regNo: o.patient?.patient_number || "",
            tests: o.items?.length || 0,
          });
        } else if (o.status === "pending") {
          setModalOrder({
            orderId: o.order_no,
            patient: patientName,
            regNo: o.patient?.patient_number || "",
            tests: o.items?.length || 0,
            testNames: (o.items || []).map((item) => item.lab_test?.name).filter(Boolean),
          });
        } else if (o.status === "completed") {
          // ADDED: completed orders ("Report ready") open the report page directly
          navigate(`/lab-orders/${targetId}/report`, { state: backState });
        } else {
          navigate(`/lab-orders/${targetId}`, { state: backState });
        }
      } catch (err) {
        // If the status check fails for any reason, fall back to
        // navigating straight through rather than blocking the click.
        // (Restricted roles are never let through on a failed check.)
        if (!isRestricted) navigate(`/lab-orders/${targetId}`, { state: backState });
      } finally {
        setCheckingOrder(false);
      }
    } else if (type === "homeCollection") {
      open(targetId);
    } else if (type === "patient") {
      openPatient(targetId);
    } else if (type === "followUpReminder") {
      // ADDED: open the Follow-ups page filtered to this patient,
      // with this exact reminder highlighted (targetId = reminder id).
      const params = new URLSearchParams();
      if (patientNumber) params.set("q", patientNumber);
      if (targetId) params.set("highlight", String(targetId));
      if (fromDashboard) params.set("from", "dashboard"); // ADDED: Follow-ups page shows "Back to dashboard"
      const qs = params.toString();
      navigate(qs ? `/follow-ups?${qs}` : "/follow-ups", { state: backState });
    } else if (type === "followUp") {
      // New entries carry the order number -> open that order's report.
      // Old entries have no order number -> open the Follow-ups page.
      if (targetId) {
        navigate(`/lab-orders/${targetId}/report`, { state: backState });
      } else {
        navigate(`/follow-ups`, { state: backState });
      }
    }
  }

  function handleSampleCollected(orderId) {
    setModalOrder(null);
    navigate(`/lab-orders/${orderId}`, {
      state: { justCollected: { orderId, patientName: modalOrder?.patient }, ...backState },
    });
  }

  function handleOrderCancelled() {
    setModalOrder(null);
  }

  const isClickable =
    type === "order" ||
    type === "homeCollection" ||
    type === "patient" ||
    type === "followUp" ||
    type === "followUpReminder"; // ADDED
  const isActive = isClickable && canOpen;
  const { Icon, bg, color } = getIconMeta(text);

  return (
    <div
      className={`flex items-start gap-3 py-2.5 px-2 rounded-lg transition-colors ${
        isActive ? "hover:bg-gray-50" : ""
      }`}
    >
      <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 relative ${bg}`}>
        <Icon size={14} className={color} />
        {isLatest && (
          <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white" />
        )}
      </div>

      <div className="min-w-0 flex-1 pt-1.5">
        {isActive ? (
          <button
            onClick={handleClick}
            disabled={checkingOrder}
            className="text-sm font-medium text-gray-900 hover:text-teal-600 text-left cursor-pointer disabled:opacity-50"
          >
            {text}
          </button>
        ) : isClickable ? (
          // Restricted role and this order / request can't be opened yet: dimmed, not clickable
          <span
            title={blockedTitle}
            className="text-sm font-medium text-gray-400 cursor-not-allowed"
          >
            {text}
          </span>
        ) : (
          <span className="text-sm font-medium text-gray-900">{text}</span>
        )}
        <BranchTag name={branchName} className="mt-1" />
      </div>

      {!hideDate && (
        <span className="text-xs text-gray-400 shrink-0 pt-1.5">{date}</span>
      )}

      {modalOrder && (
        <SampleCollectionModal
          order={modalOrder}
          onClose={() => setModalOrder(null)}
          onConfirmed={handleSampleCollected}
          onCancelled={handleOrderCancelled}
        />
      )}

      {cancelledOrder && (
        <CancelledOrderModal
          order={cancelledOrder}
          onClose={() => setCancelledOrder(null)}
        />
      )}
    </div>
  );
}