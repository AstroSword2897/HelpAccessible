import { useState } from "react";
import { Check } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

export type AvatarPreset = {
  id: string;
  label: string;
  src: string;
};

/**
 * Curated presets spanning distinct silhouettes/moods, bundled with the app (D-2): no request leaves for an outside
 * host, the child's name is never in a URL, and Talk looks the same offline. Ids are what profiles store, so they stay
 * as they were; three presets moved to CC0 styles (see client/public/THIRD_PARTY_LICENSES.md).
 */
export const TABLET_AVATAR_PRESETS: AvatarPreset[] = [
  { id: "avataaars:kai", label: "Kai", src: "/avatars/thumbs-kai.svg" },
  { id: "avataaars:mira", label: "Mira", src: "/avatars/lorelei-mira.svg" },
  { id: "lorelei:nova", label: "Nova", src: "/avatars/lorelei-nova.svg" },
  { id: "micah:sage", label: "Sage", src: "/avatars/micah-sage.svg" },
  { id: "fun-emoji:sunny", label: "Sunny", src: "/avatars/fun-emoji-sunny.svg" },
  { id: "big-ears:pip", label: "Pip", src: "/avatars/big-ears-pip.svg" },
  { id: "adventurer:rex", label: "Rex", src: "/avatars/adventurer-rex.svg" },
  { id: "pixel-art:zig", label: "Zig", src: "/avatars/pixel-art-zig.svg" },
  { id: "bottts:aria", label: "Aria", src: "/avatars/pixel-art-aria.svg" },
  { id: "shapes:orbit", label: "Orbit", src: "/avatars/shapes-orbit.svg" },
];

/** Soft fills, each with dark text above 4.5:1 contrast. */
const INITIAL_FILLS = ["#BAE6FD", "#BBF7D0", "#FDE68A", "#DDD6FE", "#FBCFE8", "#FED7AA"];

/**
 * D-2: an avatar drawn on the device from the first letter only: no network, and the name itself never leaves the
 * page (only its first letter is drawn).
 */
function localInitialAvatar(name: string): string {
  const letter = (name.trim().match(/\p{L}/u)?.[0] ?? "★").toUpperCase();
  const fill = INITIAL_FILLS[letter.codePointAt(0)! % INITIAL_FILLS.length];
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="32" fill="${fill}"/>` +
    `<text x="32" y="42" text-anchor="middle" font-family="sans-serif" font-size="30" font-weight="700" fill="#0F172A">${letter}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function avatarSrcForProfile(avatar: string | null | undefined, fallbackName: string): string {
  const preset = avatar ? TABLET_AVATAR_PRESETS.find((p) => p.id === avatar) : undefined;
  if (preset) return preset.src;
  // Anything else (empty, the default value, a legacy style:seed pick, a stored remote URL) is drawn locally.
  return localInitialAvatar(fallbackName);
}

type AvatarPickerProps = {
  avatar: string | null | undefined;
  name: string;
  disabled?: boolean;
  onSelect: (avatarId: string) => void;
};

export function AvatarPicker({ avatar, name, disabled, onSelect }: AvatarPickerProps) {
  const [open, setOpen] = useState(false);
  const src = avatarSrcForProfile(avatar, name);
  const selectedId =
    TABLET_AVATAR_PRESETS.find((p) => p.id === avatar)?.id ??
    (avatar?.includes(":") ? avatar : null);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label="Choose avatar"
          className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center border-2 border-primary overflow-hidden tablet-button-press hover:ring-2 hover:ring-primary/30 disabled:opacity-60"
        >
          <img src={src} alt="Avatar" className="w-10 h-10" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 rounded-2xl p-4">
        <p className="text-sm font-semibold text-foreground mb-1">Choose your avatar</p>
        <p className="text-xs text-muted-foreground mb-3">Pick a look that feels like you.</p>
        <div className="grid grid-cols-4 gap-2">
          {TABLET_AVATAR_PRESETS.map((preset) => {
            const selected = selectedId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-label={preset.label}
                aria-pressed={selected}
                onClick={() => {
                  onSelect(preset.id);
                  setOpen(false);
                }}
                className={`relative flex aspect-square items-center justify-center rounded-xl border-2 bg-white transition-colors ${
                  selected
                    ? "border-primary ring-2 ring-primary/20"
                    : "border-slate-200 hover:border-sky-300"
                }`}
              >
                <img src={preset.src} alt="" className="w-10 h-10" />
                {selected && (
                  <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Check className="h-3 w-3" aria-hidden />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
