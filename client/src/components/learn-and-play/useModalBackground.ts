import { useEffect, type RefObject } from "react";

/**
 * While a modal dialog is open, the rest of its scene is unusable: clicks, Tab and screen readers
 * skip it. Marks every sibling of the dialog and of each of its ancestors `inert`, up to the
 * nearest ancestor with `data-modal-scope` (or the whole page when there is none), and undoes only
 * what it set. A page that was already inert stays inert.
 *
 * The scope matters on the child's tablet: the Talk and support controls sit outside the Playtime
 * scene and must stay reachable while a dialog is open, so the scene marks itself as the scope.
 *
 * Where `inert` isn't supported (a WebView before iOS 15.5), focus that lands inside the scope but
 * outside the dialog is moved back into the dialog.
 */
export function useModalBackground(dialogRef: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!active || !dialog) return;

    const scope = dialog.closest("[data-modal-scope]");
    const marked: Element[] = [];
    for (let node: Element = dialog; node.parentElement; node = node.parentElement) {
      for (const sibling of Array.from(node.parentElement.children)) {
        if (sibling === node || sibling.hasAttribute("inert")) continue;
        sibling.setAttribute("inert", "");
        marked.push(sibling);
      }
      if (node.parentElement === scope) break;
    }

    const keepFocusInside = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || dialog.contains(target)) return;
      if (scope && !scope.contains(target)) return;
      dialog.querySelector<HTMLElement>("button")?.focus();
    };
    document.addEventListener("focusin", keepFocusInside);

    return () => {
      document.removeEventListener("focusin", keepFocusInside);
      for (const el of marked) el.removeAttribute("inert");
    };
  }, [dialogRef, active]);
}
