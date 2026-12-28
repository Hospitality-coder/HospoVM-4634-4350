import { useQuery } from "@tanstack/react-query";
import { orpc } from "../lib/api";
import { useAction } from "../lib/mutate";

/* Announcements */
export const useAnnouncements = () => useQuery(orpc.announcements.list.queryOptions());
export const useReaders = (id: number | null) => useQuery({ ...orpc.announcements.readers.queryOptions({ input: { id: id ?? 0 } }), enabled: !!id });
export const useMarkRead = () => useAction(orpc.announcements.markRead.mutationOptions(), [orpc.announcements.key()], false);
export const useSaveAnnouncement = () => useAction(orpc.announcements.save.mutationOptions(), [orpc.announcements.key(), orpc.dashboard.key()], false);
export const useRemoveAnnouncement = () => useAction(orpc.announcements.remove.mutationOptions(), [orpc.announcements.key()], "Removed");

/* SOPs */
export const useSopChannels = () => useQuery(orpc.sops.channels.queryOptions());
export const useSopDocs = (channelId: number | null) => useQuery({ ...orpc.sops.docs.queryOptions({ input: { channelId: channelId ?? 0 } }), enabled: !!channelId });
export const useSaveChannel = () => useAction(orpc.sops.saveChannel.mutationOptions(), [orpc.sops.key()], "Channel saved");
export const useDeleteChannel = () => useAction(orpc.sops.deleteChannel.mutationOptions(), [orpc.sops.key()], "Channel deleted");
export const useSaveDoc = () => useAction(orpc.sops.saveDoc.mutationOptions(), [orpc.sops.key()], "Procedure saved");
export const useDeleteDoc = () => useAction(orpc.sops.deleteDoc.mutationOptions(), [orpc.sops.key()], "Procedure deleted");
export const useLocateDoc = (docId: number | null) => useQuery({ ...orpc.sops.locate.queryOptions({ input: { docId: docId ?? 0 } }), enabled: !!docId, retry: false });
export const useMarkDocSeen = () => useAction(orpc.sops.markSeen.mutationOptions(), [orpc.sops.key()], false);
export const useSopAudience = (docId: number) => useQuery(orpc.sops.audience.queryOptions({ input: { docId } }));
export const useSopNotices = (docId: number) => useQuery(orpc.sops.notices.queryOptions({ input: { docId } }));
export const useNotifyDoc = () => useAction(orpc.sops.notify.mutationOptions(), [orpc.sops.key()], false);

/* Chat */
export const useChatGroups = () => useQuery(orpc.chat.groups.queryOptions({ refetchInterval: 8000 }));
export const useMessages = (groupId: number | null) =>
  useQuery({ ...orpc.chat.messages.queryOptions({ input: { groupId: groupId ?? 0 } }), enabled: !!groupId, refetchInterval: 3000 });
export const useSendMessage = () => useAction(orpc.chat.send.mutationOptions(), [orpc.chat.key()], false);
export const useSaveGroup = () => useAction(orpc.chat.saveGroup.mutationOptions(), [orpc.chat.key()], "Group saved");
export const useDeleteGroup = () => useAction(orpc.chat.deleteGroup.mutationOptions(), [orpc.chat.key()], "Group deleted");
export const useSetGroupMute = () => useAction(orpc.chat.setMute.mutationOptions(), [orpc.chat.key(), orpc.account.key()], false);
export const useGroupMembers = (groupId: number | null) =>
  useQuery({ ...orpc.chat.members.queryOptions({ input: { groupId: groupId ?? 0 } }), enabled: !!groupId });
export const useChatPeople = (enabled: boolean) => useQuery({ ...orpc.chat.people.queryOptions(), enabled });

/* Checklists */
export const useChecklistsToday = (venueId: number, date?: string) => useQuery(orpc.checklists.today.queryOptions({ input: { venueId, date } }));
export const useChecklistHistory = (venueId: number, enabled: boolean) => useQuery({ ...orpc.checklists.history.queryOptions({ input: { venueId } }), enabled });
export const useChecklistHistoryDetail = (venueId: number, id: number) => useQuery(orpc.checklists.historyDetail.queryOptions({ input: { venueId, id } }));
export const useSaveRun = () => useAction(orpc.checklists.saveRun.mutationOptions(), [orpc.checklists.key(), orpc.dashboard.key()], false);
export const useSaveChecklist = () => useAction(orpc.checklists.save.mutationOptions(), [orpc.checklists.key()], "Checklist saved");
export const useRemoveChecklist = () => useAction(orpc.checklists.remove.mutationOptions(), [orpc.checklists.key()], "Checklist deleted");

/* Events */
export const useEvents = (venueId: number | null, from: string, to: string) => useQuery(orpc.events.range.queryOptions({ input: { venueId, from, to } }));
export const useSaveEvent = () => useAction(orpc.events.save.mutationOptions(), [orpc.events.key(), orpc.dashboard.key()], "Event saved");
export const useRemoveEvent = () => useAction(orpc.events.remove.mutationOptions(), [orpc.events.key(), orpc.dashboard.key()], "Event removed");
