import { useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import AuthLayout from "./AuthLayout";
import { resetPasswordApi, changePasswordApi } from "../../api/api";
import { useAuth } from "../../Context/AuthContext";

const FIELDS = [
  ["password", "New Password"],
  ["password_confirmation", "Confirm New Password"],
];

// firstLogin = true  -> logged-in staff replacing the temporary password
// firstLogin = false -> opened from the reset link in an email
export default function ResetPassword({ firstLogin = false }) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const token = searchParams.get("token") || "";
  const email = firstLogin ? user?.email : searchParams.get("email") || "";

  const [form, setForm] = useState({ password: "", password_confirmation: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [show, setShow] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSaving(true);

    try {
      if (firstLogin) {
        const data = await changePasswordApi(form);
        sessionStorage.setItem("souhruda_login_email", email);
        sessionStorage.setItem("souhruda_session_message", data.message);
        localStorage.removeItem("souhruda_auth_user");
        window.location.href = "/login";
        return;
      }

      await resetPasswordApi({ token, email, ...form });
      setSuccess(true);
      setTimeout(() => navigate("/login", { replace: true }), 2000);
    } catch (err) {
      const list = Object.values(err.errors || {}).flat();
      setError(list.length ? list.join("\n") : err.message);
      setSaving(false);
    }
  }

  if (!firstLogin && (!token || !email)) {
    return (
      <AuthLayout>
        <p className="text-sm text-red-600 text-center">
          This reset link is invalid or incomplete.
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <h1 className="text-xl font-bold text-gray-900 mb-1">
        {firstLogin ? "Change Your Password" : "Reset Your Password"}
      </h1>
      <p className="text-sm text-gray-500 mb-2">Enter a new password for {email}</p>
      <p className="text-xs text-gray-400 mb-6">
        At least 8 characters, with upper and lower case letters, a number and a symbol.
      </p>

      {success ? (
        <p className="text-sm text-green-700">Password reset successfully. Redirecting to login...</p>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <p className="text-sm text-red-600 whitespace-pre-line">{error}</p>}

          {FIELDS.map(([name, label]) => (
            <div key={name}>
              <label htmlFor={name} className="block text-sm font-semibold text-gray-900 mb-1.5">
                {label}
              </label>
              <div className="relative">
                <input
                  id={name}
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={form[name]}
                  onChange={(e) => setForm({ ...form, [name]: e.target.value })}
                  className="w-full rounded-lg border border-gray-200 pl-3.5 pr-10 py-2.5 text-sm outline-none focus:border-teal-500 [&::-ms-reveal]:hidden"
                />
                <button
                  type="button"
                  onClick={() => setShow(!show)}
                  aria-label={show ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 cursor-pointer"
                >
                  {show ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
          ))}

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60 cursor-pointer"
          >
            {saving ? "Saving..." : firstLogin ? "Change Password" : "Reset Password"}
          </button>

          {firstLogin && (
            <button type="button" onClick={logout} className="w-full text-xs text-gray-500 underline cursor-pointer">
              Sign out
            </button>
          )}
        </form>
      )}
    </AuthLayout>
  );
}