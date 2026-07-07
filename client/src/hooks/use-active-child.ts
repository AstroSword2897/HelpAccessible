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

export function useActiveChild() {
  const { children, defaultChildId } = useAuth();
  const [activeChildId, setActiveChildIdState] = useState<number | null>(() => readStoredChildId());

  useEffect(() => {
    const validIds = new Set(children.map((child) => child.id));
    if (activeChildId != null && validIds.has(activeChildId)) {
      return;
    }
    const stored = readStoredChildId();
    const next = stored && validIds.has(stored)
      ? stored
      : defaultChildId ?? children[0]?.id ?? null;
    setActiveChildIdState(next);
  }, [activeChildId, children, defaultChildId]);

  const setActiveChildId = (next: number | null) => {
    setActiveChildIdState(next);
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
  };

  const activeChild = useMemo(
    () => children.find((child) => child.id === activeChildId) ?? null,
    [activeChildId, children],
  );

  return {
    children,
    activeChildId,
    activeChild,
    setActiveChildId,
  };
}
