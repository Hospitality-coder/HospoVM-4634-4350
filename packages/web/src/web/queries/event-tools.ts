import { useMutation, useQuery } from "@tanstack/react-query";
import { orpc } from "../lib/api";
import { useAction } from "@/lib/mutate";

export const usePreviewEventImport = () => useMutation(orpc.eventImport.previewImport.mutationOptions());
export const useSaveEventImport = () => useAction(orpc.eventImport.saveImport.mutationOptions(), [orpc.events.key(), orpc.dashboard.key()], false);
export const useEventImportScan = (jobId: string | null) => useQuery({
  ...orpc.eventImport.importStatus.queryOptions({ input: { jobId: jobId ?? "" } }),
  enabled: !!jobId, retry: false, refetchOnWindowFocus: false, gcTime: 0,
  refetchInterval: (q) => !q.state.error && (!q.state.data || q.state.data.status === "reading") ? 1800 : false,
});
export const useRunsheets = (eventId: number | null) => useQuery({
  ...orpc.eventRunsheet.list.queryOptions({ input: { eventId: eventId ?? 0 } }),
  enabled: !!eventId, staleTime: 0, gcTime: 0, refetchOnWindowFocus: "always",
});
export const usePresignRunsheet = () => useMutation(orpc.eventRunsheet.presign.mutationOptions());
export const useAttachRunsheet = () => useAction(orpc.eventRunsheet.attach.mutationOptions(), [orpc.eventRunsheet.list.key()], false);
export const useOpenRunsheet = () => useMutation(orpc.eventRunsheet.open.mutationOptions());
export const useRemoveRunsheet = () => useAction(orpc.eventRunsheet.remove.mutationOptions(), [orpc.eventRunsheet.list.key()], "Runsheet removed");
export const useRunsheetStaff = (venueId: number) => useQuery({ ...orpc.eventRunsheet.staff.queryOptions({ input: { venueId } }), enabled: venueId > 0 });
export const useSetRunsheetAccess = () => useAction(orpc.eventRunsheet.setAccess.mutationOptions(), [orpc.eventRunsheet.staff.key(), orpc.eventRunsheet.list.key()], "Runsheet access updated");
