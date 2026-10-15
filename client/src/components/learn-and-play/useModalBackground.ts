import { useEffect, type RefObject } from "react";

/**
 * While a modal dialog is open, everything outside it is unusable: clicks, Tab and screen readers
 * skip it. Marks every sibling of the dialog and of each of its ancestors `inert`, and undoes only
 * what it set. A page that was already inert stays inert.
 *
 * Where `inert` isn't supported (a WebView before iOS 15.5), focus that lands outside is moved
 * back into the dialog.
 */
export function useModalBackground(dialogRef: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!active || !dialog) return;

    const marked: Element[] = [];
    for (let node: Element = dialog; node.parentElement; node = node.parentElement) {
      for (const sibling of Array.from(node.parentElement.children)) {
        if (sibling === node || sibling.hasAttribute("inert")) continue;
        sibling.setAttribute("inert", "");
        marked.push(sibling);
      }
    }

    const keepFocusInside = (event: FocusEvent) => {
      if (event.target instanceof Node && !dialog.contains(event.target)) {
        dialog.querySelector<HTMLElement>("button")?.focus();
      }
    };
    document.addEventListener("focusin", keepFocusInside);

    return () => {
      document.removeEventListener("focusin", keepFocusInside);
      for (const el of marked) el.removeAttribute("inert");
    };
  }, [dialogRef, active]);
}
