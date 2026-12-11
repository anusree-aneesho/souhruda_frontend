// src/components/LabOrders/Report/Report.jsx
import { useState, useMemo, useEffect, useRef } from "react";
import { useParams, useLocation, useNavigate, useSearchParams } from "react-router-dom"; // CHANGED: added useSearchParams
import {
  Download, Printer, MessageCircle, Receipt, X, Pencil,  
  User, Phone, Stethoscope, CalendarDays, FileCheck2, Wallet,
  Smartphone, Banknote, CreditCard,
} from "lucide-react";
import Toast from "../../common/Toast/Toast";
import { useToast } from "../../common/Toast/useToast";
import StatusBadge from "../../Dashboard/TodaysOrders/StatusBadge";
import FollowUpSuggestions from "./FollowUpSuggestions";
import BillModal from "./BillModal";
import EditBillModal from "./EditBillModal";  
import WhatsAppSentModal from "./WhatsAppSentModal";
import TestDetailView from "./TestDetailView";
import ModalShell from "../../common/Modal/ModalShell";
import QrCode from "../../common/QrCode"; // ADDED: QR for UPI payments
import { findOrderById } from "../../../data/labOrders";
import { calculateFlag } from "../../../utils/calculateFlag";
import { buildReportRowsByCategory } from "../../../utils/reportRows";
import { buildQrText } from "../../../utils/qrDetails";
import { orderBarcodeValue } from "../../../utils/sampleBarcode";
import { qrSvgString } from "../../../utils/qrSvg";
import {
  getOrderReportUrlApi,
  getOrderApi,
  getSettingsApi,
  getGstSettingsApi,
  markOrderPaidApi,
  markOrderReportSentApi,
  createFollowUpApi,        // ADDED (follow-up): rename to match your api.js
  getFollowUpsForOrderApi,  // ADDED (follow-up): rename to match your api.js
} from "../../../api/api";
import { calcBillTotals } from "../../../utils/orderPricing"; // ADDED (GST): same helper BillModal uses
import { getFollowUpWeeks } from "../../../data/followUpConfig"; // ADDED (follow-up)

// ADDED: payment mode options for the Confirm Payment popup
const PAYMENT_MODES = [
  { id: "UPI", label: "UPI", Icon: Smartphone },
  { id: "Cash", label: "Cash", Icon: Banknote },
  { id: "Card", label: "Card", Icon: CreditCard },
];

const UPI_ID = "souhruda@upi"; // ADDED: put your lab's real UPI ID

