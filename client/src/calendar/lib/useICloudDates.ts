import { useQuery } from "@tanstack/react-query";
import type { ICloudDate } from "../../../../shared/src/calendar/icloudTypes.ts";
import { ICLOUD_DATES_KEY, icloudApi } from "./icloudApi.ts";

const NONE: ICloudDate[] = [];

/**
 * The dates of iCloud that OrgMe only shows, from `from` to `to`, with the
 * state of the read. The server reads its copy and does not call iCloud.
 * Without an answer the list is empty, so the page around it still works, and
 * the page says when the read failed.
 */
export function useICloudDates(from: string, to: string) {
  const { data, isError, refetch } = useQuery({
    queryKey: [...ICLOUD_DATES_KEY, from, to],
    queryFn: async () => {
      const dates = await icloudApi.dates(from, to);
      if (!Array.isArray(dates)) throw new Error("no list of dates");
      return dates;
    },
    meta: { errorHandledLocally: true },
  });
  return {
    dates: data ?? NONE,
    /** False until the dates arrived. Then no text says "nothing" too early. */
    arrived: data !== undefined,
    failed: isError,
    refetch,
  };
}
