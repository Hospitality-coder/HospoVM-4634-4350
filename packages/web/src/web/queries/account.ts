import { useQuery } from "@tanstack/react-query";
import { orpc } from "../lib/api";
import { useAction } from "../lib/mutate";

export const useAccount = () => useQuery(orpc.account.get.queryOptions());
export const useRemoveDevice = () => useAction(orpc.account.removeDevice.mutationOptions(), [orpc.account.key(), orpc.push.key()], "Device disconnected");
