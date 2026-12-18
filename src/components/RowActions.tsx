import type { ComponentProps } from "react";
import { Ellipsis } from "lucide-react";
import { cn } from "@/lib/utils";

// The dots are a pointer hint. Tab goes straight to the real controls.
export function RowActions({ children, className, ...props }: ComponentProps<"div">) {
  return (
    <div {...props} className={cn("row-actions flex shrink-0", className)}>
      <span aria-hidden="true" className="action-edge hidden">
        <Ellipsis className="size-3.5" />
      </span>
      {children}
    </div>
  );
}
