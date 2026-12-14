// src/components/Reports/TestWiseRevenueReport.jsx
import { useState, useEffect, useCallback } from "react";
import { IndianRupee, FlaskConical, Trophy, ClipboardList } from "lucide-react";
import ReportToolbar from "./shared/ReportToolbar";
import { todayIso, daysAgoIso } from "./shared/format";
import { exportToCsv, exportToPdf } from "../../utils/reportExport";
import { getTestWiseRevenueReportApi } from "../../api/api";
import Pagination from "./shared/Pagination";

const PAGE_SIZE = 10;

// Compact summary card for this report only (the shared StatCard is taller).
const ICON_COLORS = {
  amber: "bg-amber-500",
  teal: "bg-teal-600",
  blue: "bg-blue-600",
};

function CompactStat({ label, value, sublabel, icon: Icon, color = "teal" }) {
  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.06)] px-4 py-3 flex items-start gap-3 min-w-0">
      <div className="min-w-0 flex-1">
        <p className="text-xs text-gray-500">{label}</p>
        <p className="mt-1 text-xl font-bold text-gray-900 tabular-nums">{value}</p>
        {sublabel && <div className="mt-0.5 text-xs text-gray-400 min-w-0">{sublabel}</div>}
      </div>
      {Icon && (
        <span className={`shrink-0 h-8 w-8 rounded-lg flex items-center justify-center text-white ${ICON_COLORS[color] || ICON_COLORS.teal}`}>
          <Icon size={16} />
        </span>
      )}
    </div>
  );
}

const inr = (n) =>
  `₹${Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export default function TestWiseRevenueReport({ onBack }) {
  const [dateFrom, setDateFrom] = useState(daysAgoIso(30));
  const [dateTo, setDateTo] = useState(todayIso());
  const [search, setSearch] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await getTestWiseRevenueReportApi({ dateFrom, dateTo, q: search || undefined });
      setData(res);
    } catch (err) {
      setError(err.message || "Failed to load report.");
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, search]);

  useEffect(() => {
    const timer = setTimeout(load, search ? 350 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateFrom, dateTo, search]);

  useEffect(() => {
    setPage(1);
  }, [dateFrom, dateTo, search, data]);

  const rows = data?.rows || [];
  const totalRevenue = Number(data?.summary?.total_revenue || 0);
  const topRevenue = Number(rows[0]?.revenue || 0) || 1;
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const share = (r) => (totalRevenue > 0 ? (Number(r.revenue) / totalRevenue) * 100 : 0);

  // Top Earner card: amount is the big number, the test name sits below it
  // (shortened with "…" when too long, full name on hover).
  const topName = data?.summary?.top_test ?? null;
  const topAmount = data?.summary?.top_test_revenue;
  const topRow = rows.find((r) => r.test_name === topName);
  const topSublabel = topName ? (
    <span className="block min-w-0">
      <span className="block truncate font-medium text-gray-700" title={topName}>
        {topName}
      </span>
      {topRow && (
        <span className="block text-gray-400">
          {share(topRow).toFixed(1)}% of revenue · {topRow.orders} {Number(topRow.orders) === 1 ? "order" : "orders"}
        </span>
      )}
    </span>
  ) : undefined;

  const headers = ["Rank", "Test", "Category", "Orders", "Revenue (₹)", "Share (%)"];
  const csvRows = rows.map((r, i) => [
    i + 1,
    r.test_name,
    r.category || "",
    r.orders,
    Number(r.revenue).toFixed(2),
    share(r).toFixed(1),
  ]);

  return (
    <div className="space-y-6">
      <ReportToolbar
        onBack={onBack}
        fields={[
          { label: "Date From", value: dateFrom, onChange: setDateFrom, max: dateTo },
          { label: "Date To", value: dateTo, onChange: setDateTo, min: dateFrom },
        ]}
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search test name..."
        onExportCsv={() => exportToCsv("test-wise-revenue", headers, csvRows)}
        onExportPdf={() => exportToPdf("Test-wise Revenue", headers, csvRows)}
      />

      {error && (
        <p className="rounded-lg bg-red-50 border border-red-100 px-3 py-2 text-sm text-red-600">{error}</p>
      )}

      <p className="text-xs text-gray-400 -mt-2">
        Revenue is the test price at the time of order, before discount and GST. Cancelled orders are excluded.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <CompactStat
          label="Total Test Revenue"
          value={data?.summary ? inr(data.summary.total_revenue) : "—"}
          sublabel="In selected range"
          icon={IndianRupee}
          color="amber"
        />
        <CompactStat
          label="Distinct Tests"
          value={data?.summary?.distinct_tests ?? "—"}
          sublabel="Tests that earned revenue"
          icon={FlaskConical}
          color="teal"
        />
        <CompactStat
          label="Top Earner"
          value={topAmount != null ? inr(topAmount) : "—"}
          sublabel={topSublabel}
          icon={Trophy}
          color="blue"
        />
      </div>

      <div className="bg-white rounded-xl border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.06)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50/80 border-b border-gray-100 text-left text-xs font-semibold text-gray-500">
                <th className="px-4 py-3 w-12">No.</th>
                <th className="px-4 py-3">Test</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3 text-right">Orders</th>
                <th className="px-4 py-3 text-right">Revenue</th>
                <th className="px-4 py-3 text-right">Share</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-14 text-center text-gray-400">
                    <div className="flex flex-col items-center gap-2">
                      <span className="h-6 w-6 rounded-full border-2 border-gray-200 border-t-teal-600 animate-spin" />
                      <span className="text-sm">Loading test-wise revenue…</span>
                    </div>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-14 text-center text-gray-400">
                    <div className="flex flex-col items-center gap-2">
                      <ClipboardList size={28} className="text-gray-300" />
                      <span className="text-sm font-medium text-gray-500">No revenue in this range</span>
                      <span className="text-xs text-gray-400">Try widening the dates or clearing your search.</span>
                    </div>
                  </td>
                </tr>
              ) : (
                pagedRows.map((r, i) => {
                  const rank = (safePage - 1) * PAGE_SIZE + i + 1;
                  const barWidth = Math.max(4, Math.round((Number(r.revenue) / topRevenue) * 100));
                  return (
                    <tr
                      key={r.lab_test_id || i}
                      className="border-b border-gray-50 last:border-0 odd:bg-white even:bg-gray-50/40 hover:bg-amber-50/40 transition-colors"
                    >
                      <td className="px-4 py-3 text-gray-400 tabular-nums">{rank}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-gray-900 mb-1">{r.test_name}</div>
                        <div className="h-1 rounded-full bg-gray-100 overflow-hidden max-w-[200px]">
                          <div className="h-full rounded-full bg-teal-400/80" style={{ width: `${barWidth}%` }} />
                        </div>
                      </td>
                      <td className="px-4 py-3 text-gray-500">{r.category || "—"}</td>
                      <td className="px-4 py-3 text-right text-gray-500 tabular-nums">{r.orders}</td>
                      <td className="px-4 py-3 text-right font-semibold text-gray-900 tabular-nums">{inr(r.revenue)}</td>
                      <td className="px-4 py-3 text-right text-gray-500 tabular-nums">{share(r).toFixed(1)}%</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {!loading && rows.length > 0 && (
          <div className="border-t border-gray-100 bg-gray-50/60 px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
            <span className="text-xs text-gray-400">
              Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, rows.length)} of {rows.length}{" "}
              {rows.length === 1 ? "test" : "tests"}
            </span>
            <Pagination page={safePage} totalPages={totalPages} onPageChange={setPage} />
          </div>
        )}
      </div>
    </div>
  );
}