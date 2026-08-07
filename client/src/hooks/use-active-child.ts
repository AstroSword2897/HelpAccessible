import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/hooks/use-auth";

const ACTIVE_CHILD_STORAGE_KEY = "auxel_active_child_id";

function readStoredChildId(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_CHILD_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredChildId(next: number | null) {
  if (typeof window === "undefined") return;
  try {
    if (next == null) {
      window.localStorage.removeItem(ACTIVE_CHILD_STORAGE_KEY);
    } else {
      window.localStorage.setItem(ACTIVE_CHILD_STORAGE_KEY, String(next));
    }
  } catch {
    // localStorage unavailable in restricted browsers (e.g. Safari private mode)
  }
}

function resolveChildId(
  preferred: number | null,
  children: { id: number }[],
  defaultChildId: number | null,
): number | null {
  const validIds = new Set(children.map((child) => child.id));
  if (preferred != null && validIds.has(preferred)) return preferred;
  const stored = readStoredChildId();
  if (stored && validIds.has(stored)) return stored;
  if (children.length === 0) return null;
  return defaultChildId ?? children[0]?.id ?? null;
}

export function useActiveChild() {
  const { children, defaultChildId } = useAuth();
  const [activeChildId, setActiveChildIdState] = useState<number | null>(() => readStoredChildId());

  // Resolve synchronously once auth children are known so remounts (e.g. /play)
  // do not briefly see null and bounce to onboarding.
  const resolvedChildId = useMemo(
    () => resolveChildId(activeChildId, children, defaultChildId),
    [activeChildId, children, defaultChildId],
  );

  useEffect(() => {
    if (resolvedChildId === activeChildId) return;
    setActiveChildIdState(resolvedChildId);
    writeStoredChildId(resolvedChildId);
  }, [activeChildId, resolvedChildId]);

  const setActiveChildId = (next: number | null) => {
    setActiveChildIdState(next);
    writeStoredChildId(next);
  };

  const activeChild = useMemo(
    () => children.find((child) => child.id === resolvedChildId) ?? null,
    [resolvedChildId, children],
  );

  return {
    children,
    activeChildId: resolvedChildId,
    activeChild,
    setActiveChildId,
  };
}
