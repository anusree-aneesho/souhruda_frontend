// src/components/HomeCollection/HomeCollectionTable/HomeCollectionRow.jsx
import { useState, useEffect } from "react";
import { useHomeCollectionModal } from "../../../Context/HomeCollectionModalContext";
import StatusBadge from "../../Dashboard/TodaysOrders/StatusBadge";
import ConfirmModal from "../../Patients/modals/ConfirmModal";
import AlertModal from "../../common/Modal/AlertModal";
import Toast from "../../common/Toast/Toast";
import { useToast } from "../../common/Toast/useToast";
import { updateHomeCollectionStatusApi } from "../../../api/api";

// When the backend auto-cancels an unassigned request (see AutoCancelService): as soon as the
// slot DATE is before today in IST, i.e. at 00:00 IST on the day after the slot date.
// The slot's time of day does not matter. Reads the "04 Dec 2026" text shown in the Slot column
// and returns the cancel time in milliseconds, or null if the text can't be read.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

function autoCancelTimeFromDate(dateText) {
  const m = /^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})$/.exec(String(dateText ?? "").trim());
  if (!m) return null;
  const month = MONTHS[m[2].toLowerCase()];
  if (month === undefined) return null;
  return Date.UTC(Number(m[3]), month, Number(m[1]) + 1) - IST_OFFSET_MS;
}

