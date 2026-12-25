// The member's own person record in the business (name, picture) and uploading a picture (docs/33 section 6.3). Keys
// start with the organization's id like everything in studio.ts.
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas, type ProMarketClient } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";

const profileKey = (organizationId: string) => ["studio", organizationId, "my-profile"] as const;

const retryOnce = (failures: number, error: unknown) =>
  failures < 1 && !(error instanceof ProMarketApiError && error.status < 500);

/** The caller's own person record in the business (name, avatar). */
export function useMyProfile(organizationId: string, enabled = true) {
  return useQuery({ ...myProfileQuery(useApi(), organizationId), enabled });
}

export const myProfileQuery = (api: ProMarketClient, organizationId: string) =>
  queryOptions({
    queryKey: profileKey(organizationId),
    queryFn: () =>
      unwrap(api.GET("/api/v1/organizations/{organizationId}/me/profile", { params: { path: { organizationId } } })),
    staleTime: 60_000,
    retry: retryOnce,
  });

/**
 * A picture: an upload ticket, a presigned POST straight to storage, then finalize (docs/33 section 6.3). The server re-encodes
 * the file; nothing is shown until it says the picture is ready.
 */
export function useUploadPicture(organizationId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      purpose,
      ownerId,
      file,
    }: {
      purpose: Schemas["MediaPurpose"];
      ownerId: string;
      file: File;
    }) => {
      const contentType = file.type as "image/jpeg" | "image/png" | "image/webp";
      const ticket = await unwrap(
        api.POST("/api/v1/organizations/{organizationId}/media/uploads", {
          params: { path: { organizationId } },
          body: { purpose, ownerId, contentType, bytes: file.size },
        }),
      );
      await sendToStorage(ticket.uploadForm, file);
      return unwrap(
        api.POST("/api/v1/organizations/{organizationId}/media/uploads/{mediaId}/finalize", {
          params: { path: { organizationId, mediaId: ticket.mediaId } },
        }),
      );
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["studio", organizationId] }),
  });
}

/**
 * Sends the file to storage as the ticket's presigned POST (H-1): every field as given, the file last, as S3 asks.
 * S3 itself refuses a file over the ticket's size. Its XML refusal becomes a Problem (`media.too_large`, or
 * `media.storage_refused`), so the screen reads it like any other API error.
 */
export async function sendToStorage(form: Schemas["MediaUploadForm"], file: File): Promise<void> {
  const body = new FormData();
  for (const [name, value] of Object.entries(form.fields)) body.append(name, value);
  body.append("file", file);
  const sent = await fetch(form.url, { method: "POST", body });
  if (sent.ok) return;
  const xml = await sent.text().catch(() => "");
  // The local development store answers an empty file as a Problem with `media.empty`, like the API does.
  const code = xml.includes("<Code>EntityTooLarge</Code>")
    ? "media.too_large"
    : xml.includes('"media.empty"')
      ? "media.empty"
      : "media.storage_refused";
  throw new ProMarketApiError(sent, { type: "about:blank", title: code, status: sent.status, code });
}
