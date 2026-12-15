import { useState, useEffect, useMemo } from "react";
import { X } from "lucide-react";
import { getOrdersApi } from "../../api/api";
import { RANGES, getRangeBounds } from "../../utils/dateRange";

const STATUS_STYLES = {
  completed: "bg-green-100 text-green-700",
  pending: "bg-amber-100 text-amber-700",
  sample_collected: "bg-blue-100 text-blue-700",
  cancelled: "bg-red-100 text-red-700",
};

function statusLabel(s) {
  return (s || "").split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

// The server returns at most 100 orders per page, so the latest 500 are
// fetched as up to 5 pages.
const PAGE_SIZE = 100;
const MAX_PAGES = 5;

async function loadRecentOrders() {
  const first = await getOrdersApi({ per_page: PAGE_SIZE });
  const pages = Math.min(first.last_page || 1, MAX_PAGES);

  const rest = await Promise.all(
    Array.from({ length: pages - 1 }, (_, i) =>
      getOrdersApi({ per_page: PAGE_SIZE, page: i + 2 })
    )
  );

  return [first, ...rest].flatMap((res) => res.data || []);
}

export default function OrdersOverTimeModal({ initialRange = "Today", onClose }) {
  
  const [range, setRange] = useState(initialRange);
  const [statusFilter, setStatusFilter] = useState("all");
  const [allOrders, setAllOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    loadRecentOrders()
      .then((rows) => {
        if (!cancelled) setAllOrders(rows);
      })
      .catch(() => {
        if (!cancelled) setAllOrders([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, []);

  // Orders in the selected range
  const orders = useMemo(() => {
    const [start, end] = getRangeBounds(range);
    return allOrders.filter((o) => {
      const d = new Date(o.ordered_at);
      return d >= start && d < end;
    });
  }, [allOrders, range]);

  const count = (status) => {
    if (status === "cancelled") {
      return orders.filter((o) => o.is_cancelled).length;
    }
    return orders.filter((o) => o.status === status && !o.is_cancelled).length;
  };

  // Orders after applying the selected tile filter
  const visible =
    statusFilter === "all"
      ? orders
      : statusFilter === "cancelled"
      ? orders.filter((o) => o.is_cancelled)
      : orders.filter((o) => o.status === statusFilter && !o.is_cancelled);

  const totalBill = visible.reduce((sum, o) => sum + Number(o.bill_total || 0), 0);

  const tiles = [
    { key: "all", label: "Total Orders", value: orders.length, cls: "bg-gray-50 text-gray-900" },
    { key: "completed", label: "Completed", value: count("completed"), cls: "bg-green-50 text-green-700" },
    { key: "pending", label: "Pending", value: count("pending"), cls: "bg-amber-50 text-amber-700" },
    { key: "sample_collected", label: "Sample Collected", value: count("sample_collected"), cls: "bg-blue-50 text-blue-700" },
    { key: "cancelled", label: "Cancelled", value: count("cancelled"), cls: "bg-red-50 text-red-700" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
          <h2 className="text-lg font-semibold text-gray-900">Orders Over Time</h2>
          <button onClick={onClose} className="rounded-full p-2 text-gray-500 hover:bg-gray-100 cursor-pointer">
            <X size={18} />
          </button>
        </div>

        {/* Range filter */}
        <div className="flex flex-wrap gap-2 px-6 pt-4">
          {RANGES.map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                r === range
                  ? "bg-teal-600 text-white"
                  : "border border-gray-200 text-gray-600 hover:bg-gray-50"
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        {/* Summary tiles (click to filter, click again to clear) */}
        <div className="grid grid-cols-2 gap-3 px-6 py-4 sm:grid-cols-3 lg:grid-cols-5">
          {tiles.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setStatusFilter(statusFilter === t.key ? "all" : t.key)}
              className={`rounded-lg p-3 text-left cursor-pointer transition hover:shadow-md ${t.cls} ${
                statusFilter === t.key ? "ring-2 ring-teal-600 ring-offset-1" : ""
              }`}
            >
              <p className="text-xs opacity-80">{t.label}</p>
              <p className="text-xl font-bold">{t.value}</p>
            </button>
          ))}
        </div>

        {/* Orders table */}
        {/* Fixed height: the box keeps its size when you switch the range, so it
            doesn't jump. The old rows stay (dimmed) until the new ones arrive. */}
        <div className="relative h-[340px] shrink-0 overflow-y-auto">
          {loading && (
            <div className="absolute inset-0 z-20 flex items-center justify-center">
              <div className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-teal-500 border-t-transparent" />
            </div>
          )}
          {!loading && visible.length === 0 ? (
            <p className="py-10 text-center text-xs text-gray-400">No orders match this filter.</p>
          ) : (
            <table className={`w-full text-sm transition-opacity duration-150 ${loading ? "pointer-events-none opacity-30" : ""}`}>
              <thead className="bg-gray-50 text-left text-xs text-gray-500">
                <tr>
                  <th className="px-6 py-2 font-medium">Order</th>
                  <th className="py-2 font-medium">Patient</th>
                  <th className="py-2 font-medium">Date</th>
                  <th className="py-2 font-medium">Status</th>
                  <th className="px-6 py-2 text-right font-medium">Bill</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((o) => (
                  <tr
                      key={o.order_no}
                      className="border-b border-gray-100"
                    >
                    <td className="px-6 py-3 text-gray-500">{o.order_no}</td>
                    <td className="py-3 font-medium text-gray-900">
                      {o.patient?.display_name || [o.patient?.first_name, o.patient?.last_name].filter(Boolean).join(" ")}
                      {o.patient?.patient_number && (
                        <span className="ml-1 font-normal text-gray-400">
                          · {o.patient.patient_number}
                        </span>
                      )}
                    </td>
                    <td className="py-3 text-gray-500">
                      {new Date(o.ordered_at).toLocaleString("en-GB", {
                        day: "2-digit", month: "short", hour: "numeric", minute: "2-digit",
                      })}
                    </td>
                    <td className="py-3">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        o.is_cancelled ? STATUS_STYLES.cancelled : (STATUS_STYLES[o.status] || "bg-gray-100 text-gray-500")
                      }`}>
                        {o.is_cancelled ? "Cancelled" : statusLabel(o.status)}
                      </span>
                    </td>
                    <td className="px-6 py-3 text-right font-medium text-gray-900">
                      ₹{Number(o.bill_total || 0).toLocaleString("en-IN")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-gray-100 bg-gray-50 px-6 py-4 rounded-b-2xl">
          <p className="text-sm text-gray-500">
            Total bill: <span className="font-semibold text-gray-900">₹{totalBill.toLocaleString("en-IN")}</span>
          </p>
          <button onClick={onClose} className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}