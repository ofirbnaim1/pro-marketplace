import { useQuery } from "@tanstack/react-query";
import { unwrap } from "@promarket/api-client";
import { useLocation } from "react-router";
import { useApi } from "../../api/ApiProvider";
import styles from "./public.module.css";
import { isSourceCode } from "./source";

/**
 * What a member's link says about her (SL-8): her first name, or null (no `?src=`, a business's own link, a name she
 * keeps hidden, or a lookup that fails). A missing name leaves the page as it was.
 */
export function useInviterFirstName(slug: string): string | null {
  const api = useApi();
  const code = new URLSearchParams(useLocation().search).get("src");
  const valid = code !== null && isSourceCode(code);
  const link = useQuery({
    queryKey: ["public-studio", slug, "link", code],
    queryFn: () =>
      unwrap(api.GET("/api/v1/public/studios/{slug}/links/{code}", { params: { path: { slug, code: code! } } })),
    enabled: valid,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return link.data?.inviterFirstName?.trim() || null;
}

/** "<first name> מזמינה אותך": only her first name, as text; nothing else about her. */
export function InviteHeader({ slug }: { slug: string }) {
  const name = useInviterFirstName(slug);
  if (!name) return null;
  return (
    <div className={styles.inviteBlock}>
      <p className={`tp-label ${styles.invite}`}>
        <bdi>{name}</bdi> מזמינה אותך
      </p>
    </div>
  );
}