// "Auto-cancels in 5h 10m" label + colour for a request still waiting for a technician.
// autoCancelAt is an ISO date-time. More than 2 hours left = amber, 2 hours or less = red,
// more than a day = neutral grey.
function autoCancelCountdown(autoCancelAt, now) {
  if (!autoCancelAt) return null;
  const ms = new Date(autoCancelAt).getTime() - now;
  if (Number.isNaN(ms)) return null;

  if (ms <= 0) {
    return { label: "Auto-cancelling soon", tone: "bg-red-100 text-red-600" };
  }

  const totalMinutes = Math.floor(ms / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  const left = days > 0 ? `${days}d ${hours}h` : hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
  const tone =
    ms <= 2 * 60 * 60 * 1000
      ? "bg-red-100 text-red-600"
      : days >= 1
      ? "bg-gray-100 text-gray-600"
      : "bg-amber-100 text-amber-700";

  return { label: `Auto-cancels in ${left}`, tone };
}

// canOpen=false dims and disables the Open button (e.g. front office on non-Report-Ready requests).
// autoCancelAt (optional): overrides when an unassigned request is auto-cancelled (ISO date-time or ms).
// Without it, the time is worked out from the slot date using the backend's rule.
export default function HomeCollectionRow({ requestId, patient, tests, distance, date, slot, queueNo, payment, technician, status, autoCancelAt, onCancelled, canOpen = true }) {
   const { open } = useHomeCollectionModal();
   const [isCancelling, setIsCancelling] = useState(false);
   const [confirmingCancel, setConfirmingCancel] = useState(false);
   const [cancelError, setCancelError] = useState(null);
   const { toast, showToast, hideToast } = useToast();

   // Payment: "Pending" means not received yet; Cash / Card / UPI mean it was paid that way.
   // Cancelled requests show "Cancelled" instead of a misleading "Unpaid".
   const isCancelled = status === "Cancelled";
   const isPaid = Boolean(payment) && payment !== "Pending";

   // Technician: only a request that is still "Requested" is really waiting for one.
   const awaitingTechnician = status === "Requested" && (!technician || technician === "Unassigned");

   // When this request will be auto-cancelled (backend rule: 00:00 IST the day after the slot date).
   const cancelAt = autoCancelAt ?? autoCancelTimeFromDate(date);

   // Re-check the countdown once a minute (only rows that show one).
   const [now, setNow] = useState(() => Date.now());
   useEffect(() => {
     if (!awaitingTechnician || !cancelAt) return undefined;
     const timer = setInterval(() => setNow(Date.now()), 60000);
     return () => clearInterval(timer);
   }, [awaitingTechnician, cancelAt]);

   const countdown = awaitingTechnician ? autoCancelCountdown(cancelAt, now) : null;

   // A technician can only be assigned to a request that's still
   // "Requested" — once that happens (Assigned, En Route, ...) the request
   // is no longer cancellable.
   const canCancel = status === "Requested";

   // The Cancel link on the row is only for people who can't open the request
   // (e.g. front office). Everyone else cancels from the Open popup.
   const showCancel = canCancel && !canOpen;

   async function confirmCancel() {
     setConfirmingCancel(false);
     setIsCancelling(true);
     try {
       await updateHomeCollectionStatusApi(requestId, "cancelled");
       onCancelled?.();
       showToast(`${requestId} cancelled for ${patient}`);
     } catch (err) {
       setCancelError(err.message || "Couldn't cancel this request.");
     } finally {
       // Reset regardless of outcome — on success the row re-renders with
       // status "Cancelled" (via onCancelled's refetch), but this component
       // instance stays mounted (same requestId key), so without this reset it
       // would keep showing "Cancelling…" forever.
       setIsCancelling(false);
     }
   }

  return (
    <tr className="border-b border-gray-100 last:border-0">
      <td className="py-3 text-sm text-teal-600 font-medium">{requestId}</td>
      <td className="py-3 text-sm font-medium text-gray-900">{patient}</td>
      <td className="py-3 text-sm text-gray-500">{tests} tests</td>
      <td className="py-3 text-sm text-gray-500">{distance}</td>
      <td className="py-3 text-sm text-gray-700">
        {date}
        <p className="text-xs text-gray-400">
          {slot}
          {queueNo != null && (
            <span className="ml-2 inline-block rounded-full bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700">
              #{queueNo}
            </span>
          )}
        </p>
      </td>
      <td className="py-3">
        {isCancelled ? (
          <span className="text-sm text-gray-500">Cancelled</span>
        ) : (
          <span
            className={`inline-block whitespace-nowrap text-xs font-medium px-3 py-1 rounded-full ${
              isPaid ? "bg-green-100 text-green-700" : "bg-red-100 text-red-600"
            }`}
          >
            {isPaid ? `Paid · ${payment}` : "Unpaid"}
          </span>
        )}
      </td>
      <td className="py-3 text-sm text-gray-700">
        {awaitingTechnician ? (
          <>
            <span className="font-semibold text-red-600">Unassigned</span>
            {countdown && (
              <span className={`mt-1 block w-fit whitespace-nowrap text-xs font-semibold px-2.5 py-0.5 rounded-full ${countdown.tone}`}>
                {countdown.label}
              </span>
            )}
          </>
        ) : (
          technician
        )}
      </td>
      <td className="py-3">
        <StatusBadge status={status} />
      </td>
      <td className="py-3 text-right whitespace-nowrap">
        {showCancel && (
          <button
            type="button"
            onClick={() => setConfirmingCancel(true)}
            disabled={isCancelling}
            className="mr-4 text-sm font-medium text-red-600 hover:underline disabled:text-gray-300 disabled:cursor-not-allowed disabled:no-underline cursor-pointer"
          >
            {isCancelling ? "Cancelling…" : "Cancel"}
          </button>
        )}
        <button
          type="button"
          onClick={() => canOpen && open(requestId)}
          disabled={!canOpen}
          title={canOpen ? undefined : "Only report-ready requests can be opened"}
          className={`text-sm font-medium ${
            canOpen
              ? "text-teal-600 hover:underline cursor-pointer"
              : "text-gray-300 cursor-not-allowed"
          }`}
        >
          Open →
        </button>
      </td>

      {confirmingCancel && (
        <ConfirmModal
          title="Cancel Request"
          message={`Cancel request ${requestId}? This can't be undone.`}
          confirmLabel="Cancel Request"
          cancelLabel="Keep Request"
          danger
          onConfirm={confirmCancel}
          onClose={() => setConfirmingCancel(false)}
        />
      )}

      {cancelError && (
        <AlertModal title="Couldn't Cancel" message={cancelError} onClose={() => setCancelError(null)} />
      )}

      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
    </tr>
  );
}