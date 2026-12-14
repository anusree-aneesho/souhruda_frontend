import { getSelectedBranch } from "../utils/selectedBranch";

export const API_BASE_URL  = "http://localhost:8000/api/v1";

// A super admin or admin works "inside" the branch picked in the top bar or Settings;
// tell the backend which one on every call. (The backend ignores this header for everyone else.)
export function activeBranchHeader() {
  try {
    const user = JSON.parse(localStorage.getItem("souhruda_auth_user") || "null");
    if (!["super_admin", "admin"].includes(user?.role)) return {};
  } catch {
    return {};
  }
  const id = getSelectedBranch()?.id;
  return id ? { "X-Branch-Id": String(id) } : {};
}

export async function request(endpoint, options = {}) {
  const wasLoggedIn = Boolean(localStorage.getItem("souhruda_auth_user"));
  const isFormData = options.body instanceof FormData;

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    // Sends the HttpOnly login cookie; scripts never see the token itself.
    credentials: "include",
    headers: {
      "X-Requested-With": "XMLHttpRequest",
      // Let the browser set "Content-Type: multipart/form-data; boundary=..."
      // itself when sending a file — setting it manually breaks the boundary.
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      Accept: "application/json",
      ...activeBranchHeader(),
      ...options.headers,
    },
  });

  const data = await response.json().catch(() => ({}));

  if (response.status === 401 && wasLoggedIn) {
    // Session expired (or token invalid) — clear it and redirect with a message
    localStorage.removeItem("souhruda_auth_user");
    sessionStorage.setItem(
      "souhruda_session_message",
      data.message || "Your session has expired. Please log in again."
    );
    window.location.href = "/login";
    return new Promise(() => {}); // halt further processing; we're navigating away
  }

  if (!response.ok) {
    const message =
      data.message ||
      Object.values(data.errors || {})[0]?.[0] ||
      "Something went wrong. Please try again.";
    const err = new Error(message);
    if (data.errors) err.errors = data.errors;
    err.data = data;
    throw err;
  }

  return data;
}

// ── Authentication ─────────────────────────────────────────

