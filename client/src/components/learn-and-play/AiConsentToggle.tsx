import { useEffect, useState } from "react";
import { storageKeyForChild } from "@shared/learn-and-play";

interface AiConsentToggleProps {
  childId: number;
}

export function AiConsentToggle({ childId }: AiConsentToggleProps) {
  const key = storageKeyForChild(childId, "ai_consent");
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    try {
      setEnabled(localStorage.getItem(key) === "1");
    } catch {
      setEnabled(false);
    }
  }, [key]);

  return (
    <label className="flex items-center gap-2 text-sm text-slate-800">
      <input
        type="checkbox"
        checked={enabled}
        onChange={(e) => {
          const next = e.target.checked;
          setEnabled(next);
          try {
            localStorage.setItem(key, next ? "1" : "0");
          } catch {
            /* ignore */
          }
        }}
      />
      Allow AI next-target suggestions (opt-in)
    </label>
  );
}
