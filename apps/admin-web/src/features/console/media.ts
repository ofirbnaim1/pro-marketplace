// Pictures on the console side (docs/33 section 6.3): upload and removal through the media endpoints. Keys start with
// the studio's id like every console query.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ProMarketApiError, unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { useStudio } from "./studio";

/**
 * A picture: an upload ticket, a presigned POST straight to storage, then finalize (docs/33 section 6.3). The server re-encodes
 * the file and answers 503 `media.unavailable` while storage is off.
 */
export function useUploadPicture() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { organizationId } = useStudio();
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

/** Removes a picture by its purpose and owner (DELETE /media), the same rule as uploading it. */
export function useRemovePicture() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { organizationId } = useStudio();
  return useMutation({
    mutationFn: ({ purpose, ownerId }: { purpose: Schemas["MediaPurpose"]; ownerId: string }) =>
      unwrap(
        api.DELETE("/api/v1/organizations/{organizationId}/media", {
          params: { path: { organizationId }, query: { purpose, ownerId } },
        }),
      ),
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
