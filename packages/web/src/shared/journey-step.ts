export const JOURNEY_FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/heic", "image/heif", "application/pdf", "video/mp4", "video/webm", "video/quicktime"] as const;
export type JourneyFileType = typeof JOURNEY_FILE_TYPES[number];
export const journeyFileKind = (type: JourneyFileType) => type.startsWith("video/") ? "Video" : type === "application/pdf" ? "PDF" : "Photo";
export const journeyFileLimit = (type: JourneyFileType) => (journeyFileKind(type) === "Video" ? 100 : 20) * 1024 ** 2;
export const isJourneyFileType = (type: string): type is JourneyFileType => (JOURNEY_FILE_TYPES as readonly string[]).includes(type);

export type JourneyFile = { kind: "file"; id: string; label: string; filename: string; contentType: JourneyFileType; bytes: number; purpose?: "step-video" };
export type JourneyLink = { label: string; url: string };
export type JourneyResource = JourneyLink | JourneyFile;
export type JourneyQuestion = { q: string; options: string[]; answer?: number; answers?: number[] };
export function correctJourneyAnswers(q: JourneyQuestion) {
  return q.answers ?? (q.answer === undefined ? [] : [q.answer]);
}
export function matchesJourneyAnswer(q: JourneyQuestion, selected: number | number[] | undefined) {
  const correct = correctJourneyAnswers(q);
  const choices = typeof selected === "number" ? [selected] : selected ?? [];
  return correct.length > 0 && choices.length === correct.length && new Set(choices).size === choices.length && choices.every((i) => correct.includes(i));
}
export function isJourneyLinkUrl(raw: string) {
  try { return ["http:", "https:"].includes(new URL(raw).protocol); } catch { return false; }
}
