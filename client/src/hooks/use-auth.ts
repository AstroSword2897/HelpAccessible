import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

const AUTH_ME_KEY = ["auth", "me"] as const;

export type AuthUser = { id: number; email: string; name: string; role?: "caregiver" | "therapist" };
export type AuthChild = { id: number; name: string; setupAcknowledgedAt?: string | null };
export type AuthMe = {
  user: AuthUser;
  children: AuthChild[];
  defaultChildId: number | null;
};

/**
 * D-1: a caregiver is set up once at least one child has the server's setup record (named and responsibility
 * acknowledged). Never decided from browser storage, and not from "has a child" (sign-up already creates one).
 */
export function isSetupComplete(children: readonly AuthChild[]): boolean {
  return children.some((c) => Boolean(c.setupAcknowledgedAt));
}

async function fetchMe(): Promise<AuthMe | null> {
  const res = await fetch("/api/auth/me", { credentials: "include" });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error("Failed to fetch auth");
  return res.json();
}

export function useAuth() {
  const q = useQuery({ queryKey: AUTH_ME_KEY, queryFn: fetchMe, retry: false });
  const queryClient = useQueryClient();

  const login = useMutation({
    mutationFn: async (body: { email: string; password: string; recaptchaToken?: string; recaptchaV2Token?: string }) => {
      let res: Response;
      try {
        res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(body),
        });
      } catch {
        throw new Error("Couldn’t reach the server. Make sure `npm run dev` is running, then try again.");
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message ?? "Login failed");
      }
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: AUTH_ME_KEY }),
  });

  const signup = useMutation({
    mutationFn: async (body: { email: string; password: string; name?: string; recaptchaToken?: string; recaptchaV2Token?: string }) => {
      let res: Response;
      try {
        res = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(body),
        });
      } catch {
        throw new Error("Couldn’t reach the server. Make sure `npm run dev` is running, then try again.");
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message ?? "Signup failed");
      }
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: AUTH_ME_KEY }),
  });

  const logout = useMutation({
    mutationFn: async () => {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: AUTH_ME_KEY }),
  });

  return {
    user: q.data?.user ?? null,
    children: q.data?.children ?? [],
    defaultChildId: q.data?.defaultChildId ?? null,
    isLoading: q.isLoading,
    isAuthenticated: Boolean(q.data?.user),
    login,
    signup,
    logout,
    refetch: q.refetch,
  };
}
