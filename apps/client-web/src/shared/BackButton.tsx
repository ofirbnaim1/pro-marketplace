import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router";
import { IconButton } from "./design-system";

/**
 * Goes back one step in the app's own history, or to `fallback` when the page was opened directly (a shared link, a
 * reload in a new tab). `always` skips the history and goes to `fallback` every time: for a screen reached by a
 * redirect after a form, where one step back would show the form again.
 */
export function useGoBack(fallback: string, always = false) {
  const navigate = useNavigate();
  const location = useLocation();
  return useCallback(() => {
    if (always || location.key === "default") void navigate(fallback, { replace: true });
    else void navigate(-1);
  }, [always, fallback, location.key, navigate]);
}

export interface BackButtonProps {
  /** Where to go when there is no earlier page of the app. */
  fallback: string;
  always?: boolean;
  /** The accessible name; "חזרה" unless a screen can say better. */
  label?: string;
  className?: string;
}

/** The back arrow of every inner screen. The chevron points to the start of the line, which is the right in Hebrew. */
export function BackButton({ fallback, always = false, label = "חזרה", className }: BackButtonProps) {
  const goBack = useGoBack(fallback, always);
  return <IconButton icon="chevron-right" label={label} onClick={goBack} className={className} />;
}
