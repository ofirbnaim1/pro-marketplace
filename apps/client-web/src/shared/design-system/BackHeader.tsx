import type { ReactNode } from "react";
import { cx } from "./cx";
import { IconButton } from "./Button";

export interface BackHeaderProps {
  /** The back button's accessible name, e.g. "חזרה להפניות שלי". */
  label: string;
  onBack: () => void;
  /** The screen's title (an `h1`) and anything under it. */
  children: ReactNode;
  className?: string;
}

/**
 * The one back header: the back button at the start of the line (right in Hebrew) with the arrow pointing the way back
 * (the chevron faces the start side), the title beside it. Every screen that is a step inside another one uses it.
 */
export function BackHeader({ label, onBack, children, className }: BackHeaderProps) {
  return (
    <header className={cx("tp-backhead", className)}>
      <IconButton icon="chevron-right" label={label} onClick={onBack} />
      <div className="tp-backhead__text">{children}</div>
    </header>
  );
}
