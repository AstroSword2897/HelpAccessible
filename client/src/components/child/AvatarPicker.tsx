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
 * Curated DiceBear presets spanning distinct silhouettes/moods:
 * 2 friendly human, 2 calm/soft, 2 playful, 2 bold/quirky, 1 robot, 1 abstract.
 */
export const TABLET_AVATAR_PRESETS: AvatarPreset[] = [
  { id: "avataaars:kai", label: "Kai", src: "https://api.dicebear.com/7.x/avataaars/svg?seed=kai" },
  { id: "avataaars:mira", label: "Mira", src: "https://api.dicebear.com/7.x/avataaars/svg?seed=mira" },
  { id: "lorelei:nova", label: "Nova", src: "https://api.dicebear.com/7.x/lorelei/svg?seed=nova" },
  { id: "micah:sage", label: "Sage", src: "https://api.dicebear.com/7.x/micah/svg?seed=sage" },
  { id: "fun-emoji:sunny", label: "Sunny", src: "https://api.dicebear.com/7.x/fun-emoji/svg?seed=sunny" },
  { id: "big-ears:pip", label: "Pip", src: "https://api.dicebear.com/7.x/big-ears/svg?seed=pip" },
  { id: "adventurer:rex", label: "Rex", src: "https://api.dicebear.com/7.x/adventurer/svg?seed=rex" },
  { id: "pixel-art:zig", label: "Zig", src: "https://api.dicebear.com/7.x/pixel-art/svg?seed=zig" },
  { id: "bottts:aria", label: "Aria", src: "https://api.dicebear.com/7.x/bottts/svg?seed=aria" },
  { id: "shapes:orbit", label: "Orbit", src: "https://api.dicebear.com/7.x/shapes/svg?seed=orbit" },
];

export function avatarSrcForProfile(avatar: string | null | undefined, fallbackName: string): string {
  if (avatar) {
    const preset = TABLET_AVATAR_PRESETS.find((p) => p.id === avatar);
    if (preset) return preset.src;
    if (avatar.startsWith("http")) return avatar;
    if (avatar.includes(":")) {
      const [style, seed] = avatar.split(":");
      if (style && seed) {
        return `https://api.dicebear.com/7.x/${style}/svg?seed=${encodeURIComponent(seed)}`;
      }
    }
  }
  return `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(fallbackName || "Child")}`;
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
