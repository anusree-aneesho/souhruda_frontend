// src/components/LabOrders/LabOrders.jsx
import { useState, useEffect, useMemo } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { X } from "lucide-react";
import LabOrdersHeader from "./LabOrdersHeader";
import { useSelectedBranch } from "../../utils/selectedBranch";
import LabOrdersFilters from "./LabOrdersFilters";
import LabOrdersTable from "./LabOrdersTable/LabOrdersTable";
import LabOrderCard from "./LabOrdersTable/LabOrderCard";
import SampleCollectionModal from "./SampleCollectionModal";
import Toast from "../common/Toast/Toast";
import { useToast } from "../common/Toast/useToast";
import { getOrdersApi, getGstSettingsApi } from "../../api/api";
import { calcBillTotals } from "../../utils/orderPricing";
import CancelledOrderModal from "./CancelledOrderModal";
import SlotDateFilter from "../common/SlotDateFilter";
import { useAuth } from "../../Context/AuthContext";

const PER_PAGE = 10;
// The default list shows only the latest 100 orders. A search or a calendar
// range is not capped, so it finds every match in the database.
const MAX_DISPLAYED = 100;

// Roles that see every order but can only open the ones that are Completed.
// Compared after lower-casing and turning spaces/hyphens into underscores.
const OPEN_COMPLETED_ONLY_ROLES = ["front_office"];

