// src/components/Dashboard/useInsight.js
// Loads an insight from the AI service (via Laravel) and refreshes it.
// Keeps showing the last good data if a refresh fails.
// Refreshing pauses while the browser tab is hidden.
import { useEffect, useState } from "react";
import startPolling from "../../utils/startPolling";

export default function useInsight(fetcher, refreshMs = 120_000) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const res = await fetcher();
        if (!cancelled) {
          setData(res);
          setError("");
        }
      } catch (err) {
        if (!cancelled) setError(err.message || "Failed to load");
      }
    }

    load();
    const stopPolling = startPolling(load, refreshMs);
    return () => {
      cancelled = true;
      stopPolling();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { data, error, loading: !data && !error };
}