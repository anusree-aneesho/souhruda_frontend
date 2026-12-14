import { createContext, useContext, useState, useEffect } from "react";
import {
  loginApi,
  getMeApi,
  logoutApi,
} from "../api/api";
import { getSelectedBranch, clearSelectedBranch } from "../utils/selectedBranch";

const AuthContext = createContext(null);

const STORAGE_KEY = "souhruda_auth_user";
const TOKEN_KEY = "souhruda_auth_token";

export function getInitials(name = "") {
  const parts = name.trim().split(/\s+/).filter(Boolean);

  if (parts.length === 0) return "?";

  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }

  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function restoreSession() {
      const token = localStorage.getItem(TOKEN_KEY);

      if (!token) {
        setIsLoading(false);
        return;
      }

      try {
        const data = await getMeApi();

        const backendUser = data.user;

        const sessionUser = {
          id: backendUser.id,
          name: backendUser.name,
          email: backendUser.email,
          phone: backendUser.phone,
          role: backendUser.role,
          branchId: backendUser.branch_id,
          isActive: backendUser.is_active,
          staffId: backendUser.staff_id ?? null,
          branch: backendUser.branch ?? null,
          initials: getInitials(backendUser.name),
          mustChangePassword: backendUser.must_change_password,
        };

        setUser(sessionUser);
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify(sessionUser)
        );

        // The branch remembered in this browser may have been deleted since —
        // the backend reports what it actually resolved; drop a stale selection.
        // Super admin and admin can switch branches, so only they keep a selection.
        if (
          getSelectedBranch() &&
          (!["super_admin", "admin"].includes(backendUser.role) || !data.active_branch_id)
        ) {
          clearSelectedBranch();
        }
      } catch (error) {
        console.error("Failed to restore authentication:", error);

        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(STORAGE_KEY);
        setUser(null);
      } finally {
        setIsLoading(false);
      }
    }

    restoreSession();
  }, []);

  // Periodically verify the session is still valid (catches inactivity timeout)
  useEffect(() => {
    if (!user) return;

    const interval = setInterval(() => {
      getMeApi().catch(() => {
        // 401 handling (message + redirect) is now done centrally in api.js
      });
    }, 5 * 60 * 1000); // check every 5 minutes

    return () => clearInterval(interval);
  }, [user]);

  async function login(email, password) {
    try {
      const data = await loginApi(email.trim(), password);

      const backendUser = data.user;

      const sessionUser = {
        id: backendUser.id,
        name: backendUser.name,
        email: backendUser.email,
        phone: backendUser.phone,
        role: backendUser.role,
        branchId: backendUser.branch_id,
        isActive: backendUser.is_active,
        staffId: backendUser.staff_id ?? null,
        branch: backendUser.branch ?? null,
        initials: getInitials(backendUser.name),
        mustChangePassword: backendUser.must_change_password,
      };

      localStorage.setItem(TOKEN_KEY, data.token);
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(sessionUser)
      );

      setUser(sessionUser);

      return {
        success: true,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message || "Login failed. Please try again.",
        retryAfter: error.data?.retry_after,
        resetLink: error.data?.reset_link,
        attemptsRemaining: error.data?.attempts_remaining,
        attemptsLimit: error.data?.attempts_limit,
      };
    }
  }

  async function logout() {
    try {
      await logoutApi();
    } catch (error) {
      console.error("Logout API failed:", error);
    } finally {
      setUser(null);
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(TOKEN_KEY);
      // Next person to log in on this browser starts with no branch picked.
      clearSelectedBranch();
    }
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);

  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }

  return ctx;
}