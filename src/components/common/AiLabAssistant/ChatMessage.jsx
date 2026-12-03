// src/components/common/AiLabAssistant/ChatMessage.jsx
import { Link, useNavigate } from "react-router-dom";
import { cleanBotText, renderBold, renderDataTables } from "./assistantUtils";
import Attachments from "./Attachments";
import MessageFeedback from "./MessageFeedback";
import { formatMessageStamp } from "./time";

function resolveNavigationUrl(rawUrl) {
  if (!rawUrl) return { isInternal: true, path: "/" };
  const trimmed = rawUrl.trim();

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return { isInternal: true, path: trimmed };
  }

  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    try {
      const parsed = new URL(trimmed);
      const pathname = parsed.pathname;

      const appRoutePrefixes = [
        "/lab-orders",
        "/home-collection",
        "/test-master",
        "/patients",
        "/follow-ups",
        "/reports",
        "/staff",
        "/technicians",
        "/lab-assistants",
        "/statistics",
        "/activity-logs",
        "/settings",
      ];

      const isAppRoute =
        pathname === "/" ||
        appRoutePrefixes.some((prefix) => pathname === prefix || pathname.startsWith(prefix + "/"));

      if (isAppRoute) {
        return { isInternal: true, path: pathname + parsed.search + parsed.hash };
      }
    } catch {
      // Fall through if URL constructor fails
    }
    return { isInternal: false, path: trimmed };
  }

  return { isInternal: true, path: "/" + trimmed };
}

// Fix links the assistant sends to the wrong page:
// - Doctor links go to /settings/test-configuration, which opens the Test Package tab,
//   so open the Doctors tab instead.
// - Package links go to /test-master (the test catalog), but packages are managed in
//   Settings > Test Configuration > Test Package.
function fixNavUrl(label, url) {
  if (!url) return url;
  const text = label || "";
  if (
    /doctor/i.test(text) &&
    url.startsWith("/settings/test-configuration") &&
    !url.includes("tab=")
  ) {
    return "/settings/test-configuration?tab=doctors";
  }
  if (/package/i.test(text) && url.startsWith("/test-master")) {
    return "/settings/test-configuration?tab=test-package";
  }
  return url;
}

// Quick Action button chosen from what the user ASKED (first matching rule wins).
// More specific topics come first. No match -> fall back to the link in the reply.
const QUICK_ACTION_RULES = [
  { test: /unpaid|outstanding|due amount|pending (bill|payment)/i, label: "Unpaid Bills", url: "/reports/finance/pending-outstanding" },
  { test: /package/i, label: "Test Packages", url: "/settings/test-configuration?tab=test-package" },
  { test: /test price|pricing|price list/i, label: "Test Price", url: "/settings/test-configuration?tab=test-price" },
  { test: /doctor|referr/i, label: "Doctor Directory", url: "/settings/test-configuration?tab=doctors" },
  { test: /follow[- ]?up|re-?test/i, label: "Follow-ups", url: "/follow-ups" },
  { test: /revenue|income|sales|finance|earning/i, label: "Financial Revenue", url: "/reports/finance" },
  { test: /home collection|collection|technician|phlebotom/i, label: "Home Collections", url: "/home-collection" },
  { test: /patient|paitent|pateint|patent/i, label: "Patient Records", url: "/patients" },
  { test: /order|bill|invoice/i, label: "Lab Orders", url: "/lab-orders" },
  { test: /report/i, label: "Diagnostic Reports", url: "/reports" },
  { test: /\btests?\b|categor|catalog|reference range|unit/i, label: "Test Catalog", url: "/test-master" },
  { test: /staff|employee|lab assistant/i, label: "Staff", url: "/staff" },
  { test: /activity|audit|log\b/i, label: "Activity Logs", url: "/activity-logs" },
  { test: /gst|tax/i, label: "GST Settings", url: "/settings/gst" },
  { test: /lab settings|branch/i, label: "Lab Settings", url: "/settings/lab-settings" },
  { test: /forecast|demand/i, label: "Demand Forecast", url: "/demand-forecast" },
  { test: /statistic|stats|analytics/i, label: "Statistics", url: "/statistics" },
];

function quickActionsForQuestion(question) {
  const q = (question || "").trim();
  if (!q) return null;
  const rule = QUICK_ACTION_RULES.find((r) => r.test.test(q));
  return rule ? [{ label: rule.label, url: rule.url }] : null;
}

