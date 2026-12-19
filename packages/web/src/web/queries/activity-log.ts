import { useQuery } from "@tanstack/react-query";
import { client, orpc } from "../lib/api";

export type ActivityFilters = Parameters<typeof client.activityLog.list>[0];

export function useActivityLog(input: ActivityFilters) {
  return useQuery(orpc.activityLog.list.queryOptions({ input, retry: false, gcTime: 0 }));
}
