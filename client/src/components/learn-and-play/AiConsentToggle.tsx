import { useEffect, useState } from "react";
import { storageKeyForChild } from "@shared/learn-and-play";

interface AiConsentToggleProps {
  userId: number;
}

export function AiConsentToggle({ userId }: AiConsentToggleProps) {
  const key = `auxel_lap_ai_consent_v1:${userId}`;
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

void storageKeyForChild;
