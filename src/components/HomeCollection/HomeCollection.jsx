// src/components/HomeCollection/HomeCollection.jsx
import { useEffect, useState, useCallback, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Search, X } from "lucide-react";
import HomeCollectionHeader from "./HomeCollectionHeader";
import { useSelectedBranch } from "../../utils/selectedBranch";
import HomeCollectionStats from "./HomeCollectionStats";
import HomeCollectionTable from "./HomeCollectionTable/HomeCollectionTable";
import HomeCollectionCard from "./HomeCollectionTable/HomeCollectionCard";
import Pagination from "../common/Pagination";
import SlotDateFilter from "../common/SlotDateFilter"; // ADDED: calendar filter
import Toast from "../common/Toast/Toast";
import { useToast } from "../common/Toast/useToast";
import { getHomeCollectionRequestsApi } from "../../api/api";
import { formatNameWithTitle } from "../Patients/patientTitles";
import { useHomeCollectionModal } from "../../Context/HomeCollectionModalContext";
import { useAuth } from "../../Context/AuthContext";

// Roles that see every request but can only open the ones whose status is "report_ready".
// Compared after lower-casing and turning spaces/hyphens into underscores.
const OPEN_REPORT_READY_ONLY_ROLES = ["front_office"];

function normalizeRole(role) {
  return String(role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

// Backend enum -> display label, e.g. "en_route" -> "En Route"
function formatStatus(status) {
  return (status || "")
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

// Backend payment_mode ("upi"/"cash"/"card") -> display label used by the badge styles.
// CHANGED: when there is no payment mode (payment not received yet) show "Pending".
function formatPayment(mode) {
  if (mode === "upi") return "UPI";
  if (mode === "cash") return "Cash";
  if (mode === "card") return "Card";
  return mode ? mode : "Pending";
}

function formatDate(dateStr) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("en-GB", {
    day: "2-digit", month: "short", year: "numeric",
  });
}

// Local (browser) calendar date as YYYY-MM-DD — matches DashboardStats.jsx's
// todayLocalDate(), avoiding a UTC day-off-by-one near midnight.
function todayLocalDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Backend already returns requests newest-first (`->latest()`), so no
// re-sorting is needed here — just cap and paginate what comes in.
// The cap only applies to the default list; a search or calendar range shows
// every match from the database.
const MAX_DISPLAYED = 100;
const PAGE_SIZE = 10;

function mapRequest(r) {
  return {
    requestId: r.hc_code,
    patient: r.patient?.name ? formatNameWithTitle(r.patient.title, r.patient.name) : "—",
    tests: r.tests?.length || 0,
    distance: r.distance_km != null ? `${r.distance_km} km` : "—",
    date: formatDate(r.slot_date),
    slotDateRaw: r.slot_date,
    slot: r.slot_label,
    queueNo: null,
    payment: formatPayment(r.payment_mode),
    technician: r.technician?.name ? formatNameWithTitle(r.technician.title, r.technician.name) : "Unassigned",
    status: formatStatus(r.status),
    // Raw backend status (e.g. "report_ready"), used to decide whether Open is allowed.
    rawStatus: r.status,
    // Which stat card this row belongs to, so clicking a card can filter
    // the table by the same grouping the counts already use — null for
    // anything not shown on a card (e.g. cancelled).
    bucket: bucketStatus(r.status),
    // Unpaid and not cancelled — what the "Payment Pending" card adds up and filters by.
    paymentPending: r.status !== "cancelled" && r.payment_status !== "paid",
  };
}

// Daily Brief links -> which brief list to show (same conditions as the brief's counts).
//   /home-collection?status=in_progress  -> requests in progress today
//   /home-collection?status=requested    -> requests awaiting assignment today
const BRIEF_LABELS = {
  in_progress: "In progress today",
  awaiting_assignment: "Awaiting assignment today",
};

function briefFromParams(sp) {
  const s = sp.get("status");
  if (s === "in_progress") return "in_progress";
  if (s === "requested") return "awaiting_assignment";
  return null;
}

// Same 4 buckets as the stat cards, for the "Showing: X" chip's label.
const FILTER_LABELS = {
  requested: "Requested",
  inProgress: "In Progress",
  reportReady: "Report Ready",
  sentToPatient: "Sent to Patient",
  cancelled: "Cancelled",
  paymentPending: "Payment Pending",
};

// Bucket the raw statuses into the four summary cards
function bucketStatus(status) {
  const inProgressStatuses = ["assigned", "en_route", "collected", "processing"];
  if (status === "requested") return "requested";
  if (inProgressStatuses.includes(status)) return "inProgress";
  if (status === "report_ready") return "reportReady";
  if (status === "sent") return "sentToPatient";
  if (status === "cancelled") return "cancelled";
  return null;
}

function computeCounts(rows) {
  return rows.reduce(
    (acc, r) => {
      const bucket = bucketStatus(r.status);
      if (bucket) acc[bucket] += 1;
      return acc;
    },
    { requested: 0, inProgress: 0, reportReady: 0, sentToPatient: 0, cancelled: 0 }
  );
}

// Money still to be collected: every non-cancelled request that isn't paid yet
function computePendingPayment(rows) {
  return rows.reduce(
    (acc, r) => {
      if (r.status === "cancelled" || r.payment_status === "paid") return acc;
      acc.count += 1;
      acc.total += Number(r.grand_total) || 0;
      return acc;
    },
    { count: 0, total: 0 }
  );
}

export default function HomeCollection() {
  const { user } = useAuth();
  // Front office sees every request, but can only open Report Ready ones.
  const isOpenRestricted = OPEN_REPORT_READY_ONLY_ROLES.includes(normalizeRole(user?.role));
  // Front office can open requests whose report is ready or already sent.
  const FRONT_OFFICE_OPENABLE = ["report_ready", "sent"];
  const canOpenRequest = (req) => !isOpenRestricted || FRONT_OFFICE_OPENABLE.includes(req.rawStatus);

  const [rawRequests, setRawRequests] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  // ADDED: calendar range from SlotDateFilter — { date_from, date_to, label } or null
  const [dates, setDates] = useState(null);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState(null);
  const { toast, showToast, hideToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [dateFilter, setDateFilter] = useState(
    searchParams.get("filter") === "today" ? "today" : null
  );
  // Daily Brief link filter (null when the page was opened normally)
  const [briefFilter, setBriefFilter] = useState(() => briefFromParams(searchParams));
  const { activeId } = useHomeCollectionModal();
  const prevActiveIdRef = useRef(null);
  const searchInputRef = useRef(null);
  const branchId = useSelectedBranch()?.id ?? null; // refetch when branch changes
  const [searchResults, setSearchResults] = useState(null); // null = no search/calendar filter active

  const load = useCallback(async () => {
    try {
      const data = await getHomeCollectionRequestsApi();
      setRawRequests(Array.isArray(data) ? data : data.data || []);
    } catch (err) {
      setError(err.message || "Couldn't load home collection requests.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, branchId]);

  // CHANGED: runs for a search term, a calendar range, or both together.
  // Typing waits 300ms; picking a date range applies straight away.
  // The count cards still use the full list. rawRequests is a dependency so
  // an active filter is re-run after a reload (e.g. when the branch changes).
  useEffect(() => {
    const q = search.trim();
    if (!q && !dates && !briefFilter) {
      setSearchResults(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const params = {};
        if (briefFilter) params.brief = briefFilter;
        if (q) params.q = q;
        if (dates) {
          params.date_from = dates.date_from;
          params.date_to = dates.date_to;
        }
        const data = await getHomeCollectionRequestsApi(params);
        if (!cancelled) setSearchResults(Array.isArray(data) ? data : data.data || []);
      } catch {
        if (!cancelled) setSearchResults([]);
      }
    }, q ? 300 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, dates, rawRequests, briefFilter]);

  // NewOrderModal navigates back here with { justBooked: created } right
  // after a successful booking (same route, so React Router won't remount
  // this component on its own) — refetch so the new request shows up
  // without the user having to manually reload the page.
  useEffect(() => {
    if (location.state?.justBooked) {
      const { hc_code, patient } = location.state.justBooked;
      load();
      showToast(`${hc_code || "Request"} booked for ${patient?.name || "patient"}`);
      // Clear the state so a later back-navigation or manual refresh to
      // this page doesn't keep re-triggering a refetch on stale state.
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location.state, location.pathname, navigate, load, showToast]);

  // The detail modal (Assign Technician, Confirm Collected, Mark
  // Processing, Send WhatsApp, etc.) lives globally via
  // HomeCollectionModalContext, not inside this page — so it has no way to
  // tell this list "something changed." Instead, refetch whenever the modal
  // transitions from open to closed, which covers every action inside it
  // in one place rather than wiring a refresh into each button.
  useEffect(() => {
    if (prevActiveIdRef.current && !activeId) {
      load();
    }
    prevActiveIdRef.current = activeId;
  }, [activeId, load]);

  const requests = (searchResults ?? rawRequests).map(mapRequest);
  const counts = computeCounts(rawRequests);
  const pendingPayment = computePendingPayment(rawRequests);

  const today = todayLocalDate();
  const term = search.trim().toLowerCase();
  const filteredRequests = requests.filter((r) => {
    const matchesStatus =
      !statusFilter ||
      (statusFilter === "paymentPending" ? r.paymentPending : r.bucket === statusFilter);
    const matchesDate = !dateFilter || r.slotDateRaw === today;
    return matchesStatus && matchesDate;
  });

  // Clicking an already-active stat card clears the filter back to "All".
  function handleFilterChange(key) {
    setStatusFilter((prev) => (prev === key ? null : key));
    setPage(1);
  }

  function clearSearch() {
  setSearch("");
  searchInputRef.current?.focus();
  }

  function clearBriefFilter() {
    setBriefFilter(null);
    setPage(1);
    const next = new URLSearchParams(searchParams);
    next.delete("status");
    setSearchParams(next, { replace: true });
  }

  function clearDateFilter() {
    setDateFilter(null);
    setPage(1);
    if (searchParams.get("filter")) {
      const next = new URLSearchParams(searchParams);
      next.delete("filter");
      setSearchParams(next, { replace: true });
    }
  }

  // ADDED: called by the calendar picker on Apply / Clear.
  // The calendar replaces the "Today" shortcut so the two don't fight.
  function handleDatesChange(v) {
    setDates(v);
    setPage(1);
    if (dateFilter) clearDateFilter();
  }

  // Newest-first, 10 per page. Capped to the latest 100 — except while a search
  // or a calendar range is active, so those show every match in the database
  // (e.g. "2026" really shows every slot in 2026).
  const displayedRequests = filteredRequests.slice(
    0,
    dates || search.trim() ? Infinity : MAX_DISPLAYED
  );
  const totalPages = Math.max(1, Math.ceil(displayedRequests.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRequests = displayedRequests.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  // Any time the search term, date filter, calendar range or branch changes,
  // start back at page 1 — otherwise a narrower result set can leave the user
  // stranded on a now-empty page.
  useEffect(() => {
    setPage(1);
  }, [search, dateFilter, dates, branchId, briefFilter]);

  return (
    <div className="space-y-6">
      <HomeCollectionHeader />
      <HomeCollectionStats counts={counts} pendingPayment={pendingPayment} activeFilter={statusFilter} onFilterChange={handleFilterChange} />

      <div className="flex flex-wrap items-center gap-3">
      <div className="relative w-full sm:w-80">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          ref={searchInputRef}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && search) clearSearch();
          }}
          placeholder="Search by patient, request ID, technician, or status..."
          className="w-full rounded-lg border border-gray-200 bg-gray-50 pl-9 pr-9 py-2.5 text-sm outline-none focus:border-teal-500 focus:ring-1 focus:ring-teal-500 focus:bg-white transition-colors"
        />
        {search && (
          <button
            type="button"
            onClick={clearSearch}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-gray-400 hover:bg-gray-200 hover:text-gray-600 transition-colors cursor-pointer"
          >
            <X size={16} />
          </button>
        )}
      </div>

        {/* ADDED: calendar filter — day, range, month or year */}
        <SlotDateFilter onChange={handleDatesChange} />

        {statusFilter && (
          <button
            onClick={() => setStatusFilter(null)}
            className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 border border-teal-200 text-teal-700 text-xs font-medium pl-3 pr-2 py-1.5 hover:bg-teal-100 cursor-pointer"
          >
            Showing: {FILTER_LABELS[statusFilter]}
            <X size={14} />
          </button>
        )}

        {briefFilter && (
          <button
            onClick={clearBriefFilter}
            className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 border border-teal-200 text-teal-700 text-xs font-medium pl-3 pr-2 py-1.5 hover:bg-teal-100 cursor-pointer"
          >
            Showing: {BRIEF_LABELS[briefFilter]}
            <X size={14} />
          </button>
        )}

        {dateFilter && (
          <button
            onClick={clearDateFilter}
            className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 border border-teal-200 text-teal-700 text-xs font-medium pl-3 pr-2 py-1.5 hover:bg-teal-100 cursor-pointer"
          >
            Showing: Today
            <X size={14} />
          </button>
        )}
      </div>

      <div className="bg-white rounded-xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.06)] space-y-4">
        {isLoading && <p className="text-sm text-gray-400">Loading home collection requests…</p>}
        {!isLoading && error && <p className="text-sm text-red-600">{error}</p>}
        {!isLoading && !error && rawRequests.length === 0 && (
          <p className="text-sm text-gray-400">No home collection requests yet.</p>
        )}
        {!isLoading && !error && rawRequests.length > 0 && filteredRequests.length === 0 && (
          <p className="text-sm text-gray-400">
            {briefFilter && !term
              ? `No requests ${BRIEF_LABELS[briefFilter].toLowerCase()}.`
              : term && (statusFilter || dateFilter || dates || briefFilter)
              ? `No requests match "${search}" in this category.`
              : term
              ? `No requests match "${search}".`
              : dates
              ? `No requests slotted in ${dates.label}.`
              : "No requests in this category."}{" "}
            {statusFilter && (
              <button onClick={() => setStatusFilter(null)} className="text-teal-600 font-medium hover:underline">
                Clear filter
              </button>
            )}
            {dateFilter && (
              <button onClick={clearDateFilter} className="text-teal-600 font-medium hover:underline">
                Clear filter
              </button>
            )}
          </p>
        )}

        {!isLoading && !error && pageRequests.length > 0 && (
          <>
            <div className="hidden md:block">
              <HomeCollectionTable
                requests={pageRequests}
                onCancelled={load}
                canOpen={canOpenRequest}
              />
            </div>
            <div className="md:hidden space-y-3">
              {pageRequests.map((req) => (
                <HomeCollectionCard
                  key={req.requestId}
                  {...req}
                  onCancelled={load}
                  canOpen={canOpenRequest(req)}
                />
              ))}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2">
              <p className="text-xs text-gray-400">
                Showing {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, displayedRequests.length)} of {displayedRequests.length}
              </p>
              <Pagination page={safePage} totalPages={totalPages} onPageChange={setPage} />
            </div>
          </>
        )}
      </div>

      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
    </div>
  );
}