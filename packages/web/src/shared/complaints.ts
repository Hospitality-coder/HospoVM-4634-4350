export const COMPLAINT_STATUSES = ["new", "replied", "waiting", "resolved"] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];

export const COMPLAINT_LABEL: Record<ComplaintStatus, string> = {
  new: "Customer complaint",
  replied: "Has replied",
  waiting: "Haven’t heard back",
  resolved: "Solution with response",
};
export const COMPLAINT_TONE = { new: "red", replied: "mute", waiting: "gold", resolved: "jade" } as const;