// ADDED: the UPI / Cash / Card tabs
function PaymentModeTabs({ value, onChange }) {
  return (
    <div role="radiogroup" aria-label="Payment mode" className="flex justify-center gap-2">
      {PAYMENT_MODES.map(({ id, label, Icon }) => {
        const active = value === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(id)}
            className={`flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium transition-colors cursor-pointer ${
              active ? "bg-teal-600 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            <Icon size={16} />
            {label}
          </button>
        );
      })}
    </div>
  );
}

// ADDED: "upi" -> "UPI", "cash" -> "Cash", "card" -> "Card"
function formatPaymentMode(mode) {
  if (!mode) return "";
  const m = String(mode).toLowerCase();
  if (m === "upi") return "UPI";
  return m.charAt(0).toUpperCase() + m.slice(1);
}

// Turns the order's `report_signatories` (the Technician, Lab Assistant and Lab Incharge
// chosen in Lab Settings) into
// a simple list: [{ name, role, image }]. Accepts an array or an object of entries.
function normalizeSignatories(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : Object.values(raw);
  return list
    .filter(Boolean)
    .map((s) => {
      const baseName = s.display_name || s.full_name || s.name || "";
      const name =
        s.title && baseName && !baseName.startsWith(s.title) ? `${s.title} ${baseName}` : baseName;
      return {
        name,
        role: String(s.role_label || s.designation || s.label || s.role || "").replace(/_/g, " "),
        image: s.signature_data_uri || s.signature_url || s.signature_image || s.signature || s.signature_path || "",
      };
    })
    .filter((s) => s.name);
}

function resolveImg(src) {
  return /^(data:|https?:)/.test(src) ? src : new URL(src, window.location.origin).href;
}

// ADDED (refresh fix): turns the API order into the same shape the page already uses,
// so the page still has patient + tests after a browser refresh.
function mapApiOrder(data) {
  if (!data) return null;
  const p = data.patient || {};
  return {
    orderId: data.order_no,
    barcode: data.barcode, // used for the report QR
    patient: {
      name: p.display_name,
      age: p.age,
      gender: p.gender ? p.gender.charAt(0).toUpperCase() + p.gender.slice(1) : "",
      regNo: p.patient_number,
      phone: p.phone,
    },
    referredBy: data.referred_by,
    orderedAt: data.ordered_at,
    completedAt: data.completed_at,
    sampleCollectedAt: data.sample_collected_at,
    homeVisitFee: data.home_visit_fee,
    billTotal: data.bill_total,
    paymentDone: data.payment_status === "paid",
    tests: (data.items || []).map((it) => ({
      id: it.id,
      name: it.lab_test?.name || "",
      followUpWeeks: it.lab_test?.followup_weeks ?? null, // ADDED: follow-up weeks from lab_tests
      category: it.lab_test?.category?.name || "",
      price: Number(it.price_at_order || 0),
      range: it.ref_range_display ?? "",
      unit: it.resolved_unit ?? it.lab_test?.unit ?? "",
      parentItemId: it.parent_item_id,
      isGroup: Boolean(it.is_group),
      packageId: it.test_package_id,
      result: it.result_value ?? "",
    })),
  };
}
// Converts the SVG QR into a PNG data URI so the PDF engine can draw it.
function svgToPngDataUri(svg, size = 240) {
  return new Promise((resolve, reject) => {
    if (!svg.includes("xmlns=")) {
      svg = svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, 0, 0, size, size);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = reject;
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
}

export default function Report() {
  const { orderId } = useParams();
  const location = useLocation();
  const { state } = location;
  const navigate = useNavigate();
  const { toast, showToast, hideToast } = useToast();
  const [letterheadOn, setLetterheadOn] = useState(true);
  const [isBillOpen, setBillOpen] = useState(false);
  const [isEditBillOpen, setEditBillOpen] = useState(false);
  const [discount, setDiscount] = useState({ type: "percentage", value: 0 });
  const [orderDates, setOrderDates] = useState({ collected: null, reported: null });
  const [isWhatsAppOpen, setWhatsAppOpen] = useState(false);
  const [resendInfo, setResendInfo] = useState(null); // { sentAt } while asking to send again
  const sendingRef = useRef(false); // blocks double clicks
  const [isPreviewOpen, setPreviewOpen] = useState(false);
  // REMOVED: const [viewTest, setViewTest] = useState(null);  (now read from the URL, see below)
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const [labInfo, setLabInfo] = useState(null);
  const [gstInfo, setGstInfo] = useState(null);
  const [signatories, setSignatories] = useState([]);
  const iframeRef = useRef(null);

  const [apiOrder, setApiOrder] = useState(null); // ADDED (refresh fix): order loaded from the server
  const [loadError, setLoadError] = useState("");
  const existingOrder = findOrderById(orderId);
  const hasOrderState = state && (state.patient || state.tests);
const order = existingOrder || (hasOrderState ? { orderId, ...state } : apiOrder);// CHANGED: falls back to apiOrder

  const [paymentDone, setPaymentDone] = useState(Boolean(order?.paymentDone));
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  // ADDED: mode chosen in the popup (default Cash) and the mode saved on the order
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [savedPaymentMode, setSavedPaymentMode] = useState("");
  const [savingPayment, setSavingPayment] = useState(false);

  // ADDED (follow-up): reminders already set, button busy state, and the popup
  const [scheduledIds, setScheduledIds] = useState([]); // test ids that already have a reminder
  const [busyId, setBusyId] = useState(null);
  const [followUpPopup, setFollowUpPopup] = useState(null); // { type: "exists" | "error", text }

  useEffect(() => {
    setPaymentDone(Boolean(order?.paymentDone));
  }, [orderId]);

  // ADDED (follow-up): load existing reminders so buttons show "Reminder set ✓" on page open
  useEffect(() => {
    let cancelled = false;
    setScheduledIds([]);
    getFollowUpsForOrderApi(orderId)
      .then((res) => {
        const rows = res?.data ?? res ?? [];
        if (!cancelled) setScheduledIds(rows.map((r) => r.result_id));
      })
      .catch((err) => console.error("Failed to load follow-ups:", err.message));
    return () => { cancelled = true; };
  }, [orderId]);

  // Loads the discount and the collection / report dates from the order.
  useEffect(() => {
    let cancelled = false;
    setDiscount({ type: "percentage", value: 0 });
    setOrderDates({ collected: null, reported: null });
    setSignatories([]);
    setSavedPaymentMode(""); // ADDED
    setApiOrder(null);
    setLoadError("");
    getOrderApi(orderId)
      .then((res) => {
        if (cancelled) return;
        setApiOrder(mapApiOrder(res.data)); // ADDED (refresh fix)
        setDiscount({
          type: res.data?.discount_type || "percentage",
          value: Number(res.data?.discount_value) || 0,
        });
        setPaymentDone(res.data?.payment_status === "paid");
        setSavedPaymentMode(res.data?.payment_mode ?? ""); // ADDED
        setSignatories(normalizeSignatories(res.data?.report_signatories));
        setOrderDates({
          collected: res.data?.sample_collected_at ?? null,
          reported: res.data?.report_generated_at ?? res.data?.completed_at ?? null,
        });
      })
      .catch((err) => {
        console.error("Failed to load order details:", err.message);
        if (!cancelled) setLoadError(err.message || "Couldn't load this report.");
      });
    return () => { cancelled = true; };
  }, [orderId]);

  useEffect(() => {
    Promise.all([getSettingsApi(), getGstSettingsApi()])
      .then(([labRes, gstRes]) => {
        setLabInfo(labRes.data);
        setGstInfo(gstRes.data);
      })
      .catch((err) => console.error("Failed to load lab/GST settings:", err.message));
  }, []);

  // Records the report as sent (updates the home collection status), then shows the popup.
  // If it was sent before, asks first; "Send Again" calls this with resend = true.
  async function handleSendWhatsApp(resend = false) {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setResendInfo(null);
    try {
      const res = await markOrderReportSentApi(orderId, resend);
      if (res?.already_sent) setResendInfo({ sentAt: res.sent_at });
      else {
        setWhatsAppOpen(true);
        showToast(`Report sent to ${patient.name} via WhatsApp`);
      }
    } catch (err) {
      showToast(err.message || "Couldn't send the report.", "error");
    } finally {
      sendingRef.current = false;
    }
  }

  // ADDED: opens the Confirm Payment popup with Cash selected by default
  function openPaymentPopup() {
    setPaymentMethod("Cash");
    setConfirmingPayment(true);
  }

  // Marks the order as paid in the database (orders.payment_status = "paid")
  // and saves how it was paid (orders.payment_mode = cash | upi | card).
  async function handleConfirmPayment() {
    setSavingPayment(true);
    try {
      const mode = paymentMethod.toLowerCase();
      const res = await markOrderPaidApi(orderId, mode);
      setPaymentDone(true);
      setSavedPaymentMode(res?.data?.payment_mode ?? "");
      setConfirmingPayment(false);
      showToast("Payment marked as paid");
    } catch (err) {
      setConfirmingPayment(false);
      showToast(err.message || "Failed to update payment status", "error");
    } finally {
      setSavingPayment(false);
    }
  }

  // Empty while loading — never show made-up patient details.
  const patient = order?.patient || { name: "", age: "", gender: "", regNo: "" };
  const tests = order?.tests || [];
  // Group tests (e.g. CBC): the group row holds the price, its parameters hold the results.
  //  - results/report views list the parameters (not the group row)
  //  - the bill lists what was ordered (the group, not its parameters)
  const resultTests = tests.filter((t) => !t.isGroup);
  const billTests = tests.filter((t) => t.parentItemId == null);

  // ADDED (refresh fix): the opened test lives in the URL (?test=620), so a refresh keeps it
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedTestId = searchParams.get("test");
  // CHANGED: viewTest is now built below, after billTestsWithResults, so the result
  // typed in Order Detail shows straight away (billTests alone has the old empty result).

  // ADDED: ?test=all shows every test of the order together on one page
  // (used by "View Details" on the follow-up patient page).
  const showAll = selectedTestId === "all";
  const fromDashboard = searchParams.get("from") === "dashboard";
  const fromTestWatch = Boolean(location.state?.from?.startsWith("/?testwatch"));
  function openTest(t) {
    setSearchParams({ test: String(t.id) }, { state });
  }

  function closeTest() {
    setSearchParams({}, { state });
  }

  // CHANGED (GST): same maths as BillModal, so the popup total always matches the bill
  const gstEnabled = gstInfo?.is_gst_registered;
  const gstRate = gstEnabled ? Number(gstInfo.gst_rate) || 0 : 0;

  const fallbackTestsTotal = billTests.reduce((sum, t) => sum + Number(t.price || 0), 0);
  const testsTotal = order?.billTotal != null ? Number(order.billTotal) : fallbackTestsTotal;
  const homeVisitFee = Number(order?.homeVisitFee || 0);

  const {
    discountAmount,
    subtotal: afterDiscount,
    gstAmount,
    grandTotal: payableAmount,
  } = calcBillTotals({
    testsTotal,
    discountType: discount.type,
    discountValue: Number(discount.value) || 0,
    homeVisitFee,
    gstRate,
  });

  const ageText =
    patient.age !== undefined && patient.age !== null && patient.age !== "-" && patient.age !== ""
      ? `${patient.age} Years`
      : "Not recorded";

  const initials = (patient.name || "?")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

  const DISPLAY_TZ = "Asia/Kolkata";

  // Accepts "2026-09-16T10:30:00Z", "2026-09-16 10:30:00Z", "2026-09-16 10:30:00+00"
  // (Postgres short offset), "2026-09-16 10:30:00" (assumed UTC, matching the API),
  // or any value the Date constructor already understands.
  function toDate(raw) {
    if (!raw) return null;
    let normalized = String(raw).replace(" ", "T");
    normalized = normalized.replace(/([+-]\d{2})$/, "$1:00"); // "+00" -> "+00:00"
    const hasZone = /(Z|[+-]\d{2}:\d{2})$/i.test(normalized);
    const d = new Date(hasZone ? normalized : normalized + "Z");
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function formatDateTime(value) {
    const d = value instanceof Date ? value : toDate(value);
    if (!d) return "";
    return d.toLocaleString("en-IN", {
      timeZone: DISPLAY_TZ,
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  }

  const rawOrderedAt = order?.orderedAt ?? order?.ordered_at;
  const rawCompletedAt = order?.completedAt ?? order?.completed_at;

  const registered = formatDateTime(rawOrderedAt) || "—";
  const reportDate = formatDateTime(rawCompletedAt ?? orderDates.reported) || "—";
  const collectionDate =
    formatDateTime(order?.sampleCollectedAt ?? order?.sample_collected_at ?? orderDates.collected) || "—";

  useEffect(() => {
    if (location.state?.justCompleted) {
      const { orderId: completedId, patientName } = location.state.justCompleted;
      showToast(`Order ${completedId} completed — report ready for ${patientName || "patient"}`);
      navigate(location.pathname, { replace: true, state: { ...location.state, justCompleted: undefined } });
    }
  }, [location.state, location.pathname, navigate, showToast]);

  const results = state?.results || Object.fromEntries(tests.map((t) => [t.id, t.result || ""]));

  const flags = useMemo(
    () => Object.fromEntries(tests.map((t) => [t.id, calculateFlag(t.range, results[t.id])])),
    [tests, results]
  );

  // ADDED: follow-up weeks come from lab_tests.followup_weeks (via the API order)
  const weeksById = Object.fromEntries(
    (apiOrder?.tests || []).map((t) => [t.id, t.followUpWeeks])
  );
  const testsWithResults = resultTests.map((t) => ({
    ...t,
    result: results[t.id],
    followUpWeeks: t.followUpWeeks ?? weeksById[t.id] ?? null,
  }));
  const billTestsWithResults = billTests.map((t) => ({ ...t, result: results[t.id] }));

  // CHANGED: viewTest is built from billTestsWithResults so the result typed in Order Detail
  // shows straight away. billTests alone still has the old empty result from before saving.
  const viewTest = selectedTestId
    ? billTestsWithResults.find(
        (t) =>
          String(t.id) === selectedTestId ||
          (t.name || "").trim().toLowerCase() === selectedTestId.trim().toLowerCase()
      ) || null
    : null;

  const abnormalCount = testsWithResults.filter((t) =>
    ["low", "high", "abnormal"].includes(flags[t.id])
  ).length;
  // Printed report / preview rows: a group (CBC) is a heading, its parameters follow.
  const reportRowsByCategory = buildReportRowsByCategory(tests, results);

  // QR on the report: patient, register no, tests, report date (plain text when
  // scanned) + a link to the live scan page.
  const qrText = buildQrText({
    code: order?.barcode || orderBarcodeValue(orderId, patient.regNo),
    patient,
    testNames: tests.map((t) => t.name).filter(Boolean),
    results: testsWithResults.map((t) => ({ name: t.name, value: t.result, unit: t.unit, flag: flags[t.id] })),
    when: reportDate && reportDate !== "—" ? `Reported: ${reportDate}` : "",
    status: "Report ready",
    url: `${window.location.origin}/scan/${encodeURIComponent(orderId)}`,
  });

  // CHANGED (follow-up): was a console.log stub.
  // On click: ask the server if the reminder already exists.
  //  - exists  -> do NOT add, show "already set"
  //  - missing -> add it, show "set"
  // Either way the popup has a "View Follow-ups" button.
  async function handleScheduleReminder(test) {
    const alreadyMsg = `The follow-up reminder for ${test.name} is already set.`;
    const successMsg = `Follow-up reminder set for ${test.name}.`;

    setBusyId(test.id);
    try {
      // 1) Ask the server: is it already added?
      const listRes = await getFollowUpsForOrderApi(orderId);
      const rows = listRes?.data ?? listRes ?? [];
      const ids = rows.map((r) => r.result_id);
      setScheduledIds(ids);

      if (ids.includes(test.id)) {
        const hit = rows.find((r) => r.result_id === test.id);
        setFollowUpPopup({ type: "exists", text: alreadyMsg, reminderId: hit?.id });
        return;
      }

      // 2) Not added: add it now
      const weeks = test.followUpWeeks ?? getFollowUpWeeks(test.id); // CHANGED: lab_tests.followup_weeks first
      const base = toDate(rawCompletedAt ?? orderDates.reported) || new Date();
      const due = new Date(base.getTime() + weeks * 7 * 24 * 60 * 60 * 1000);
      const dueDate = due.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

      const flag = String(flags[test.id] ?? "").toUpperCase();
      const abnormalType = flag === "HIGH" || flag === "LOW" ? flag : null;

      const res = await createFollowUpApi({
        order_no: orderId,
        order_item_id: test.id,
        due_date: dueDate,
        abnormal_type: abnormalType,
      });

      setScheduledIds((prev) => [...prev, test.id]);
        setFollowUpPopup(
          res?.alreadyExists
            ? { type: "exists", text: alreadyMsg, reminderId: res?.data?.id }
            : { type: "success", text: successMsg, reminderId: res?.data?.id }
        );
    } catch (err) {
      if (err?.status === 409 || err?.response?.status === 409) {
        setScheduledIds((prev) => [...prev, test.id]);
        setFollowUpPopup({ type: "exists", text: alreadyMsg });
      } else {
        setFollowUpPopup({ type: "error", text: err.message || "Couldn't set the follow-up reminder." });
      }
    } finally {
      setBusyId(null);
    }
  }

async function handleDownloadPdf() {
  setDownloadingPdf(true);
  setDownloadError("");
  try {
    const qrImage = await svgToPngDataUri(qrSvgString(qrText, 240), 240);
    const data = await getOrderReportUrlApi(orderId, letterheadOn, qrImage);
    window.open(data.url, "_blank");
  } catch (err) {
    console.error("Download PDF failed:", err.message);
    setDownloadError(err.message || "Couldn't prepare the report. Please try again.");
  } finally {
    setDownloadingPdf(false);
  }
}

  // Print Function — mirrors the Blade PDF-download template exactly.
  // Kept as a self-contained HTML document (written into a hidden iframe)
  // rather than relying on window.print(), because the iframe approach gives
  // pixel-perfect A4 sizing and doesn't inherit any app-level CSS.
  function handlePrint() {
    if (!labInfo) return;

    const gstEnabled = gstInfo?.is_gst_registered;
    const addressLine = [labInfo.address, labInfo.city, labInfo.state, labInfo.pincode]
      .filter(Boolean)
      .join(", ");

    const panelsHtml = Object.entries(reportRowsByCategory)
      .map(([category, categoryRows]) => {
        const rowsHtml = categoryRows
          .map((row) => {
            if (row.kind === "group") {
              return `
                <tr class="group-row">
                    <td colspan="4">${row.name}</td>
                </tr>`;
            }
            const t = row.test;
            // calculateFlag() returns "High" / "Low" / "Normal" — compare in lowercase
            const flag = String(flags[t.id] ?? "").toLowerCase();
            const isAbnormal = ["low", "high", "abnormal", "critical"].includes(flag);
            return `
                <tr>
                    <td class="${row.kind === "parameter" ? "param-name" : ""}">${t.name}</td>
                    <td class="result ${isAbnormal ? "abnormal" : ""}">
                        ${results[t.id] || "—"}
                    </td>
                    <td class="range">${t.range || "—"}</td>
                    <td class="range">${t.unit || ""}</td>
                </tr>`;
          })
          .join("");

        return `
    <div class="panel-title">${category.toUpperCase()}</div>
    <div class="results-wrap">
        <table class="results">
            <thead>
                <tr>
                    <th style="width: 34%;">Investigation</th>
                    <th style="width: 22%;">Result</th>
                    <th style="width: 28%;">Reference Value</th>
                    <th style="width: 16%;">Unit</th>
                </tr>
            </thead>
            <tbody>${rowsHtml}
            </tbody>
        </table>
    </div>`;
      })
      .join("");

    const gstStripHtml =
      gstEnabled || labInfo.license_no
        ? `
    <div class="lab-gst-strip">
        ${gstEnabled ? `GSTIN: <strong>${gstInfo.gstin}</strong>` : ""}
        ${gstEnabled && gstInfo.legal_business_name ? `&nbsp;· ${gstInfo.legal_business_name}` : ""}
        ${gstEnabled && labInfo.license_no ? `&nbsp;&nbsp;|&nbsp;&nbsp;` : ""}
        ${labInfo.license_no ? `Lic. No: ${labInfo.license_no}` : ""}
    </div>`
        : "";

    const logoUrl = labInfo.logo_path
      ? new URL(labInfo.logo_path, window.location.origin).href
      : "";

    const letterheadHtml = letterheadOn
      ? `
    <div class="header">
        <div class="lab-block">
            ${logoUrl ? `<img class="logo" src="${logoUrl}" alt="Logo">` : ""}
            <div>
                <div class="lab-name">${labInfo.lab_name}</div>
                <div class="tagline">Accurate · Caring · Instant</div>
            </div>
        </div>
        <div class="contact">
            ${labInfo.phone ? `<div class="row"><span class="icon">☎</span>${labInfo.phone}</div>` : ""}
            ${labInfo.email ? `<div class="row"><span class="icon">✉</span>${labInfo.email}</div>` : ""}
        </div>
    </div>

    ${addressLine ? `<div class="address-strip">${addressLine}</div>` : ""}

    <div class="accent-bar"></div>
    ${gstStripHtml}`
      : "";

    // Signatures (Technician, Lab Assistant, Lab Incharge from Lab Settings) — same as the downloaded PDF
    const signaturesHtml = signatories.length
      ? `
    <div class="signatures">
        ${signatories
          .map(
            (s) => `
        <div class="sig">
            ${s.image ? `<img class="sig-img" src="${resolveImg(s.image)}" alt="Signature">` : `<div class="sig-space"></div>`}
            <div class="sig-line"></div>
            <div class="sig-name">${s.name}</div>
            ${s.role ? `<div class="sig-role">${s.role}</div>` : ""}
        </div>`
          )
          .join("")}
    </div>`
      : "";

    const html = `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; color-adjust: exact !important; }

    @page { size: A4; margin: 0; }

    html, body { width: 210mm; height: 297mm; }

    body {
        font-family: 'Noto Sans', 'DejaVu Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        font-size: 10.5px;
        line-height: 1.35;
        color: #1f2937;
        height: 297mm;
        overflow: hidden;
        display: flex;
        flex-direction: column;
    }

    .page { padding: 0; display: flex; flex-direction: column; height: 100%; }

    .header { display: flex; align-items: center; justify-content: space-between; padding: 14px 24px 10px 24px; flex-shrink: 0; }
    .header .lab-block { display: flex; align-items: center; }
    .header .logo { width: 48px; height: 48px; object-fit: contain; margin-right: 12px; }
    .header .lab-name { font-size: 20px; font-weight: 800; letter-spacing: -0.01em; color: #111827; line-height: 1.15; }
    .header .tagline { font-size: 9px; color: #6b7280; letter-spacing: 0.08em; margin-top: 1px; text-transform: uppercase; }
    .header .contact { text-align: right; font-size: 10px; color: #374151; line-height: 1.5; }
    .header .contact .row { white-space: nowrap; }
    .header .contact .icon { color: #0d9488; font-weight: 700; margin-right: 4px; }

    .address-strip { background: #111827; color: #e5e7eb; text-align: center; font-size: 10px; letter-spacing: 0.03em; padding: 4px 12px; flex-shrink: 0; }

    .accent-bar { height: 5px; background: linear-gradient(90deg, #0d9488 0%, #0d9488 60%, #111827 60%, #111827 100%); flex-shrink: 0; }

    .info-block { display: flex; justify-content: space-between; align-items: flex-start; padding: 12px 24px; border-bottom: 1px solid #e5e7eb; flex-shrink: 0; }
    .info-block .col { flex: 1; }
    .info-block .patient-name { font-size: 13px; font-weight: 700; color: #111827; margin-bottom: 2px; }
    .info-block .patient-meta { font-size: 10px; color: #4b5563; line-height: 1.5; }
    .info-block .code-box { width: 62px; height: 62px; display: flex; align-items: center; justify-content: center; margin: 0 18px; flex-shrink: 0; }
    .info-block .code-box svg { width: 62px; height: 62px; display: block; }
    .info-block .right-col { text-align: right; font-size: 10px; color: #4b5563; line-height: 1.5; }
    .info-block .right-col strong { color: #111827; }

    .lab-gst-strip { text-align: center; font-size: 9px; color: #6b7280; padding: 4px 24px 0 24px; flex-shrink: 0; }
    .lab-gst-strip strong { color: #111827; }

    .panel-title { text-align: center; font-size: 11.5px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; color: #111827; margin: 10px 24px 6px 24px; flex-shrink: 0; }

    .results-wrap { padding: 0 24px; }
    table.results { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
    table.results thead { display: table-header-group; }
    table.results thead th { text-align: left; font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; color: #374151; padding: 4px 4px; border-bottom: 2px solid #111827; }
    table.results th.result-col, table.results td.result-col { text-align: left; }
    table.results tbody td { padding: 4px 4px; font-size: 10.5px; border-bottom: 1px solid #f3f4f6; }
    table.results tbody tr { page-break-inside: avoid; }
    table.results tbody tr.group-row { page-break-after: avoid; }
    table.results tbody tr.group-row td { padding: 5px 8px; font-size: 10.5px; font-weight: 700; color: #0f766e; background: #f0fdfa; box-shadow: inset 3px 0 0 #0d9488; border-bottom: 1px solid #ccfbf1; letter-spacing: 0.01em; }
    table.results tbody td.param-name { padding-left: 16px; }

    td.result { font-weight: 400; color: #111827; }
    td.result.abnormal { font-weight: 700; }
    td.range { color: #6b7280; }

    .end-line { text-align: center; font-size: 9px; color: #9ca3af; letter-spacing: 0.05em; margin: 2px 24px 4px 24px; flex-shrink: 0; }

    /* Signatures sit at the bottom of the page, just above the disclaimer */
    .signatures { display: flex; justify-content: space-between; gap: 24px; padding: 8px 28px 4px 28px; margin-top: auto; flex-shrink: 0; }
    .signatures .sig { flex: 1 1 0; max-width: 210px; min-width: 0; text-align: center; }
    .signatures .sig-img { height: 40px; max-width: 160px; object-fit: contain; display: block; margin: 0 auto 2px; }
    .signatures .sig-space { height: 40px; }
    .signatures .sig-line { border-top: 1px solid #9ca3af; margin-bottom: 3px; }
    .signatures .sig-name { font-size: 10px; font-weight: 700; color: #111827; }
    .signatures .sig-role { font-size: 9px; color: #6b7280; text-transform: capitalize; }
    .signatures ~ .footer-meta { margin-top: 0; }

    .disclaimer-strip { text-align: center; font-size: 9px; color: #6b7280; font-style: italic; padding: 0 24px 6px 24px; flex-shrink: 0; }

    .footer-meta { display: flex; justify-content: space-between; font-size: 8.5px; color: #9ca3af; padding: 4px 24px; border-top: 1px solid #e5e7eb; flex-shrink: 0; margin-top: auto; }
    .footer-band { background: #0d9488; color: #ffffff; text-align: center; font-size: 10px; font-weight: 700; letter-spacing: 0.03em; padding: 6px 12px; flex-shrink: 0; }
</style>
</head>
<body>
<div class="page">

    ${letterheadHtml}

    <div class="info-block">
        <div class="col">
            <div class="patient-name">${patient.name}</div>
            <div class="patient-meta">
                Age: ${ageText}<br>
                Sex: ${patient.gender}<br>
                PID: ${patient.regNo}
                 ${patient.phone ? `<br>Phone: ${patient.phone}` : ""}
            </div>
        </div>

        <div class="code-box">${qrSvgString(qrText, 62)}</div>

        <div class="col right-col">
            <div><strong>Order No:</strong> ${orderId}</div>
            <div><strong>Ref. By:</strong> ${order?.referredBy || "Self"}</div>
            <div>Registered: ${registered}</div>
            <div>Reported: ${reportDate}</div>
        </div>
    </div>

    ${panelsHtml}

    

    ${signaturesHtml}

    ${labInfo.footer_note ? `<div class="disclaimer-strip">${labInfo.footer_note}</div>` : `<div class="disclaimer-strip">Reports are not valid for medico-legal purposes.</div>`}

    <div class="footer-meta">
        <span>Generated on: ${formatDateTime(new Date())}</span>
        <span>Page 1 of 1</span>
    </div>

    <div class="footer-band">${labInfo.lab_name}</div>

</div>
</body>
</html>`;

    const iframe = iframeRef.current;
    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();
    iframe.contentWindow.focus();

    // Wait for the logo / signature images to load before opening the print
    // dialog, otherwise they can be missing from the printout.
    let printed = false;
    const printNow = () => {
      if (printed) return;
      printed = true;
      iframe.contentWindow.print();
    };
    const pendingImgs = Array.from(doc.images || []).filter((img) => !img.complete);
    if (pendingImgs.length === 0) {
      setTimeout(printNow, 250);
    } else {
      let left = pendingImgs.length;
      const onDone = () => {
        left -= 1;
        if (left <= 0) setTimeout(printNow, 100);
      };
      pendingImgs.forEach((img) => {
        img.onload = onDone;
        img.onerror = onDone;
      });
      setTimeout(printNow, 3000); // safety net if an image never finishes
    }
  }

  const actionBtn =
    "flex items-center gap-2 px-4 py-2.5 rounded-lg border border-gray-200 bg-white text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer";

  // After a refresh the order is still on its way from the server.
  if (!order) {
    return (
      <p className={`p-6 text-sm ${loadError ? "text-red-600" : "text-gray-400"}`}>
        {loadError || "Loading report…"}
      </p>
    );
  }

  return (
    <div className="space-y-6">
      {viewTest || showAll ? (
        /* ── Single-test detail view (replaces the old popup) ───────── */
        <TestDetailView
          patient={patient}
          orderId={orderId}
          test={viewTest}
          flag={viewTest ? flags[viewTest.id] : undefined}
          parameters={viewTest ? testsWithResults.filter((p) => p.parentItemId === viewTest.id) : []}
          sections={
            showAll
              ? billTests.map((t) => ({
                  test: testsWithResults.find((x) => x.id === t.id) || t,
                  flag: flags[t.id],
                  parameters: testsWithResults.filter((p) => p.parentItemId === t.id),
                }))
              : undefined
          }
          backLabel={
                fromTestWatch
                  ? (location.state?.fromLabel || "Back to dashboard")
                  : fromDashboard
                    ? "Back to dashboard"
                    : showAll
                      ? (location.state?.fromLabel || "Back to lab orders")
                      : undefined
              }
          flags={flags}
          ageText={ageText}
          registered={registered}
          collectionDate={collectionDate}
          reportDate={reportDate}
          qrText={qrText}
          referredBy={order?.referredBy || "Self"}
          letterheadOn={letterheadOn}
          onLetterheadChange={setLetterheadOn}
            onBack={
              fromTestWatch
                ? () => navigate(location.state.from)
                : fromDashboard
                  ? () => navigate("/")
                  : showAll
                    ? () => navigate(location.state?.from || "/lab-orders", { state: location.state?.fromState })
                    : closeTest
            }
          onBill={() => setBillOpen(true)}
          onEditBill={() => setEditBillOpen(true)}
          onWhatsApp={() => handleSendWhatsApp()}
          onPrint={handlePrint}
          onDownload={() => { setDownloadError(""); setPreviewOpen(true); }}
          paymentDone={paymentDone}
          paymentMode={formatPaymentMode(savedPaymentMode)}
          onMarkPaid={openPaymentPopup}
        />
      ) : (
        <>
          {/* ── Top action bar ───────────────────────────────────────── */}
          <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() =>
              fromDashboard
                ? navigate("/")
                : navigate(location.state?.from || "/lab-orders", { state: location.state?.fromState })
            }
            className="text-sm font-medium text-teal-600 hover:underline cursor-pointer"
          >
            ← {fromDashboard ? "Back to dashboard" : (location.state?.fromLabel || "Back to lab orders")}
          </button>

            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setBillOpen(true)} className={actionBtn}>
                <Receipt size={16} /> Bill
              </button>
             {!paymentDone && (
              <button type="button" onClick={() => setEditBillOpen(true)} className={actionBtn}>
                <Pencil size={16} /> Payment
              </button>
            )}
              <button
                type="button"
                onClick={() => paymentDone && handleSendWhatsApp()}
                disabled={!paymentDone}
                title={paymentDone ? undefined : "Payment is pending. Collect payment to send the report."}
                className={`${actionBtn} disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white`}
              >
                <MessageCircle size={16} /> WhatsApp
              </button>
              <button type="button" onClick={handlePrint} className={actionBtn}>
                <Printer size={16} /> Print
              </button>
              <button
                type="button"
                onClick={() => {
                  setDownloadError("");
                  setPreviewOpen(true);
                }}
                className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-teal-600 text-sm font-medium text-white hover:bg-teal-700 cursor-pointer"
              >
                <Download size={16} /> Download PDF
              </button>
            </div>
          </div>

          {/* ── Patient summary card ─────────────────────────────────── */}
          <div className="rounded-2xl bg-white shadow-[0_1px_3px_rgba(0,0,0,0.06)] overflow-hidden">
            <div className="h-1 bg-gradient-to-r from-teal-500 via-teal-500 to-gray-900" />
            <div className="p-6 flex flex-col lg:flex-row lg:items-center gap-6">
              <div className="flex items-center gap-4 lg:w-[34%]">
                <span className="h-16 w-16 shrink-0 rounded-full bg-teal-600 text-white text-xl font-bold flex items-center justify-center ring-4 ring-teal-100">
                  {initials}
                </span>
                <div className="min-w-0">
                  <h1 className="text-xl font-bold text-gray-900 uppercase truncate">{patient.name}</h1>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <span className="rounded-full bg-teal-50 text-teal-700 text-xs font-semibold px-2.5 py-0.5">
                      Order {orderId}
                    </span>
                    <span className="rounded-full border border-gray-200 text-gray-600 text-xs px-2.5 py-0.5">
                      Reg. {patient.regNo}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex-1 grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4 lg:border-l lg:border-gray-100 lg:pl-6">
                {[
                  { icon: User, label: "Age / Gender", value: `${ageText} · ${patient.gender || "—"}` },
                  { icon: Phone, label: "Contact", value: patient.phone || "Not recorded" },
                  { icon: Stethoscope, label: "Referred by", value: order?.referredBy || "Self" },
                  { icon: CalendarDays, label: "Registered", value: registered },
                  { icon: FileCheck2, label: "Reported", value: reportDate },
                ].map(({ icon: Icon, label, value }) => (
                  <div key={label} className="flex items-start gap-2.5">
                    <span className="mt-0.5 h-7 w-7 shrink-0 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center">
                      <Icon size={14} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] uppercase tracking-wide text-gray-400">{label}</p>
                      <p className="text-sm font-medium text-gray-900 capitalize truncate">{value}</p>
                    </div>
                  </div>
                ))}

                {/* Payment status — sits under "Referred by" */}
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 h-7 w-7 shrink-0 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center">
                    <Wallet size={14} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-wide text-gray-400">Payment</p>
                    <button
                      type="button"
                      disabled={paymentDone}
                      onClick={openPaymentPopup}
                      title={paymentDone ? "Payment received" : "Click to confirm payment"}
                      className={`mt-0.5 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-white transition-colors ${
                        paymentDone
                          ? "bg-green-600 cursor-default"
                          : "bg-red-600 hover:bg-red-700 cursor-pointer"
                      }`}
                    >
                      {paymentDone ? "Paid" : "Unpaid"}
                    </button>
                    {/* ADDED: how it was paid */}
                    {paymentDone && savedPaymentMode && (
                      <p className="text-xs text-gray-500 mt-1">via {formatPaymentMode(savedPaymentMode)}</p>
                    )}
                  </div>
                </div>

              </div>

              {/* Report QR — scan for patient, test and report details */}
              <div className="shrink-0 flex flex-col items-center gap-1 lg:border-l lg:border-gray-100 lg:pl-6">
                <QrCode value={qrText} size={96} />
                <p className="text-[10px] uppercase tracking-wide text-gray-400">Scan for details</p>
              </div>
            </div>
          </div>

          {downloadError && !isPreviewOpen && <p className="text-sm text-red-600">{downloadError}</p>}

          {/* ── Tests table ──────────────────────────────────────────── */}
          <div className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.06)] overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
              <h3 className="font-semibold text-sm text-gray-900">Tests ({billTestsWithResults.length})</h3>
              <p className="text-xs text-gray-400">Click View for the normal range and details</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px]">
                <thead>
                  <tr className="bg-gray-50 text-left">
                    <th className="px-6 py-2.5 text-xs font-medium text-gray-400 tracking-wide">No.</th>
                    <th className="py-2.5 text-xs font-medium text-gray-400 tracking-wide">TEST</th>
                    <th className="py-2.5 text-xs font-medium text-gray-400 tracking-wide">TEST AMOUNT</th>
                    <th className="px-6 py-2.5 text-xs font-medium text-gray-400 tracking-wide text-right">ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {billTestsWithResults.map((t, i) => (
                    <tr key={t.id} className="border-t border-gray-100 hover:bg-teal-50/30 transition-colors">
                      <td className="px-6 py-3.5 text-sm text-gray-400">{i + 1}</td>
                      <td className="py-3.5">
                        <p className="text-sm font-medium text-gray-900">{t.name}</p>
                        <p className="text-xs text-gray-400">{t.category}</p>
                      </td>
                      <td className="py-3.5 text-sm text-gray-900">
                        {t.packageId != null ? (
                          <span className="text-teal-600 text-xs font-medium">In package</span>
                        ) : (
                          `₹${Number(t.price || 0).toFixed(2)}`
                        )}
                      </td>
                      <td className="px-6 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => openTest(t)}
                          className="px-4 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-xs font-semibold text-teal-700 hover:bg-teal-100 cursor-pointer"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* CHANGED (follow-up): passes scheduledIds + busyId */}
          <FollowUpSuggestions
            tests={testsWithResults}
            flags={flags}
            reportDate={reportDate}
            onSchedule={handleScheduleReminder}
            scheduledIds={scheduledIds}
            busyId={busyId}
          />
        </>
      )}

      {/* ── Download PDF modal: letterhead preview ───────────────── */}
      {isPreviewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          onClick={() => setPreviewOpen(false)}
        >
          <div
            className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal header */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-gray-100">
              <h2 className="text-lg font-bold text-gray-900">Report — {patient.name}</h2>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={letterheadOn}
                    onChange={(e) => setLetterheadOn(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                  />
                  Letterhead
                </label>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={downloadingPdf}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-600 text-sm font-medium text-white hover:bg-teal-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Download size={16} />
                  {downloadingPdf ? "Preparing…" : "Download PDF"}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {downloadError && <p className="px-6 pt-3 text-sm text-red-600">{downloadError}</p>}

            {/* Scrollable preview */}
            <div className="flex-1 overflow-y-auto bg-gray-50 p-6">
              <div className="bg-white max-w-[210mm] mx-auto border border-gray-200 shadow-sm font-sans text-[#1f2937]">

                {letterheadOn && (
                  <>
                    <div className="flex items-center justify-between px-6 pt-4 pb-3">
                      <div className="flex items-center">
                        {labInfo?.logo_path ? (
                          <img src={labInfo.logo_path} alt="Logo" className="w-12 h-12 object-contain mr-3" />
                        ) : (
                          <div className="w-12 h-12 bg-teal-500 rounded-full flex items-center justify-center mr-3">
                            <span className="text-white text-[10px] font-bold">SMC</span>
                          </div>
                        )}
                        <div>
                          <h1 className="text-xl font-extrabold text-gray-900 tracking-tight leading-tight">
                            {labInfo?.lab_name || "SYNORA MEDICAL CENTRE"}
                          </h1>
                          <p className="text-[9px] text-gray-500 uppercase tracking-[0.08em] mt-0.5">
                            Accurate · Caring · Instant
                          </p>
                        </div>
                      </div>
                      <div className="text-right text-[10px] text-gray-700 leading-relaxed">
                        {labInfo?.phone && (
                          <p className="whitespace-nowrap">
                            <span className="text-teal-600 font-bold mr-1">☎</span>
                            {labInfo.phone}
                          </p>
                        )}
                        {labInfo?.email && (
                          <p className="whitespace-nowrap">
                            <span className="text-teal-600 font-bold mr-1">✉</span>
                            {labInfo.email}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="bg-[#111827] text-gray-200 text-center text-[10px] tracking-wide py-1 px-3">
                      {labInfo
                        ? [labInfo.address, labInfo.city, labInfo.state, labInfo.pincode].filter(Boolean).join(", ")
                        : "New City Hospital, Maner Road, Kozhikode, Kerala, 673004"}
                    </div>

                    <div
                      className="h-[5px] w-full"
                      style={{ background: "linear-gradient(90deg, #0d9488 0%, #0d9488 60%, #111827 60%, #111827 100%)" }}
                    />

                    {(gstInfo?.is_gst_registered || labInfo?.license_no) && (
                      <div className="text-center text-[9px] text-gray-500 pt-1 px-6">
                        {gstInfo?.is_gst_registered && (
                          <>
                            GSTIN: <strong className="text-gray-900">{gstInfo.gstin}</strong>
                            {gstInfo.legal_business_name && <> · {gstInfo.legal_business_name}</>}
                          </>
                        )}
                        {gstInfo?.is_gst_registered && labInfo?.license_no && <> &nbsp;|&nbsp; </>}
                        {labInfo?.license_no && <>Lic. No: {labInfo.license_no}</>}
                      </div>
                    )}
                  </>
                )}

                {/* Patient / sample info block */}
                <div className="flex justify-between items-start px-6 py-3 border-b border-gray-200">
                  <div className="flex-1">
                    <p className="text-[13px] font-bold text-gray-900 mb-0.5">{patient.name}</p>
                    <div className="text-[10px] text-gray-600 leading-snug">
                      <p>Age: {ageText}</p>
                      <p>Sex: {patient.gender}</p>
                      <p>PID: {patient.regNo}</p>
                      {patient.phone && <p>Phone: {patient.phone}</p>}
                    </div>
                  </div>

                  <div className="w-[62px] h-[62px] mx-[18px] shrink-0">
                    <QrCode value={qrText} size={62} />
                  </div>

                  <div className="flex-1 text-right text-[10px] text-gray-600 leading-snug">
                    <p><strong className="text-gray-900 font-semibold">Order No:</strong> {orderId}</p>
                    <p><strong className="text-gray-900 font-semibold">Ref. By:</strong> {order?.referredBy || "Self"}</p>
                    <p>Registered: {registered}</p>
                    <p>Reported: {reportDate}</p>
                  </div>
                </div>

                {/* Tests by category */}
                {Object.entries(reportRowsByCategory).map(([category, categoryRows]) => (
                  <div key={category}>
                    <div className="text-center text-[11.5px] font-extrabold uppercase tracking-[0.04em] text-gray-900 mx-6 mt-2.5 mb-1.5">
                      {category.toUpperCase()}
                    </div>

                    <div className="px-6">
                      <table className="w-full border-collapse mb-2">
                        <thead>
                          <tr>
                            <th className="text-left text-[9px] font-bold uppercase tracking-[0.03em] text-gray-700 px-1 py-1 border-b-2 border-gray-900 w-[34%]">Investigation</th>
                            <th className="text-left text-[9px] font-bold uppercase tracking-[0.03em] text-gray-700 px-1 py-1 border-b-2 border-gray-900 w-[22%]">Result</th>
                            <th className="text-left text-[9px] font-bold uppercase tracking-[0.03em] text-gray-700 px-1 py-1 border-b-2 border-gray-900 w-[28%]">Reference Value</th>
                            <th className="text-left text-[9px] font-bold uppercase tracking-[0.03em] text-gray-700 px-1 py-1 border-b-2 border-gray-900 w-[16%]">Unit</th>
                          </tr>
                        </thead>
                        <tbody>
                          {categoryRows.map((row) => {
                            if (row.kind === "group") {
                              return (
                                <tr key={`group-${row.id}`} className="break-inside-avoid">
                                  <td
                                    colSpan={4}
                                    className="px-2 py-1 text-[10.5px] font-bold text-teal-700 bg-teal-50 border-b border-teal-100"
                                    style={{ boxShadow: "inset 3px 0 0 #0d9488" }}
                                  >
                                    {row.name}
                                  </td>
                                </tr>
                              );
                            }
                            const t = row.test;
                            // calculateFlag() returns "High" / "Low" / "Normal" — compare in lowercase
                            const flag = String(flags[t.id] ?? "").toLowerCase();
                            const isAbnormal = ["low", "high", "abnormal", "critical"].includes(flag);
                            return (
                              <tr key={t.id} className="break-inside-avoid">
                                <td
                                  className="px-1 py-1 text-[10.5px] text-gray-800 border-b border-gray-100"
                                  style={row.kind === "parameter" ? { paddingLeft: 16 } : undefined}
                                >
                                  {t.name}
                                </td>
                                <td
                                  className={`px-1 py-1 text-[10.5px] border-b border-gray-100 ${
                                    isAbnormal ? "font-bold text-gray-900" : "font-normal text-gray-900"
                                  }`}
                                >
                                  {results[t.id] || "—"}
                                </td>
                                <td className="px-1 py-1 text-[10.5px] text-gray-500 border-b border-gray-100">{t.range || "—"}</td>
                                <td className="px-1 py-1 text-[10.5px] text-gray-500 border-b border-gray-100">{t.unit || ""}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}

                {/* Signatures (Technician, Lab Assistant, Lab Incharge from Lab Settings) */}
                {signatories.length > 0 && (
                  <div className="flex justify-between gap-6 px-7 pt-2 pb-1">
                    {signatories.map((sig, i) => (
                      <div key={i} className="flex-1 min-w-0 max-w-[210px] text-center">
                        {sig.image ? (
                          <img
                            src={resolveImg(sig.image)}
                            alt="Signature"
                            className="h-10 max-w-[160px] object-contain mx-auto mb-0.5"
                          />
                        ) : (
                          <div className="h-10" />
                        )}
                        <div className="border-t border-gray-400 mb-[3px]" />
                        <p className="text-[10px] font-bold text-gray-900">{sig.name}</p>
                        {sig.role && <p className="text-[9px] text-gray-500 capitalize">{sig.role}</p>}
                      </div>
                    ))}
                  </div>
                )}

                <div className="text-center text-[9px] text-gray-500 italic px-6 pb-1.5">
                  {labInfo?.footer_note || "Reports are not valid for medico-legal purposes."}
                </div>

                <div className="flex justify-between text-[8.5px] text-gray-400 border-t border-gray-200 px-6 py-1 mt-auto">
                  <span>Generated on: {formatDateTime(new Date())}</span>
                  <span>Page 1 of 1</span>
                </div>

                <div className="bg-teal-600 text-white text-center text-[10px] font-bold tracking-[0.03em] py-1.5">
                  {labInfo?.lab_name || "SYNORA MEDICAL CENTRE"}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {isBillOpen && (
        <BillModal
          orderId={orderId}
          patient={patient}
          tests={billTestsWithResults}
          billTotal={order?.billTotal}
          homeVisitFee={order?.homeVisitFee || 0}
          discountType={discount.type}
          discountValue={discount.value}
          paymentDone={paymentDone}
          paymentMode={savedPaymentMode}
          discountPercent={discount.type === "percentage" ? discount.value : 0}
          referredBy={order?.referredBy || "Self"}
          collectionDate={collectionDate}
          reportDate={reportDate}
          onClose={() => setBillOpen(false)}
        />
      )}

      {isEditBillOpen && (
        <EditBillModal
          orderId={orderId}
          tests={billTestsWithResults}
          billTotal={order?.billTotal != null ? Number(order.billTotal) : null}
          homeVisitFee={order?.homeVisitFee || 0}
          initialDiscount={discount.value}
          initialDiscountType={discount.type}
          onClose={() => setEditBillOpen(false)}
          onSaved={(updated) => {
            setDiscount({
              type: updated.discount_type || "percentage",
              value: Number(updated.discount_value) || 0,
            });
            setEditBillOpen(false);
            showToast("Discount updated");
          }}
        />
      )}

      {/* CHANGED: Confirm Payment popup now asks how the patient paid */}
      {confirmingPayment && (
        <ModalShell
          title="Confirm Payment"
          onClose={() => !savingPayment && setConfirmingPayment(false)}
          maxWidth="max-w-md"
        >
          <div className="px-6 py-5 space-y-5">
            <p className="text-sm text-gray-600 text-center">
              Mark Order {orderId} as paid? This confirms the payment has been received.
            </p>
            {/* CHANGED (GST): payment details now match the Bill modal, including GST */}
            <div className="rounded-xl border border-gray-100 bg-gray-50 px-5 py-4 space-y-2 text-sm">
              <p className="text-xs font-medium text-gray-400 tracking-wide mb-1">PAYMENT DETAILS</p>
              <div className="flex justify-between text-gray-600">
                <span>Tests total</span>
                <span>₹{testsTotal.toFixed(2)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-gray-600">
                  <span>
                    Discount{discount.type === "percentage" ? ` (${discount.value}%)` : ""}
                  </span>
                  <span>− ₹{discountAmount.toFixed(2)}</span>
                </div>
              )}
              {homeVisitFee > 0 && (
                <div className="flex justify-between text-gray-600">
                  <span>Home visit fee</span>
                  <span>₹{homeVisitFee.toFixed(2)}</span>
                </div>
              )}
              {gstEnabled && (
                <>
                  <div className="flex justify-between text-gray-600">
                    <span>Subtotal</span>
                    <span>₹{afterDiscount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-gray-600">
                    <span>GST ({gstRate}%)</span>
                    <span>₹{gstAmount.toFixed(2)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between border-t border-gray-200 pt-2 font-semibold text-gray-900">
                <span>Total amount</span>
                <span>₹{payableAmount.toFixed(2)}</span>
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-gray-400 tracking-wide text-center mb-2">
                PAYMENT MODE
              </p>
              <PaymentModeTabs value={paymentMethod} onChange={setPaymentMethod} />
            </div>

            {/* ADDED: UPI QR, shown only when UPI is selected */}
            {paymentMethod === "UPI" && (
              <div className="rounded-xl border border-gray-100 bg-gray-50 px-5 py-5 flex flex-col items-center">
                <QrCode
                  value={`upi://pay?pa=${UPI_ID}&pn=Souhruda${
                    payableAmount > 0 ? `&am=${payableAmount.toFixed(2)}` : ""
                  }&cu=INR`}
                  size={176}
                />
                <p className="mt-3 text-sm font-semibold text-gray-900">
                  {payableAmount > 0 ? `Scan to pay ₹${payableAmount.toFixed(2)}` : "Scan to pay"}
                </p>
                <p className="mt-1 text-xs text-gray-400">{UPI_ID}</p>
              </div>
            )}
          </div>
          <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-gray-100">
            <button
              type="button"
              onClick={() => setConfirmingPayment(false)}
              disabled={savingPayment}
              className="px-4 py-2.5 rounded-lg border border-gray-200 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmPayment}
              disabled={savingPayment}
              className="px-4 py-2.5 rounded-lg bg-teal-600 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
            >
              {savingPayment ? "Saving…" : "Yes, mark as paid"}
            </button>
          </div>
        </ModalShell>
      )}

      {/* ADDED (follow-up): set / already set / error popup */}
      {followUpPopup && (
        <ModalShell
          title={
            followUpPopup.type === "success" ? "Follow-up set" :
            followUpPopup.type === "exists" ? "Already set" :
            "Something went wrong"
          }
          onClose={() => setFollowUpPopup(null)}
          maxWidth="max-w-md"
        >
          <div className="px-6 py-5">
            <p className="text-sm text-gray-600">{followUpPopup.text}</p>
          </div>
          <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-gray-100">
            <button
              type="button"
              onClick={() => setFollowUpPopup(null)}
              className="px-4 py-2.5 rounded-lg border border-gray-200 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
            >
              Close
            </button>
            {followUpPopup.type !== "error" && (
              <button
                type="button"
                onClick={() =>
                          navigate(
                            `/follow-ups?q=${encodeURIComponent(patient.regNo)}&highlight=${followUpPopup.reminderId ?? ""}`
                          )
                        }
                className="px-4 py-2.5 rounded-lg bg-teal-600 text-sm font-medium text-white hover:bg-teal-700 cursor-pointer"
              >
                View Follow-ups
              </button>
            )}
          </div>
        </ModalShell>
      )}

      {resendInfo && (
        <WhatsAppSentModal
          patientName={patient.name}
          sentAt={resendInfo.sentAt}
          onResend={() => handleSendWhatsApp(true)}
          onClose={() => setResendInfo(null)}
        />
      )}

      {isWhatsAppOpen && (
        <WhatsAppSentModal patientName={patient.name} onClose={() => setWhatsAppOpen(false)} />
      )}

      <iframe ref={iframeRef} title="report-print" style={{ display: "none" }} />
      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
    </div>
  );
}