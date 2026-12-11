import * as React from "react";
import { cn } from "@/lib/utils";

/** docs/design/READABLE_TEXT.md §5: the three spacing steps for vertical groups. */
const SPACE = {
  /** 8 px: lines that belong together (a label and its hint). */
  tight: "gap-2",
  /** 16 px: separate blocks inside a card. */
  block: "gap-4",
  /** 32 px: sections of a page. */
  section: "gap-8",
} as const;

export type StackSpace = keyof typeof SPACE;

type StackProps = React.HTMLAttributes<HTMLElement> & {
  space?: StackSpace;
  as?: "div" | "section" | "ul" | "ol" | "form" | "article";
};

export const Stack = React.forwardRef<HTMLElement, StackProps>(
  ({ space = "block", as: Tag = "div", className, ...props }, ref) => (
    <Tag ref={ref as React.Ref<never>} className={cn("flex flex-col", SPACE[space], className)} {...props} />
  ),
);
Stack.displayName = "Stack";