export async function loginApi(email, password) {
  return request("/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export async function getMeApi() {
  return request("/me");
}

export async function logoutApi() {
  return request("/logout", {
    method: "POST",
  });
}

// ── Technicians ──────────────────────────────

export async function getTechniciansApi() {
  return request("/technicians");
}

export async function createTechnicianApi(payload) {
  return request("/technicians", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateTechnicianApi(id, payload) {
  return request(`/technicians/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function deleteTechnicianApi(id) {
  return request(`/technicians/${id}`, {
    method: "DELETE",
  });
}

// ── Patients ───────────────────────────────────────────────

export async function getPatientsApi(query = "", page = 1, brief = "") {
  const params = new URLSearchParams();
  if (query) params.append("q", query);
  if (brief) params.append("brief", brief); // Daily Brief filter, e.g. "new_today"
  params.append("page", page);
  return request(`/patients?${params.toString()}`);
}

export async function getPatientApi(id) {
  return request(`/patients/${id}`);
}

export async function createPatientApi(data) {
  return request("/patients", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updatePatientApi(id, data) {
  return request(`/patients/${id}`, {
    method: "PUT",
    body: JSON.stringify(data),
  });
}

export async function deletePatientApi(id) {
  return request(`/patients/${id}`, {
    method: "DELETE",
  });
}

// ── Settings ───────────────────────────────────────────────

export async function getSettingsApi(branchId) {
  const qs = branchId ? `?branch_id=${branchId}` : "";
  return request(`/settings${qs}`);
}

export async function updateSettingsApi(settingsData, branchId) {
  const qs = branchId ? `?branch_id=${branchId}` : "";
  return request(`/settings${qs}`, {
    method: "PUT",
    body: JSON.stringify(settingsData),
  });
}

export async function getSignatoryOptionsApi(branchId) {
  const qs = branchId ? `?branch_id=${branchId}` : "";
  return request(`/settings/signatory-options${qs}`);
}

export const BRANCHES_CHANGED_EVENT = "souhruda:branches-changed";
function notifyBranchesChanged(result) {
  window.dispatchEvent(new Event(BRANCHES_CHANGED_EVENT));
  return result;
}

// ── Branch ─────────────────────────────────────────────────

export async function getBranchesApi() {
  return request("/branches");
}

export async function getBranchApi(id) {
  return request(`/branches/${id}`);
}

function toBranchFormData(branchData) {
  const formData = new FormData();
  Object.entries(branchData).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    if (key === "logo") {
      if (value instanceof File) formData.append("logo", value);
      return;
    }
    if (key === "is_active" || key === "remove_logo") {
      formData.append(key, value ? "1" : "0");
      return;
    }
    formData.append(key, value);
  });
  return formData;
}

export async function createBranchApi(branchData) {
  return request("/branches", {
    method: "POST",
    body: toBranchFormData(branchData),
  }).then(notifyBranchesChanged);
}

export async function updateBranchApi(id, branchData) {
  // Laravel can't parse multipart bodies on a real PUT request, so we POST
  // with a _method override, which Laravel treats as a PUT.
  const formData = toBranchFormData(branchData);
  formData.append("_method", "PUT");
  return request(`/branches/${id}`, {
    method: "POST",
    body: formData,
  }).then(notifyBranchesChanged);
}

export async function deleteBranchApi(id) {
  return request(`/branches/${id}`, {
    method: "DELETE",
  }).then(notifyBranchesChanged);
}

export async function getGstSettingsApi(branchId) {
  const qs = branchId ? `?branch_id=${branchId}` : "";
  return request(`/settings/gst${qs}`);
}

// Super admin only: GST details of every branch.
export async function getAllBranchesGstApi() {
  return request("/settings/gst/branches");
}

export async function updateGstSettingsApi(gstData, branchId) {
  const qs = branchId ? `?branch_id=${branchId}` : "";
  return request(`/settings/gst${qs}`, {
    method: "PUT",
    body: JSON.stringify(gstData),
  });
}

// ── Activity Log ───────────────────────────────────────────

export async function getActivityLogsApi(perPage = 5, page = 1, days = null) {
  const params = new URLSearchParams({ per_page: perPage, page });
  if (days) params.set("days", days);
  return request(`/activity-logs?${params.toString()}`);
}

// ── Test Category ──────────────────────────────────────────

export function getTestCategories() {
  return request("/test-categories", {
    method: "GET",
  });
}

export function createTestCategory(payload) {
  return request("/test-categories", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateTestCategory(id, payload) {
  return request(`/test-categories/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteTestCategory(id) {
  return request(`/test-categories/${id}`, {
    method: "DELETE",
  });
}

// ── Home Collection ──────────────────────────────

export async function getHomeCollectionRequestsApi({ q, status, slotDate, date_from, date_to, brief } = {}) {
  const params = new URLSearchParams();
  if (brief) params.append("brief", brief); // Daily Brief filter: in_progress | awaiting_assignment
  if (q) params.append("q", q);
  if (status) params.append("status", status);
  if (slotDate) params.append("slot_date", slotDate);
  if (date_from) params.append("date_from", date_from);
  if (date_to) params.append("date_to", date_to);
  const qs = params.toString();
  return request(`/home-collection-requests${qs ? `?${qs}` : ""}`);
}

export async function createHomeCollectionRequestApi(payload) {
  return request("/home-collection-requests", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// Fee preview for a pinned location — same distance/fee code the backend
// uses when booking, so the modal never shows a different price than the one stored.
export async function quoteHomeCollectionApi(latitude, longitude) {
  return request("/home-collection-requests/quote", {
    method: "POST",
    body: JSON.stringify({ latitude, longitude }),
  });
}

export async function getHomeCollectionRequestApi(hcCode) {
  return request(`/home-collection-requests/${hcCode}`);
}

export async function getSampleScanApi(code) {
  return request(`/sample-scan/${encodeURIComponent(code)}`);
}

export async function getNearbyTechniciansApi(hcCode) {
  return request(`/home-collection-requests/${hcCode}/nearby-technicians`);
}

export async function assignTechnicianApi(hcCode, technicianId) {
  return request(`/home-collection-requests/${hcCode}/assign-technician`, {
    method: "POST",
    body: JSON.stringify({ technician_id: technicianId }),
  });
}

export async function updateHomeCollectionStatusApi(hcCode, status, otp, paymentReceived = false) {
  return request(`/home-collection-requests/${hcCode}/status`, {
    method: "POST",
    body: JSON.stringify({
      status,
      otp,
      payment_received: paymentReceived,
    }),
  });
}

export async function resolveHomeCollectionOrderApi(hcCode) {
  return request(`/home-collection-requests/${hcCode}/order`, {
    method: "POST",
  });
}

// ── Lab Test ───────────────────────────────────────────────

export function getLabTests(categoryId = null) {
  const query = categoryId ? `?category_id=${categoryId}` : "";

  return request(`/lab-tests${query}`, {
    method: "GET",
  });
}

export function createLabTest(payload) {
  return request("/lab-tests", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateLabTest(id, payload) {
  return request(`/lab-tests/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteLabTest(id) {
  return request(`/lab-tests/${id}`, {
    method: "DELETE",
  });
}

// ── Test Package ───────────────────────────────────────────────

export function getTestPackages() {
  return request("/test-packages", {
    method: "GET",
  });
}

export function createTestPackage(payload) {
  return request("/test-packages", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateTestPackage(id, payload) {
  return request(`/test-packages/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteTestPackage(id) {
  return request(`/test-packages/${id}`, {
    method: "DELETE",
  });
}

// ── Front Officer ──────────────────────────────

export async function getFrontOfficersApi() {
  return request("/front-officers");
}

export async function createFrontOfficerApi(data) {
  return request("/front-officers", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updateFrontOfficerApi(id, data) {
  return request(`/front-officers/${id}`, {
    method: "PUT",
    body: JSON.stringify(data),
  });
}

export async function deleteFrontOfficerApi(id) {
  return request(`/front-officers/${id}`, {
    method: "DELETE",
  });
}

// ── Lab Assistants ─────────────────────────────

export async function getLabAssistantsApi() {
  return request("/lab-assistants");
}

export async function createLabAssistantApi(data) {
  return request("/lab-assistants", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updateLabAssistantApi(id, data) {
  return request(`/lab-assistants/${id}`, {
    method: "PUT",
    body: JSON.stringify(data),
  });
}

export async function deleteLabAssistantApi(id) {
  return request(`/lab-assistants/${id}`, {
    method: "DELETE",
  });
}

// ── Reset Password ─────────────────────────────

export async function requestProfilePasswordResetApi() {
  return request("/profile/reset-password", {
    method: "POST",
  });
}

export async function resetPasswordApi({
  token,
  email,
  password,
  password_confirmation,
}) {
  return request("/reset-password", {
    method: "POST",
    body: JSON.stringify({
      token,
      email,
      password,
      password_confirmation,
    }),
  });
}

export async function forgotPasswordApi(email) {
  return request("/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

// ── Orders ──────────────────────────────────────

export async function createOrderApi(payload) {
  return request("/orders", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getOrdersApi(params = {}) {
  const query = new URLSearchParams();
  if (params.today) query.set("today", "1");
  if (!params.brief && params.status && params.status !== "All") query.set("status", params.status);
  if (params.brief) query.set("brief", params.brief); // Daily Brief filter (see OrderController)
  if (params.q) query.set("q", params.q);
  if (params.flag) query.set("flag", params.flag);
  if (params.entered) query.set("entered", params.entered);
  if (params.date_from) query.set("date_from", params.date_from);
  if (params.date_to) query.set("date_to", params.date_to);
  if (params.page) query.set("page", params.page);
  if (params.per_page) query.set("per_page", params.per_page);
  if (params.paid_today) query.set("paid_today", "1");
  if (params.include_home) query.set("include_home", "1");

  const qs = query.toString();
  return request(`/orders${qs ? `?${qs}` : ""}`);
}

export async function getTodaysOrdersApi() {
  return request("/orders?today=1");
}

export async function getOrderApi(id) {
  return request(`/orders/${id}`);
}

export async function saveOrderResultsApi(orderId, results) {
  return request(`/orders/${orderId}/results`, {
    method: "PATCH",
    body: JSON.stringify({ results }),
  });
}

export async function completeOrderApi(orderId, results) {
  return request(`/orders/${orderId}/complete`, {
    method: "PATCH",
    body: JSON.stringify({ results }),
  });
}

export async function deleteOrderApi(orderId) {
  return request(`/orders/${orderId}`, {
    method: "DELETE",
  });
}

export async function markOrderPaidApi(orderId, paymentMode = "cash") {
  return request(`/orders/${orderId}/mark-paid`, {
    method: "PATCH",
    body: JSON.stringify({ payment_mode: paymentMode }),
  });
}

export async function markOrderReportSentApi(orderId, resend = false) {
  return request(`/orders/${orderId}/mark-report-sent`, {
    method: "PATCH",
    body: JSON.stringify({ resend }),
  });
}

export async function updateOrderDiscountApi(orderId, payload) {
  return request(`/orders/${orderId}/discount`, {
    method: "PATCH", // was "PUT"
    body: JSON.stringify(payload),
  });
}

// ── Order Reports ──────────────────────────────────────

export async function getOrderReportUrlApi(orderId, letterhead = true, qrImage = null) {
  return request(`/orders/${orderId}/report.pdf`, {
    method: "POST",
    body: JSON.stringify({ letterhead: letterhead ? 1 : 0, qr_image: qrImage }),
  });
}

export async function getOrderBillUrlApi(orderId) {
  return request(`/orders/${orderId}/bill.pdf`);
}

// ── FollowUp ──────────────────────────────────────

// Accepts either a page number (old usage) or { page, status, q, per_page }.
export async function getFollowUpRemindersApi(params = 1) {
  const opts = typeof params === "number" ? { page: params } : params;
  const query = new URLSearchParams();
  if (opts.page) query.set("page", opts.page);
  if (opts.status && opts.status !== "All") query.set("status", opts.status);
  if (opts.q) query.set("q", opts.q);
  if (opts.brief) query.set("brief", opts.brief); // Daily Brief filter: "due"
  if (opts.date_from) query.set("date_from", opts.date_from); // calendar range (YYYY-MM-DD)
  if (opts.date_to) query.set("date_to", opts.date_to);
  if (opts.per_page) query.set("per_page", opts.per_page);

  const qs = query.toString();
  return request(`/follow-up-reminders${qs ? `?${qs}` : ""}`);
}

export async function markFollowUpReminderDoneApi(id) {
  return request(`/follow-up-reminders/${id}/done`, {
    method: "PATCH",
  });
}

export async function getFollowUpReminderApi(id) {
  return request(`/follow-up-reminders/${id}`);
}

export async function rescheduleFollowUpReminderApi(id, dueDate) {
  return request(`/follow-up-reminders/${id}/reschedule`, {
    method: "PATCH",
    body: JSON.stringify({ due_date: dueDate }),
  });
}

export async function getPatientFollowUpRemindersApi(patientId) {
  return request(`/follow-up-reminders?patient_id=${patientId}&per_page=50`);
}

// ── Staff Management ──────────────────────────────────────
function toStaffFormData(payload) {
  const formData = new FormData();
  Object.entries(payload).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "") return;
    if (key === "signature") {
      if (value instanceof File) formData.append("signature", value);
      return;
    }
    if (key === "remove_signature") {
      if (value) formData.append("remove_signature", "1");
      return;
    }
    formData.append(key, value);
  });
  return formData;
}

const hasSignatureChange = (p) => p.signature instanceof File || p.remove_signature;

export async function addStaffApi(payload) {
  return request("/staff-members", {
    method: "POST",
    body: hasSignatureChange(payload) ? toStaffFormData(payload) : JSON.stringify(payload),
  });
}

export async function updateStaffMemberApi(id, payload) {
  if (hasSignatureChange(payload)) {
    // Laravel can't read multipart on a real PUT, so POST with a _method override.
    const formData = toStaffFormData(payload);
    formData.append("_method", "PUT");
    return request(`/staff-members/${id}`, { method: "POST", body: formData });
  }
  return request(`/staff-members/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function getStaffMembersApi({ q, role, branchId } = {}) {
  const params = new URLSearchParams();
  if (q) params.append("q", q);
  if (role) params.append("role", role);
  if (branchId) params.append("branch_id", branchId);
  const qs = params.toString();
  return request(`/staff-members${qs ? `?${qs}` : ""}`);
}

export async function getStaffRolesApi() {
  return request("/staff-roles");
}

export async function updateTechnicianRatingApi(id, rating) {
  return request(`/staff-members/${id}/rating`, {
    method: "PATCH",
    body: JSON.stringify({ rating }),
  });
}

export async function deleteStaffMemberApi(id) {
  return request(`/staff-members/${id}`, {
    method: "DELETE",
  });
}

// ── Test Configuration ──────────────────────────────────────

export async function updateTestPriceApi(testId, price) {
  return request(`/lab-tests/${testId}/price`, {
    method: "PATCH",
    body: JSON.stringify({ price }),
  });
}

export async function updateTestRangeApi(testId, payload) {
  return request(`/lab-tests/${testId}/ranges`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

// ── Doctors ──────────────────────────────────────────────

export async function getDoctorsApi(page = 1, q = "") {
  const params = new URLSearchParams();
  params.append("page", page);
  if (q) params.append("q", q);
  return request(`/doctors?${params.toString()}`);
}

// Existing hospital / clinic names (for autocomplete). Returns { data: ["City Hospital", ...] }
export async function getDoctorHospitalsApi(q = "") {
  const params = new URLSearchParams();
  if (q) params.append("q", q);
  return request(`/doctors/hospitals?${params.toString()}`);
}

export async function createDoctorApi(payload) {
  return request("/doctors", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateDoctorApi(id, payload) {
  return request(`/doctors/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function deleteDoctorApi(id) {
  return request(`/doctors/${id}`, {
    method: "DELETE",
  });
}

// ── Reports ──────────────────────────────────────────────

export async function getPatientsReportApi({
  dateFrom,
  dateTo,
  q,
  page = 1,
} = {}) {
  const params = new URLSearchParams();

  if (dateFrom) {
    params.append("date_from", dateFrom);
  }

  if (dateTo) {
    params.append("date_to", dateTo);
  }

  if (q) {
    params.append("q", q);
  }

  params.append("page", page);

  const qs = params.toString();

  return request(
    `/reports/patients${qs ? `?${qs}` : ""}`
  );
}

export async function getNewReturningPatientsReportApi({
  dateFrom,
  dateTo,
} = {}) {
  const params = new URLSearchParams();

  if (dateFrom) {
    params.append("date_from", dateFrom);
  }

  if (dateTo) {
    params.append("date_to", dateTo);
  }

  const qs = params.toString();

  return request(
    `/reports/patients/new-returning${qs ? `?${qs}` : ""}`
  );
}

export async function getPatientTestHistorySearchApi(q) {
  const params = new URLSearchParams();

  if (q) {
    params.append("q", q);
  }

  return request(
    `/reports/patients/test-history/search?${params.toString()}`
  );
}

export async function getPatientTestHistoryApi({
  patientNumber,
  dateFrom,
  dateTo,
} = {}) {
  const params = new URLSearchParams();

  if (patientNumber) {
    params.append("patient_number", patientNumber);
  }

  if (dateFrom) {
    params.append("date_from", dateFrom);
  }

  if (dateTo) {
    params.append("date_to", dateTo);
  }

  return request(
    `/reports/patients/test-history?${params.toString()}`
  );
}

export async function getFinanceReportApi({ dateFrom, dateTo, type } = {}) {
  const params = new URLSearchParams();
  if (dateFrom) params.append("date_from", dateFrom);
  if (dateTo) params.append("date_to", dateTo);
  if (type) params.append("type", type);
  const qs = params.toString();
  return request(`/reports/finance${qs ? `?${qs}` : ""}`);
}

export async function getGstReportApi({ dateFrom, dateTo, type, branchId } = {}) {
  const params = new URLSearchParams();
  if (dateFrom) params.append("date_from", dateFrom);
  if (dateTo) params.append("date_to", dateTo);
  if (type) params.append("type", type);
  if (branchId) params.append("branch_id", branchId);
  const qs = params.toString();
  return request(`/reports/finance/gst${qs ? `?${qs}` : ""}`);
}

export async function getDailyRevenueReportApi({ date, type } = {}) {
  const params = new URLSearchParams();
  if (date) params.append("date", date);
  if (type) params.append("type", type);
  const qs = params.toString();
  return request(`/reports/finance/daily-revenue${qs ? `?${qs}` : ""}`);
}

export async function getDiscountsReportApi({ dateFrom, dateTo, type } = {}) {
  const params = new URLSearchParams();
  if (dateFrom) params.append("date_from", dateFrom);
  if (dateTo) params.append("date_to", dateTo);
  if (type) params.append("type", type);
  const qs = params.toString();
  return request(`/reports/finance/discounts${qs ? `?${qs}` : ""}`);
}

export async function getPaymentCollectionReportApi({ dateFrom, dateTo, type } = {}) {
  const params = new URLSearchParams();
  if (dateFrom) params.append("date_from", dateFrom);
  if (dateTo) params.append("date_to", dateTo);
  if (type) params.append("type", type);
  const qs = params.toString();
  return request(`/reports/finance/payment-collection${qs ? `?${qs}` : ""}`);
}

export async function getDayReportApi(date) {
  const params = new URLSearchParams();
  if (date) params.append("date", date);
  const qs = params.toString();
  return request(`/reports/daily${qs ? `?${qs}` : ""}`);
}

export async function getWeeklyReportApi(weekStart) {
  const params = new URLSearchParams();
  if (weekStart) params.append("week_start", weekStart);
  const qs = params.toString();
  return request(`/reports/weekly${qs ? `?${qs}` : ""}`);
}

export async function getMonthlyReportApi(month, year) {
  const params = new URLSearchParams();
  if (month) params.append("month", month);
  if (year) params.append("year", year);
  const qs = params.toString();
  return request(`/reports/monthly${qs ? `?${qs}` : ""}`);
}

export async function getYearlyReportApi(year) {
  const params = new URLSearchParams();
  if (year) params.append("year", year);
  const qs = params.toString();
  return request(`/reports/yearly${qs ? `?${qs}` : ""}`);
}

export async function getTatReportApi({ dateFrom, dateTo } = {}) {
  const params = new URLSearchParams();
  if (dateFrom) params.set("date_from", dateFrom);
  if (dateTo) params.set("date_to", dateTo);
  return request(`/reports/tat?${params.toString()}`);
}

export async function getBranchSummaryReportApi({ dateFrom, dateTo } = {}) {
  const params = new URLSearchParams();
  if (dateFrom) params.append("date_from", dateFrom);
  if (dateTo) params.append("date_to", dateTo);
  const qs = params.toString();
  return request(`/reports/branch-summary${qs ? `?${qs}` : ""}`);
}

export async function getBranchPatientsReportApi({ dateFrom, dateTo } = {}) {
  const params = new URLSearchParams();
  if (dateFrom) params.append("date_from", dateFrom);
  if (dateTo) params.append("date_to", dateTo);
  const qs = params.toString();
  return request(`/reports/branch-patients${qs ? `?${qs}` : ""}`);
}

export async function getBranchTestsReportApi({ dateFrom, dateTo } = {}) {
  const params = new URLSearchParams();
  if (dateFrom) params.append("date_from", dateFrom);
  if (dateTo) params.append("date_to", dateTo);
  const qs = params.toString();
  return request(`/reports/branch-tests${qs ? `?${qs}` : ""}`);
}

export async function getBranchRevenueReportApi({ dateFrom, dateTo } = {}) {
  const params = new URLSearchParams();
  if (dateFrom) params.append("date_from", dateFrom);
  if (dateTo) params.append("date_to", dateTo);
  const qs = params.toString();
  return request(`/reports/branch-revenue${qs ? `?${qs}` : ""}`);
}

export async function getHomeCollectionSummaryReportApi({ dateFrom, dateTo, q } = {}) {
  const params = new URLSearchParams();
  if (dateFrom) params.append("date_from", dateFrom);
  if (dateTo) params.append("date_to", dateTo);
  if (q) params.append("q", q);
  const qs = params.toString();
  return request(`/reports/home-collection/summary${qs ? `?${qs}` : ""}`);
}

export async function getHomeCollectionTechniciansReportApi({ dateFrom, dateTo } = {}) {
  const params = new URLSearchParams();
  if (dateFrom) params.append("date_from", dateFrom);
  if (dateTo) params.append("date_to", dateTo);
  const qs = params.toString();
  return request(`/reports/home-collection/technicians${qs ? `?${qs}` : ""}`);
}

export async function getHomeCollectionPendingReportApi({ q } = {}) {
  const params = new URLSearchParams();
  if (q) params.append("q", q);
  const qs = params.toString();
  return request(`/reports/home-collection/pending${qs ? `?${qs}` : ""}`);
}

export async function getHomeCollectionCancelledReportApi({ dateFrom, dateTo, q } = {}) {
  const params = new URLSearchParams();
  if (dateFrom) params.append("date_from", dateFrom);
  if (dateTo) params.append("date_to", dateTo);
  if (q) params.append("q", q);
  const qs = params.toString();
  return request(`/reports/home-collection/cancelled${qs ? `?${qs}` : ""}`);
}

export async function getPendingTestsReportApi({ q } = {}) {
  const params = new URLSearchParams();
  if (q) params.append("q", q);
  const qs = params.toString();
  return request(`/reports/tests/pending${qs ? `?${qs}` : ""}`);
}

// ── Statistics ──────────────────────────────────────

export async function getStatisticsSummaryApi() {
  return request("/statistics/summary");
}

export async function getOrdersForRangeApi(range = "today") {
  return request(`/statistics/orders-for-range?range=${range}`);
}

export async function getRevenueForRangeApi(range = "today") {
  return request(`/statistics/revenue-for-range?range=${range}`);
}

export async function getNewPatientsForRangeApi(range = "today") {
  return request(`/statistics/new-patients-for-range?range=${range}`);
}

export async function getStatisticsRankingsApi(limit = 5) {
  return request(`/statistics/rankings?limit=${limit}`);
}

export async function getStatisticsCollectionTypesApi(range = "1 Year") {
  return request(`/statistics/collection-types?range=${encodeURIComponent(range)}`);
}

export async function getStatisticsAttentionAlertsApi() {
  return request("/statistics/attention-alerts");
}

export async function getStatisticsCollectionReportApi(range = "1 Year") {
  return request(`/statistics/collection-report?range=${encodeURIComponent(range)}`);
}

export async function getStatisticsPatientsApi(range = "Today") {
  return request(`/statistics/patients?range=${encodeURIComponent(range)}`);
}

export async function getStatisticsSampleProcessingApi(range = "Today") {
  return request(`/statistics/sample-processing?range=${encodeURIComponent(range)}`);
}

export async function getStatisticsReportStatusApi(range = "Today") {
  return request(`/statistics/report-status?range=${encodeURIComponent(range)}`);
}

export async function getOrderStatusDistributionApi(range = "1 Year") {
  const params = new URLSearchParams({ range });

  return request(
    `/statistics/order-status-distribution?${params.toString()}`
  );
}

export async function getOrdersOverTimeApi(range = "1 Year") {
  const params = new URLSearchParams({ range });

  return request(
    `/statistics/orders-over-time?${params.toString()}`
  );
}

export async function getRevenueOverTimeApi(range = "1 Year") {
  const params = new URLSearchParams({ range });

  return request(
    `/statistics/revenue-over-time?${params.toString()}`
  );
}

export async function getSampleCollectorsApi() {
  return request("/orders/sample-collectors");
}

export async function markSampleCollectedApi(orderId, collectorId) {
  return request(`/orders/${orderId}/mark-sample-collected`, {
    method: "PATCH",
    body: JSON.stringify({ collector_id: collectorId }),
  });
}

export async function getTestPerformanceReportApi({ dateFrom, dateTo, q } = {}) {
  const params = new URLSearchParams();
  if (dateFrom) params.append("date_from", dateFrom);
  if (dateTo) params.append("date_to", dateTo);
  if (q) params.append("q", q);
  const qs = params.toString();
  return request(`/reports/tests/performance${qs ? `?${qs}` : ""}`);
}

export async function getTestVolumeReportApi({ dateFrom, dateTo, q } = {}) {
  const params = new URLSearchParams();
  if (dateFrom) params.append("date_from", dateFrom);
  if (dateTo) params.append("date_to", dateTo);
  if (q) params.append("q", q);
  const qs = params.toString();
  return request(`/reports/tests/volume${qs ? `?${qs}` : ""}`);
}

export async function getOrdersListForRangeApi(range = "Today") {
  return request(`/statistics/orders-list?range=${encodeURIComponent(range)}`);
}

export async function getPendingOutstandingReportApi({ type, q, dateFrom, dateTo } = {}) {
  const params = new URLSearchParams();
  if (type) params.append("type", type);
  if (q) params.append("q", q);
  if (dateFrom) params.append("date_from", dateFrom);
  if (dateTo) params.append("date_to", dateTo);
  const qs = params.toString();
  return request(`/reports/finance/pending-outstanding${qs ? `?${qs}` : ""}`);
}

export async function getTestWiseRevenueReportApi({ dateFrom, dateTo, q } = {}) {
  const params = new URLSearchParams();
  if (dateFrom) params.append("date_from", dateFrom);
  if (dateTo) params.append("date_to", dateTo);
  if (q) params.append("q", q);
  const qs = params.toString();
  return request(`/reports/tests/revenue${qs ? `?${qs}` : ""}`);
}
// ── AI Lab Assistant ───────────────────────────
export async function askAssistantApi({ message, conversationId = null }) {
  return request("/assistant/ask", {
    method: "POST",
    body: JSON.stringify({ message, conversation_id: conversationId }),
  });
}

export async function getFollowUpsForOrderApi(orderNo) {
  return request(`/follow-up-reminders/by-order/${encodeURIComponent(orderNo)}`);
}

export async function createFollowUpApi(payload) {
  return request("/follow-up-reminders", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ── Sidebar ──────────────────────────────────────
export async function getSidebarCountsApi() {
  return request("/sidebar-counts");
}


// change login password

export async function changePasswordApi(payload) {
  return request("/change-password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}