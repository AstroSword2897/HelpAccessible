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

/** Curated dicebear presets the child can pick from on the tablet. */
export const TABLET_AVATAR_PRESETS: AvatarPreset[] = [
  { id: "bottts:aria", label: "Robot A", src: "https://api.dicebear.com/7.x/bottts/svg?seed=aria" },
  { id: "bottts:rio", label: "Robot B", src: "https://api.dicebear.com/7.x/bottts/svg?seed=rio" },
  { id: "fun-emoji:sunny", label: "Sunny", src: "https://api.dicebear.com/7.x/fun-emoji/svg?seed=sunny" },
  { id: "fun-emoji:calm", label: "Calm", src: "https://api.dicebear.com/7.x/fun-emoji/svg?seed=calm" },
  { id: "lorelei:nova", label: "Nova", src: "https://api.dicebear.com/7.x/lorelei/svg?seed=nova" },
  { id: "lorelei:jade", label: "Jade", src: "https://api.dicebear.com/7.x/lorelei/svg?seed=jade" },
  { id: "avataaars:kai", label: "Kai", src: "https://api.dicebear.com/7.x/avataaars/svg?seed=kai" },
  { id: "avataaars:mira", label: "Mira", src: "https://api.dicebear.com/7.x/avataaars/svg?seed=mira" },
  { id: "shapes:orbit", label: "Orbit", src: "https://api.dicebear.com/7.x/shapes/svg?seed=orbit" },
  { id: "shapes:bloom", label: "Bloom", src: "https://api.dicebear.com/7.x/shapes/svg?seed=bloom" },
  { id: "thumbs:star", label: "Star", src: "https://api.dicebear.com/7.x/thumbs/svg?seed=star" },
  { id: "thumbs:wave", label: "Wave", src: "https://api.dicebear.com/7.x/thumbs/svg?seed=wave" },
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
        <p className="text-xs text-muted-foreground mb-3">Tap a face to use it on the tablet.</p>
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
