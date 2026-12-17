import { clearSession } from "./client";

// Session auth is cookie-based (`cmp_session`, httpOnly). Requests go through
// the same-origin `/backend` proxy, so no bearer token is needed or stored.
export async function apiClient(path: string, options: RequestInit = {}) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string>) || {}),
  };

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: "include",
  });

  if (res.status === 401) {
    clearSession();
    if (typeof window !== "undefined") {
      const next = `${window.location.pathname}${window.location.search}`;
      window.location.href =
        next && next !== "/"
          ? `/auth/login?next=${encodeURIComponent(next)}`
          : "/auth/login";
    }
  }

  return res;
}

export function getUser() {
  if (typeof window === "undefined") return null;
  const user = sessionStorage.getItem("user");
  return user ? JSON.parse(user) : null;
}
