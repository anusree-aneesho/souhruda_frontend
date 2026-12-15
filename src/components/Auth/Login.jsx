// src/components/Auth/Login.jsx
import { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { LogIn, CircleAlert, TriangleAlert, MailCheck, Eye, EyeOff } from "lucide-react";
import AuthLayout from "./AuthLayout";
import ForgotPasswordModal from "./ForgotPasswordModal";
import { forgotPasswordApi } from "../../api/api";
import { useAuth } from "../../Context/AuthContext";

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = location.state?.from?.pathname || "/";

  // Email saved after a password change
  const [savedEmail] = useState(
    () => sessionStorage.getItem("souhruda_login_email") || ""
  );
  const [identifier, setIdentifier] = useState(savedEmail);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isForgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  const [sessionMessage, setSessionMessage] = useState("");
  const [attempts, setAttempts] = useState(null); // { email, remaining, limit }
  const [lock, setLock] = useState(null); // { email, until }
  const [now, setNow] = useState(() => Date.now());

  const [resetLink, setResetLink] = useState(null); // { email, status }
  const [isResending, setIsResending] = useState(false);
  const passwordRef = useRef(null);

  // The lock and the count belong to one email, so hide them for any other.
  const email = identifier.trim().toLowerCase();
  const secondsLeft =
    lock?.email === email ? Math.max(0, Math.ceil((lock.until - now) / 1000)) : 0;
  const isLocked = secondsLeft > 0;
  const timeLeft = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`;

  const wrongPassword = attempts?.email === email;
  // Warn only when two or fewer tries remain (after the 3rd wrong password).
  const showWarning = wrongPassword && attempts.remaining <= 2;
  const linkStatus = resetLink?.email === email ? resetLink.status : null;

  useEffect(() => {
    if (!lock) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= lock.until) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [lock]);

  useEffect(() => {
    sessionStorage.removeItem("souhruda_login_email"); // use it only once

    const msg = sessionStorage.getItem("souhruda_session_message");
    if (msg) {
      setSessionMessage(msg);
      sessionStorage.removeItem("souhruda_session_message");
    }
  }, []);

  async function handleResend() {
    setIsResending(true);
    setError("");
    try {
      await forgotPasswordApi(identifier.trim());
      setResetLink({ email, status: "resent" });
    } catch {
      setError("Could not resend the email. Please try again.");
    } finally {
      setIsResending(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (isLocked) return;
    setError("");
    setAttempts(null);
    setResetLink(null);

    if (!identifier.trim() || !password.trim()) {
      setError("Enter your Front Officer ID or email, and your password.");
      return;
    }

    setIsSubmitting(true);
    const result = await login(identifier, password);
    setIsSubmitting(false);

    if (!result.success) {
      // Like the reference design: empty the field and put the cursor back in it.
      setPassword("");
      passwordRef.current?.focus();

      if (result.resetLink) {
        setResetLink({ email, status: result.resetLink });
      }
      if (result.retryAfter) {
        setNow(Date.now());
        setLock({ email, until: Date.now() + result.retryAfter * 1000 });
        return;
      }
      if (result.attemptsLimit) {
        setAttempts({ email, remaining: result.attemptsRemaining });
        return;
      }
      setError(result.error);
      return;
    }
    navigate(redirectTo, { replace: true });
  }

  return (
    <AuthLayout>
      <div className="mb-6">
        <h1 className="text-xl font-bold text-gray-900">Sign in</h1>
      </div>

      {sessionMessage && (
        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-4">
          {sessionMessage}
        </p>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-semibold text-gray-900 mb-1.5">
            Email
          </label>
          <input
            autoFocus={!savedEmail}
            type="email"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="Enter your email address"
            className="w-full rounded-lg border border-gray-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-500 focus:ring-1 focus:ring-teal-500"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-sm font-semibold text-gray-900">
              Password
            </label>
            <button
              type="button"
              onClick={() => setForgotPasswordOpen(true)}
              className="text-xs font-medium text-teal-600 hover:underline cursor-pointer"
            >
              Forgot password?
            </button>
          </div>

          <div className="relative">
            <input
              ref={passwordRef}
              autoFocus={Boolean(savedEmail)}
              type={showPassword ? "text" : "password"}
              autoComplete={savedEmail ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              aria-invalid={wrongPassword}
              aria-describedby="password-error"
              className={`w-full rounded-lg border pl-3.5 pr-10 py-2.5 text-sm outline-none focus:ring-1 [&::-ms-reveal]:hidden ${
                wrongPassword
                  ? "border-red-700 ring-1 ring-red-700 focus:border-red-700 focus:ring-red-700"
                  : "border-gray-200 focus:border-teal-500 focus:ring-teal-500"
              }`}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 cursor-pointer"
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>

          <div id="password-error" role="alert">
            {wrongPassword && !linkStatus && (
              <p className="flex items-start gap-2 mt-1.5 text-sm text-red-700">
                <CircleAlert size={16} className="shrink-0 mt-0.5" />
                Wrong password. Try again or click "Forgot password?".
              </p>
            )}
          </div>
        </div>

        {showWarning && !linkStatus && (
          <p className="flex items-start gap-2 text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            <TriangleAlert size={16} className="shrink-0 mt-0.5" />
            Warning: only {attempts.remaining} {attempts.remaining === 1 ? "attempt" : "attempts"} left.
          </p>
        )}

        {linkStatus && (
          <div role="status" className="flex items-start gap-2 text-sm text-teal-800 bg-teal-50 border border-teal-200 rounded-lg px-3 py-2">
            <MailCheck size={16} className="shrink-0 mt-0.5" />
            <div>
              {linkStatus === "sent" &&
                "If this email is registered, a password reset link has been sent to it. Please check your inbox."}
              {linkStatus === "already_sent" && (
                <>
                  A password reset email has already been sent, please check your
                  inbox. Do you want us to resend it?
                  <button
                    type="button"
                    onClick={handleResend}
                    disabled={isResending}
                    className="block mt-1.5 font-semibold text-teal-700 underline cursor-pointer disabled:opacity-60"
                  >
                    {isResending ? "Sending..." : "Resend email"}
                  </button>
                </>
              )}
              {linkStatus === "resent" &&
                "If this email is registered, a new reset link has been sent. Please check your inbox."}
            </div>
          </div>
        )}

        {isLocked && (
          <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Too many wrong attempts. Try again in{" "}
            <span className="font-medium tabular-nums">{timeLeft}</span>
          </p>
        )}

        {error && (
          <p className="text-sm text-red-500 bg-red-50 border border-red-100 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={isSubmitting || isLocked}
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-700 transition-colors disabled:opacity-60 cursor-pointer"
        >
          <LogIn size={16} />
          {isSubmitting ? "Signing in..." : "Sign in"}
        </button>
      </form>

      <div className="mt-6 pt-5 border-t border-gray-100">
        <p className="text-xs text-gray-400 leading-relaxed text-center">
          Authorized personnel only. For account or access assistance,
          please contact your system administrator.
        </p>
        <p className="mt-3 text-[11px] text-gray-400 text-center">
          © {new Date().getFullYear()} KIWISOFT. All rights reserved. · Version 2.0
        </p>
      </div>

      {isForgotPasswordOpen && (
        <ForgotPasswordModal onClose={() => setForgotPasswordOpen(false)} />
      )}
    </AuthLayout>
  );
}