export default function ChatMessage({
  role,
  text,
  question,
  response,
  createdAt,
  attachments,
  feedback,
  canRate,
  onFeedback,
}) {
  const isBot = role === "bot";
  const navigate = useNavigate();

  const handleLinkClick = (e, rawUrl) => {
    const target = resolveNavigationUrl(rawUrl);
    if (target.isInternal) {
      e.preventDefault();
      e.stopPropagation();
      try {
        navigate(target.path);
      } catch {
        window.location.href = target.path;
      }
    }
  };

  const navMatches = [];
  const contentLines = [];
  const linkRegex = /\[(.*?)\]\((.*?)\)/g;

  const lines = (role === "bot" ? cleanBotText(text, response?.data) : text || "").split("\n");
  let quickActionFound = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("Nav:") || trimmed.includes("Quick Action") || trimmed.startsWith("⚡")) {
      quickActionFound = true;
      let match;
      while ((match = linkRegex.exec(line)) !== null) {
        navMatches.push({ label: match[1], url: fixNavUrl(match[1], match[2]) });
      }
    } else if (quickActionFound && trimmed.startsWith("[")) {
      let match;
      while ((match = linkRegex.exec(line)) !== null) {
        navMatches.push({ label: match[1], url: fixNavUrl(match[1], match[2]) });
      }
    } else {
      contentLines.push(line);
    }
  }

  // Buttons follow the user's question; the reply's own link is only a fallback.
  const quickActions = (isBot && quickActionsForQuestion(question)) || navMatches;

  const contentRegex = /\[([^\]]*)\]\(([^)]*)\)|(https?:\/\/[^\s<>()]+)/g;

  const textElements = contentLines.map((part, pIdx) => {
    const elements = [];
    let lastIndex = 0;
    let match;

    while ((match = contentRegex.exec(part)) !== null) {
      if (match.index > lastIndex) {
        elements.push(...renderBold(part.substring(lastIndex, match.index), `${pIdx}-${match.index}`));
      }
      if (match[1] !== undefined) {
        const rawUrl = fixNavUrl(match[1], match[2]);
        const target = resolveNavigationUrl(rawUrl);
        if (target.isInternal) {
          elements.push(
            <Link
              key={`${pIdx}-${match.index}`}
              to={target.path}
              onClick={(e) => handleLinkClick(e, rawUrl)}
              className="font-semibold text-teal-600 hover:underline cursor-pointer"
            >
              {match[1]}
            </Link>
          );
        } else {
          elements.push(
            <a
              key={`${pIdx}-${match.index}`}
              href={target.path}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-teal-600 hover:underline"
            >
              {match[1]}
            </a>
          );
        }
      } else {
        let href = match[3];
        let trailing = "";
        while (href.length && ".,;:!?".includes(href[href.length - 1])) {
          trailing = href.slice(-1) + trailing;
          href = href.slice(0, -1);
        }
        elements.push(
          <a
            key={`${pIdx}-${match.index}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-teal-600 hover:underline"
          >
            {href}
          </a>
        );
        if (trailing) elements.push(trailing);
      }
      lastIndex = contentRegex.lastIndex;
    }
    if (lastIndex < part.length) {
      elements.push(...renderBold(part.substring(lastIndex), `tail-${pIdx}`));
    }

    return (
      <span key={pIdx}>
        {elements}
        {pIdx < contentLines.length - 1 && <br />}
      </span>
    );
  });

  const stamp = formatMessageStamp(createdAt);

  return (
    <div className={`flex w-full ${isBot ? "justify-start" : "justify-end"}`}>
      <div className={`flex max-w-[85%] min-w-0 flex-col ${isBot ? "items-start" : "items-end"}`}>
        <div
          className={`rounded-2xl px-3.5 py-2.5 text-sm ${
            isBot
              ? "border border-gray-200 bg-white text-gray-800 shadow-sm"
              : "bg-teal-600 text-white"
          }`}
        >
          {textElements}

          {response?.data && renderDataTables(response.data)}

          <Attachments items={attachments} />

          {quickActions.length > 0 && (
            <div className="mt-2.5 rounded-lg border border-teal-100 bg-teal-50 px-3 py-2.5">
              <p className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-teal-700">
                ⚡ Quick Action
              </p>
              <div className="flex flex-wrap gap-1.5">
                {quickActions.map((m, idx) => {
                  const target = resolveNavigationUrl(m.url);
                  if (target.isInternal) {
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={(e) => handleLinkClick(e, m.url)}
                        className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-teal-700 transition-colors cursor-pointer"
                      >
                        <span>{m.label}</span>
                        <span>→</span>
                      </button>
                    );
                  }
                  return (
                    <a
                      key={idx}
                      href={target.path}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-teal-700 transition-colors"
                    >
                      <span>{m.label}</span>
                      <span>→</span>
                    </a>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {(stamp || (isBot && canRate)) && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            {stamp && <span className="text-[10px] text-gray-400">{stamp}</span>}
            {isBot && canRate && (
              <MessageFeedback rating={feedback} onRate={onFeedback} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}