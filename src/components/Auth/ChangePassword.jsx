import { useState } from "react";
import AuthLayout from "./AuthLayout";
import { changePasswordApi } from "../../api/api";
import { useAuth } from "../../Context/AuthContext";

const FIELDS = [
  ["current_password", "Temporary Password"],
  ["password", "New Password"],
  ["password_confirmation", "Confirm New Password"],
];

export default function ChangePassword() {
  const { logout } = useAuth();
  const [form, setForm] = useState({ current_password: "", password: "", password_confirmation: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      const data = await changePasswordApi(form);
      // NEW: save the email before the user is removed
      const user = JSON.parse(localStorage.getItem("souhruda_auth_user") || "null");
      if (user?.email) {
        sessionStorage.setItem("souhruda_login_email", user.email);
      }
      // The server has already signed us out, so just clear the browser session.
      localStorage.removeItem("souhruda_auth_token");
      localStorage.removeItem("souhruda_auth_user");
      sessionStorage.setItem("souhruda_session_message", data.message);
      window.location.href = "/login";
    } catch (err) {
      const list = Object.values(err.errors || {}).flat();
      setError(list.length ? list.join("\n") : err.message);
      setSaving(false);
    }
  }

  return (
    <AuthLayout>
      <h1 className="text-xl font-bold text-gray-900 mb-1">Change Your Password</h1>
      <p className="text-sm text-gray-500 mb-6">Set your own password to continue.</p>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <p className="text-sm text-red-600 whitespace-pre-line">{error}</p>}

        {FIELDS.map(([name, label]) => (
          <label key={name} className="block text-sm font-semibold text-gray-900">
            {label}
            <input
              type="password"
              required
              minLength={name === "current_password" ? undefined : 8}
              value={form[name]}
              onChange={(e) => setForm({ ...form, [name]: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-gray-200 px-3.5 py-2.5 text-sm font-normal outline-none focus:border-teal-500"
            />
          </label>
        ))}

        <button type="submit" disabled={saving} className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60">
          {saving ? "Saving..." : "Change Password"}
        </button>
        <button type="button" onClick={logout} className="w-full text-xs text-gray-500 underline">
          Sign out
        </button>
      </form>
    </AuthLayout>
  );
}