function normalizeRole(role) {
  return String(role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function capitalize(str) {
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : str;
}

function statusLabel(status) {
  if (status === "sample_collected") return "Sample Collected";
  return capitalize(status);
}

// Converts a filter-tab label into the raw status value the backend expects.
// "All" / "Pending" / "Completed" already match; only "Sample Collected"
// needs converting, since the DB stores it as "sample_collected".
function tabToStatus(tab) {
  if (tab === "Sample Collected") return "sample_collected";
  if (tab === "Cancelled") return "cancelled";
  return tab;
}

// gstRate is passed in so the BILL column shows the real payable total
// (tests − discount + home visit fee + GST) — the same figure the bill shows.
function mapOrder(o, gstRate = 0) {
  const { grandTotal } = calcBillTotals({
    testsTotal: Number(o.bill_total) || 0,
    discountType: o.discount_type || "percentage",
    discountValue: Number(o.discount_value) || 0,
    // CHANGED: home collection orders also carry the home visit fee (0 for normal lab orders)
    homeVisitFee: Number(o.home_visit_fee) || 0,
    gstRate,
  });

  return {
    orderId: o.order_no,
    patient: o.patient?.display_name || [o.patient?.first_name, o.patient?.last_name].filter(Boolean).join(" "),
    regNo: o.patient?.patient_number || "",
    tests: o.items_count ?? o.items?.length ?? 0,
    testNames: (o.items || []).map((item) => item.lab_test?.name).filter(Boolean),
    status: statusLabel(o.status),
    // Shows when the order was last updated (falls back to the order date).
    date: (o.updated_at || o.ordered_at)
      ? new Date(o.updated_at || o.ordered_at).toLocaleString("en-GB", {
          day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
        })
      : "",
    bill: Number(grandTotal || 0).toFixed(2),
    rawStatus: o.status,
    // Paid / Unpaid tag in the Payment column
    paymentStatus: o.payment_status,
    items: o.items || [],
    isHomeCollection: Boolean(o.home_collection_id),
  };
}

// Daily Brief links -> which brief list to show (same conditions as the brief's counts).
//   /lab-orders?status=pending            orders awaiting results today (pending + sample collected)
//   /lab-orders?date=today                orders today (not cancelled)
//   /lab-orders?status=cancelled&date=today  orders cancelled today
//   /lab-orders?flag=abnormal&date=today  orders with abnormal results entered today
const BRIEF_LABELS = {
  awaiting_results: "Orders awaiting results today",
  orders_today: "Orders today",
  cancelled_today: "Orders cancelled today",
  abnormal_today: "Orders with abnormal results today",
};

function briefFromParams(sp) {
  if (sp.get("flag") === "abnormal") return "abnormal_today";
  if (sp.get("status") === "pending") return "awaiting_results";
  if (sp.get("status") === "cancelled" && sp.get("date") === "today") return "cancelled_today";
  if (sp.get("date") === "today") return "orders_today";
  return null;
}

export default function LabOrders() {
  const location = useLocation();
  const navigate = useNavigate();
  const { toast, showToast, hideToast } = useToast();
  const { user } = useAuth();

  // Front office sees every order, but can only open Completed ones.
  const isOpenRestricted = OPEN_COMPLETED_ONLY_ROLES.includes(normalizeRole(user?.role));
  const canOpenOrder = (order) => !isOpenRestricted || order.rawStatus === "completed";

  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get("tab") === "pending" ? "Pending" : "All";
  const initialToday = searchParams.get("today") === "1";

  const [dates, setDates] = useState(null);

  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState(initialTab);
  const [isTodayFilter, setIsTodayFilter] = useState(initialToday);
  // Daily Brief link filter (null when the page was opened normally)
  const [briefFilter, setBriefFilter] = useState(() => briefFromParams(searchParams));
  const [rawOrders, setRawOrders] = useState([]);
  const [gstInfo, setGstInfo] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [page, setPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [modalOrder, setModalOrder] = useState(null);
  const [cancelledOrder, setCancelledOrder] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const branchId = useSelectedBranch()?.id ?? null; // refetch when branch changes

  // GST setting — needed so the BILL column matches the payable total.
  useEffect(() => {
    getGstSettingsApi()
      .then((res) => setGstInfo(res.data))
      .catch(() => setGstInfo(null));
  }, []);

  const gstRate = gstInfo?.is_gst_registered ? Number(gstInfo.gst_rate) || 0 : 0;

  // OrderDetail navigates here with { justDeleted: { orderId, patientName } }
  // right after a successful order deletion — same pattern as the justBooked
  // / justCreated toasts elsewhere. Refetch so the removed order actually
  // disappears from the list, and clear the state afterward.
  useEffect(() => {
    if (location.state?.justDeleted) {
      const { orderId, patientName } = location.state.justDeleted;
      showToast(`Order #${orderId} deleted for ${patientName || "patient"}`);
      navigate(location.pathname, { replace: true, state: {} });
      setRefreshKey((k) => k + 1);
    }
  }, [location.state, location.pathname, navigate, showToast]);

  useEffect(() => {
    if (location.state?.justCreated) {
      const { orderId, patientName } = location.state.justCreated;
      showToast(`Order #${orderId} created for ${patientName || "patient"}`);
      navigate(location.pathname, { replace: true, state: {} });
      setRefreshKey((k) => k + 1);
    }
  }, [location.state, location.pathname, navigate, showToast]);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);

    getOrdersApi({
      today: isTodayFilter ? 1 : undefined,
      brief: briefFilter || undefined,
      status: tabToStatus(activeTab),
      q: search,
      date_from: dates?.date_from,
      date_to: dates?.date_to,
      page,
      per_page: PER_PAGE,
    })
      .then((res) => {
        if (!cancelled) {
          const rows = res.data || [];
          const serverTotal = res.total ?? res.meta?.total ?? 0;
          const serverLastPage = res.last_page ?? res.meta?.last_page ?? 1;
          const capped = !search.trim() && !dates?.date_from && !dates?.date_to;

          if (capped && serverTotal > MAX_DISPLAYED) {
            // newest first, so the first 100 rows overall are the latest 100
            setRawOrders(rows.slice(0, Math.max(0, MAX_DISPLAYED - (page - 1) * PER_PAGE)));
            setLastPage(Math.ceil(MAX_DISPLAYED / PER_PAGE));
            setTotal(MAX_DISPLAYED);
          } else {
            setRawOrders(rows);
            setLastPage(serverLastPage);
            setTotal(serverTotal);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err.message);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab, isTodayFilter, briefFilter, search, dates?.date_from, dates?.date_to, page, refreshKey, branchId]);


  // Map after both the orders and the GST rate are known, so the bill
  // updates automatically if the GST setting loads after the list.
  const orders = useMemo(
    () => rawOrders.map((o) => mapOrder(o, gstRate)),
    [rawOrders, gstRate]
  );

  // Reset to page 1 whenever the filter or search changes.
  useEffect(() => {
    setPage(1);
  }, [activeTab, isTodayFilter, briefFilter, search, dates?.date_from, dates?.date_to, branchId]);

  function handleDateChange(v) {
    setDates(v);
    if ((v?.date_from || v?.date_to) && isTodayFilter) clearTodayFilter();
  }

  // Clicking any of All / Pending / Completed drops the "Today" filter and
  // returns to normal tab-driven browsing.
  function handleTabChange(tab) {
    setActiveTab(tab);
    if (briefFilter) clearBriefFilter();
    if (isTodayFilter) {
      setIsTodayFilter(false);
      if (searchParams.get("today")) {
        const next = new URLSearchParams(searchParams);
        next.delete("today");
        setSearchParams(next, { replace: true });
      }
    }
  }

  function clearBriefFilter() {
    setBriefFilter(null);
    const next = new URLSearchParams(searchParams);
    next.delete("flag");
    next.delete("date");
    next.delete("status");
    setSearchParams(next, { replace: true });
  }

  function clearTodayFilter() {
    setIsTodayFilter(false);
    if (searchParams.get("today")) {
      const next = new URLSearchParams(searchParams);
      next.delete("today");
      setSearchParams(next, { replace: true });
    }
  }

  // Pending orders need a "sample collected" confirmation step before
  // opening the order detail / results page. Anything past pending
  // (sample_collected, completed) opens straight through, as before.
  // Restricted roles (front office) can only open Completed orders.
  function handleOpenOrder(order) {
    if (!canOpenOrder(order)) return;

    if (order.rawStatus === "pending") {
      setModalOrder(order);
    } else if (order.rawStatus === "cancelled") {
      setCancelledOrder(order);
    } else {
      navigate(`/lab-orders/${order.orderId}`);
    }
  }

  function handleSampleCollected(orderId, patientName) {
    setModalOrder(null);
    navigate(`/lab-orders/${orderId}`, {
      state: { justCollected: { orderId, patientName } },
    });
  }

  const filteredOrders = useMemo(() => orders, [orders]);

  return (
    <div className="space-y-6">
      <LabOrdersHeader />

      <div className="bg-white rounded-xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.06)] space-y-5">
        <LabOrdersFilters
          search={search}
          onSearchChange={setSearch}
          activeTab={isTodayFilter || briefFilter ? null : activeTab}
          onTabChange={handleTabChange}
          dateFilter={<SlotDateFilter onChange={handleDateChange} />}
        />

        {briefFilter && (
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-2 rounded-full text-xs font-medium px-3 py-1 ${
                briefFilter === "abnormal_today" ? "bg-red-50 text-red-700" : "bg-teal-50 text-teal-700"
              }`}
            >
              {BRIEF_LABELS[briefFilter]}
              <button
                type="button"
                aria-label="Clear filter"
                onClick={clearBriefFilter}
                className="cursor-pointer hover:opacity-70"
              >
                ✕
              </button>
            </span>
          </div>
        )}

        {loadError && (
          <p className="text-sm text-red-500 text-center py-2">{loadError}</p>
        )}

        {isLoading ? (
          <p className="text-sm text-gray-400 text-center py-6">Loading orders…</p>
        ) : (
          <>
            <div className="hidden md:block">
              <LabOrdersTable orders={filteredOrders} onOpen={handleOpenOrder} canOpen={canOpenOrder} />
            </div>
            <div className="md:hidden space-y-3">
              {filteredOrders.map((order) => (
                <LabOrderCard
                  key={order.orderId}
                  {...order}
                  onOpen={handleOpenOrder}
                  canOpen={canOpenOrder(order)}
                />
              ))}
            </div>

            {filteredOrders.length === 0 && (
              <p className="text-sm text-gray-400 text-center py-6">
                {briefFilter
                  ? `No matching orders (${BRIEF_LABELS[briefFilter].toLowerCase()}).`
                  : isTodayFilter
                  ? "No orders today."
                  : dates
                  ? `No orders for ${dates.label}.`
                  : "No orders found."}
              </p>
            )}

            {filteredOrders.length > 0 && lastPage > 1 && (
              <div className="flex items-center justify-between border-t border-gray-100 pt-2 !mt-1">
                <p className="text-xs text-gray-500">
                  Page {page} of {lastPage} · {total} orders
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1}
                    className="px-2.5 py-1 rounded-lg border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
                  >
                    ← Prev
                  </button>
                  <button
                    onClick={() => setPage((p) => Math.min(lastPage, p + 1))}
                    disabled={page >= lastPage}
                    className="px-2.5 py-1 rounded-lg border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
                  >
                    Next →
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {cancelledOrder && (
        <CancelledOrderModal
          order={cancelledOrder}
          onClose={() => setCancelledOrder(null)}
        />
      )}

      {modalOrder && (
        <SampleCollectionModal
          order={modalOrder}
          onClose={() => setModalOrder(null)}
          onConfirmed={(orderId) => handleSampleCollected(orderId, modalOrder.patient)}
          onCancelled={(orderId) => {
            showToast(`Order #${orderId} cancelled for ${modalOrder.patient || "patient"}`);
            setModalOrder(null);
            setRefreshKey((k) => k + 1);
          }}
        />
      )}

      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
    </div>
  );
}