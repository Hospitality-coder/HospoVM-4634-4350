import { useQuery } from "@tanstack/react-query";
import { orpc } from "../lib/api";
import { useAction } from "../lib/mutate";

const keys = [orpc.complaints.key(), orpc.dashboard.key()];
export const useComplaints = (venueId: number | null) => useQuery(orpc.complaints.list.queryOptions({ input: { venueId } }));
export const useComplaint = (id: number) => useQuery(orpc.complaints.detail.queryOptions({ input: { id } }));
export const useCreateComplaint = () => useAction(orpc.complaints.create.mutationOptions(), keys, "Complaint added");
export const useUpdateComplaint = () => useAction(orpc.complaints.update.mutationOptions(), keys, "Complaint updated");
