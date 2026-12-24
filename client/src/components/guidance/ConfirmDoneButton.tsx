/**
 * Done, with an "Are you sure?" question first (owner request 2026-12-08; docs/behavior/CAREGIVER_GUIDANCE.md).
 * Only Yes records the completion; No, Escape or tapping outside closes the question and sends nothing. Used by plan
 * items and suggestion cards so the question reads the same everywhere.
 */
import { useState } from "react";
import { Check, CheckCircle2, X } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";

type ConfirmDoneButtonProps = {
  /** The idea's name, as the caregiver sees it on the card. */
  itemName: string;
  onConfirm: () => void;
  /** A request is in flight: Done stays focusable but asks nothing. */
  pending: boolean;
  className?: string;
};

export function ConfirmDoneButton({ itemName, onConfirm, pending, className }: ConfirmDoneButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-disabled={pending}
        onClick={() => {
          if (!pending) setOpen(true);
        }}
        className={cn(
          "inline-flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-xl border border-border px-3 py-2 text-sm font-medium text-foreground aria-disabled:opacity-50",
          className,
        )}
      >
        <CheckCircle2 className="h-4 w-4" aria-hidden />
        Done
      </button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription className="text-base text-foreground">
              Mark “{itemName}” as done?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-2">
            <AlertDialogCancel className="mt-0 min-h-11 gap-2 text-base">
              <X className="h-5 w-5" aria-hidden />
              No
            </AlertDialogCancel>
            <AlertDialogAction className="min-h-11 gap-2 text-base" onClick={onConfirm}>
              <Check className="h-5 w-5" aria-hidden />
              Yes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
// Task (PR #313): Done asks "Are you sure?" with a check-mark Yes and an X No before marking an item done.
