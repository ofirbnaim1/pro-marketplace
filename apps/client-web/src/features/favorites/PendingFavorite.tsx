import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "../../shared/design-system";
import { useAuth } from "../../auth/AuthProvider";
import { favoriteSlugsKey, favoritesKey, hasPendingFavorite, takePendingFavorite, useSetFavorite } from "./favorites";

/**
 * Finishes a save a visitor started before signing in (task FAV-1): the slug waits in session storage while they sign
 * in, and the first screen after it saves the business and says so. Renders nothing.
 */
export function PendingFavorite() {
  const { isSignedIn } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const set = useSetFavorite();
  const { mutate } = set;

  useEffect(() => {
    if (!isSignedIn || !hasPendingFavorite()) return;
    const slug = takePendingFavorite();
    if (!slug) return;
    mutate(
      { slug, saved: true },
      {
        onSuccess: () => {
          toast.show({ tone: "success", icon: "heart", message: "העסק נשמר ברשימה שלך" });
          void queryClient.invalidateQueries({ queryKey: favoriteSlugsKey });
          void queryClient.invalidateQueries({ queryKey: favoritesKey });
        },
        onError: () => toast.show({ tone: "danger", message: "לא הצלחנו לשמור את העסק. אפשר לנסות שוב מהעמוד שלו." }),
      },
    );
  }, [isSignedIn, mutate, queryClient, toast]);

  return null;
}
