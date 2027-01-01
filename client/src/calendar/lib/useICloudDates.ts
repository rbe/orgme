import { useQuery } from "@tanstack/react-query";
import type { ICloudDate } from "../../../../shared/src/calendar/icloudTypes.ts";
import { ICLOUD_DATES_KEY, icloudApi } from "./icloudApi.ts";

const NONE: ICloudDate[] = [];

/**
 * The dates of iCloud that OrgMe only shows, from `from` to `to`. The server
 * reads its copy and does not call iCloud. Without an answer the list is
 * empty, so the page around it still works.
 */
export function useICloudDates(from: string, to: string): ICloudDate[] {
  const { data } = useQuery({
    queryKey: [...ICLOUD_DATES_KEY, from, to],
    queryFn: () => icloudApi.dates(from, to),
  });
  return Array.isArray(data) ? data : NONE;
}
