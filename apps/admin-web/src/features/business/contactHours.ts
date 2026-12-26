// The business's public contact phone and weekly opening hours in the console (tasks CONTACT-1 and HOURS-1,
// docs/52 section 8): reads and writes of GET/PUT /business/contact and /business/hours. Keys start with
// ["studio", organizationId] like the page's, so the same refresh rules apply.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap, type Schemas } from "@promarket/api-client";
import { useApi } from "../../api/ApiProvider";
import { useStudio } from "../console/studio";
import { pageKey } from "./businessPage";

export type BusinessContact = Schemas["BusinessContact"];
export type BusinessHours = Schemas["BusinessHours"];
export type HoursDay = Schemas["HoursDay"];

/** Per day the API takes at most this many ranges (docs/52 section 8). */
export const MAX_RANGES = 3;

/** Sunday first, as the week is written in Israel; the weekday numbers are the API's (0 = Sunday). */
export const WEEKDAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"] as const;

export const contactKey = (organizationId: string) => ["studio", organizationId, "business-contact"] as const;
export const hoursKey = (organizationId: string) => ["studio", organizationId, "business-hours"] as const;

export function useBusinessContact() {
  const api = useApi();
  const { organizationId } = useStudio();
  return useQuery({
    queryKey: contactKey(organizationId),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/business/contact", { params: { path: { organizationId } } }),
      ),
  });
}

export function useSetBusinessContact() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { organizationId } = useStudio();
  return useMutation({
    mutationFn: (body: Schemas["SetBusinessContactRequest"]) =>
      unwrap(
        api.PUT("/api/v1/organizations/{organizationId}/business/contact", {
          params: { path: { organizationId } },
          body,
        }),
      ),
    onSuccess: (contact) => queryClient.setQueryData(contactKey(organizationId), contact),
  });
}

export function useBusinessHours() {
  const api = useApi();
  const { organizationId } = useStudio();
  return useQuery({
    queryKey: hoursKey(organizationId),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/organizations/{organizationId}/business/hours", { params: { path: { organizationId } } }),
      ),
  });
}

export function useSetBusinessHours() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { organizationId } = useStudio();
  return useMutation({
    mutationFn: (body: Schemas["SetBusinessHoursRequest"]) =>
      unwrap(
        api.PUT("/api/v1/organizations/{organizationId}/business/hours", {
          params: { path: { organizationId } },
          body,
        }),
      ),
    onSuccess: async (hours) => {
      queryClient.setQueryData(hoursKey(organizationId), hours);
      // The directory row follows the hours (emergency), and the console preview reads the page.
      await queryClient.invalidateQueries({ queryKey: pageKey(organizationId) });
    },
  });
}

/** "24:00" is how the API writes closing at midnight; the time field has no 24:00, so it shows "00:00". */
export const toField = (time: string) => (time === "24:00" ? "00:00" : time);
export const fromField = (time: string) => (time === "00:00" ? "24:00" : time);
