import { useQuery } from "@tanstack/react-query";
import { orpc } from "../lib/api";
import { useAction } from "../lib/mutate";

const keys = [orpc.roster.key(), orpc.dashboard.key()];
export const useRosterWeek = (venueId: number, weekStart: string) => useQuery(orpc.roster.week.queryOptions({ input: { venueId, weekStart } }));
export const useArrangeLane = () => useAction(orpc.roster.arrangeLane.mutationOptions(), [orpc.roster.week.key()], false);
export const useMyShifts = () => useQuery(orpc.roster.mine.queryOptions());
export const useCreateShift = () => useAction(orpc.roster.create.mutationOptions(), keys, "Shift added");
export const useUpdateShift = () => useAction(orpc.roster.update.mutationOptions(), keys, "Shift updated");
export const useRemoveShift = () => useAction(orpc.roster.remove.mutationOptions(), keys, "Shift removed");
export const usePublishWeek = () => useAction(orpc.roster.publish.mutationOptions(), keys, "Roster published");
export const useCopyWeek = () => useAction(orpc.roster.copyPrevious.mutationOptions(), keys, "Copied last week");
export const useImportTemplate = () => useAction(orpc.roster.importTemplate.mutationOptions(), [], false);
export const useImportParse = () => useAction(orpc.roster.importParse.mutationOptions(), [], false);
export const useImportApply = () => useAction(orpc.roster.importApply.mutationOptions(), [...keys, orpc.staff.key(), orpc.adminUsers.key()], false);
export const useImportScanStatus = (jobId: string | null) => useQuery({
  ...orpc.roster.importScanStatus.queryOptions({ input: { jobId: jobId ?? "" } }),
  enabled: !!jobId,
  retry: false,
  refetchInterval: (q) => !q.state.error && (!q.state.data || q.state.data.status === "reading") ? 1800 : false,
});
export const usePostedRosterPdfs = (venueId: number, weekStart: string) => useQuery({ ...orpc.roster.postedPdfs.queryOptions({ input: { venueId, weekStart } }), enabled: venueId > 0 });
export const usePostRosterPdf = () => useAction(orpc.roster.postPdf.mutationOptions(), [orpc.roster.postedPdfs.key()], "Roster PDF posted");
