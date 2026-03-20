/**
 * Maps preset icon ids (API) to Lucide components for the child tablet AAC board.
 */
import {
  AlertCircle,
  Baby,
  BookOpen,
  Droplets,
  Ear,
  Eye,
  Frown,
  Hand,
  Heart,
  Home,
  LifeBuoy,
  Megaphone,
  MessageCircleHeart,
  Moon,
  Music,
  PawPrint,
  ShieldBan,
  Smile,
  Sun,
  Utensils,
} from "lucide-react";
import type { CommunicationIconPresetId } from "@shared/communicationBoard";

const SIZE = "w-24 h-24 mb-4";

export function CommunicationIntentIcon({
  iconId,
  className,
}: {
  iconId: CommunicationIconPresetId;
  className?: string;
}) {
  const cn = [SIZE, className].filter(Boolean).join(" ");
  switch (iconId) {
    case "heart":
      return <Heart className={cn} strokeWidth={1.5} aria-hidden />;
    case "hand":
      return <Hand className={cn} strokeWidth={1.5} aria-hidden />;
    case "alert-circle":
      return <AlertCircle className={cn} strokeWidth={1.5} aria-hidden />;
    case "life-buoy":
      return <LifeBuoy className={cn} strokeWidth={1.5} aria-hidden />;
    case "smile":
      return <Smile className={cn} strokeWidth={1.5} aria-hidden />;
    case "frown":
      return <Frown className={cn} strokeWidth={1.5} aria-hidden />;
    case "megaphone":
      return <Megaphone className={cn} strokeWidth={1.5} aria-hidden />;
    case "shield-ban":
      return <ShieldBan className={cn} strokeWidth={1.5} aria-hidden />;
    case "home":
      return <Home className={cn} strokeWidth={1.5} aria-hidden />;
    case "utensils":
      return <Utensils className={cn} strokeWidth={1.5} aria-hidden />;
    case "droplets":
      return <Droplets className={cn} strokeWidth={1.5} aria-hidden />;
    case "moon":
      return <Moon className={cn} strokeWidth={1.5} aria-hidden />;
    case "sun":
      return <Sun className={cn} strokeWidth={1.5} aria-hidden />;
    case "ear":
      return <Ear className={cn} strokeWidth={1.5} aria-hidden />;
    case "eye":
      return <Eye className={cn} strokeWidth={1.5} aria-hidden />;
    case "baby":
      return <Baby className={cn} strokeWidth={1.5} aria-hidden />;
    case "paw-print":
      return <PawPrint className={cn} strokeWidth={1.5} aria-hidden />;
    case "music":
      return <Music className={cn} strokeWidth={1.5} aria-hidden />;
    case "book-open":
      return <BookOpen className={cn} strokeWidth={1.5} aria-hidden />;
    case "message-circle-heart":
      return <MessageCircleHeart className={cn} strokeWidth={1.5} aria-hidden />;
    default: {
      const _exhaustive: never = iconId;
      return _exhaustive;
    }
  }
}

/** Small preview icon for configuration pickers (h-8 w-8). */
export function CommunicationIntentIconPreview({
  iconId,
  className,
}: {
  iconId: CommunicationIconPresetId;
  className?: string;
}) {
  const cn = ["h-8 w-8 shrink-0", className].filter(Boolean).join(" ");
  switch (iconId) {
    case "heart":
      return <Heart className={cn} strokeWidth={1.75} aria-hidden />;
    case "hand":
      return <Hand className={cn} strokeWidth={1.75} aria-hidden />;
    case "alert-circle":
      return <AlertCircle className={cn} strokeWidth={1.75} aria-hidden />;
    case "life-buoy":
      return <LifeBuoy className={cn} strokeWidth={1.75} aria-hidden />;
    case "smile":
      return <Smile className={cn} strokeWidth={1.75} aria-hidden />;
    case "frown":
      return <Frown className={cn} strokeWidth={1.75} aria-hidden />;
    case "megaphone":
      return <Megaphone className={cn} strokeWidth={1.75} aria-hidden />;
    case "shield-ban":
      return <ShieldBan className={cn} strokeWidth={1.75} aria-hidden />;
    case "home":
      return <Home className={cn} strokeWidth={1.75} aria-hidden />;
    case "utensils":
      return <Utensils className={cn} strokeWidth={1.75} aria-hidden />;
    case "droplets":
      return <Droplets className={cn} strokeWidth={1.75} aria-hidden />;
    case "moon":
      return <Moon className={cn} strokeWidth={1.75} aria-hidden />;
    case "sun":
      return <Sun className={cn} strokeWidth={1.75} aria-hidden />;
    case "ear":
      return <Ear className={cn} strokeWidth={1.75} aria-hidden />;
    case "eye":
      return <Eye className={cn} strokeWidth={1.75} aria-hidden />;
    case "baby":
      return <Baby className={cn} strokeWidth={1.75} aria-hidden />;
    case "paw-print":
      return <PawPrint className={cn} strokeWidth={1.75} aria-hidden />;
    case "music":
      return <Music className={cn} strokeWidth={1.75} aria-hidden />;
    case "book-open":
      return <BookOpen className={cn} strokeWidth={1.75} aria-hidden />;
    case "message-circle-heart":
      return <MessageCircleHeart className={cn} strokeWidth={1.75} aria-hidden />;
    default: {
      const _exhaustive: never = iconId;
      return _exhaustive;
    }
  }
}
