// src/components/LabOrders/Report/WhatsAppSentModal.jsx
import { MessageCircle } from "lucide-react";
import ModalShell from "../../common/Modal/ModalShell";
// Pass onResend to show the "already sent" version of this popup.
export default function WhatsAppSentModal({ patientName, sentAt, onResend, onClose }) {
  const sentOn = sentAt
    ? new Date(sentAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
    : "";

  return (
    <ModalShell title={onResend ? "Report Already Sent" : "Report Sent"} onClose={onClose} maxWidth="max-w-sm">
      <div className="px-6 py-6 text-center">
        <div className="h-12 w-12 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-3">
          <MessageCircle size={22} className="text-green-600" />
        </div>
        <p className="text-sm text-gray-700">
          Report {onResend && "was already "}sent to <span className="font-semibold text-gray-900">{patientName}</span> via WhatsApp
          {onResend && sentOn && ` on ${sentOn}`}.{onResend && " Do you want to send it again?"}
        </p>
      </div>

      <div className="flex items-center justify-center gap-3 px-6 py-4 border-t border-gray-100">
        {onResend && (
          <button onClick={onClose} className="px-5 py-2.5 rounded-lg border border-gray-200 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer">
            Cancel
          </button>
        )}
        <button onClick={onResend || onClose} className="px-5 py-2.5 rounded-lg bg-teal-600 text-sm font-medium text-white hover:bg-teal-700 cursor-pointer">
          {onResend ? "Send Again" : "Done"}
        </button>
      </div>
    </ModalShell>
  );
}