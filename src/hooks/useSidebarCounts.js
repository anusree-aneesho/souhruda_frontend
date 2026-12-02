// src/hooks/useSidebarCounts.js
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { getSidebarCountsApi } from "../api/api";
import { useViewBranch } from "../utils/selectedBranch";

const EMPTY_COUNTS = {
  followUpsOverdue: 0,
  pendingResults: 0,
  homeCollectionsUnassigned: 0,
};

const REFRESH_MS = 60 * 1000;

// Sidebar badge counts, read from one lightweight endpoint (GET /sidebar-counts).
// Refreshes on every page change, every minute, when the tab regains focus,
// and when an admin switches branch. A failed request keeps the last known
// counts, so badges never flicker to zero.
export default function useSidebarCounts() {
  const { pathname } = useLocation();
  const view = useViewBranch();
  const [counts, setCounts] = useState(EMPTY_COUNTS);

  useEffect(() => {
    let cancelled = false;

    function load() {
      // Not logged in (e.g. on the login page): nothing to fetch
      if (!localStorage.getItem("souhruda_auth_token")) return;

      getSidebarCountsApi()
        .then((res) => {
          if (cancelled) return;
          const data = res?.data ?? res ?? {};
          setCounts({
            followUpsOverdue: Number(data.followUpsOverdue) || 0,
            pendingResults: Number(data.pendingResults) || 0,
            homeCollectionsUnassigned: Number(data.homeCollectionsUnassigned) || 0,
          });
        })
        .catch(() => {
          // keep the previous counts
        });
    }

    load();
    const timer = setInterval(load, REFRESH_MS);
    window.addEventListener("focus", load);

    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [pathname, view]);

  return counts;
}