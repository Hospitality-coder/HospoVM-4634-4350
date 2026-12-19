import { useEffect, useState } from "react";
import { Download, Mail, Share } from "lucide-react";
import { Button } from "@/components/ui/kit";
import { emailDraftHref } from "@/lib/email-draft";
import { shortDate } from "@/lib/format";
import type { LeaveItem } from "@/lib/leave-ui";

const subject = "Approved leave details";
const draft = emailDraftHref(subject, "Hi,\n\nPlease find the approved leave details attached for your records.\n\nThanks");
function canShare(file: File | null) {
  try {
    return !!(file && navigator.share && navigator.canShare?.({ files: [file] }));
  } catch {
    return false;
  }
}

export function LeaveEmail({ item, venue }: { item: LeaveItem; venue: string }) {
  const { id, name, typeLabel, startDate, endDate, decidedBy, decidedAt } = item;
  const [result, setResult] = useState<{ file: File; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let url: string | undefined;
    setResult(null);
    setFailed(false);
    void import("@/lib/leave-approval-pdf").then(({ leaveApprovalPdf }) => leaveApprovalPdf(id, [
      ["Request", `#${id}`],
      ["Staff member", name],
      ["Venue", venue],
      ["Leave type", typeLabel],
      ["Starts", shortDate(startDate)],
      ["Ends (inclusive)", shortDate(endDate)],
      ["Status", "Approved"],
      ...(decidedBy ? [["Approved by", decidedBy] as const] : []),
      ...(decidedAt ? [["Approval date", shortDate(decidedAt)] as const] : []),
    ])).then((file) => {
      if (cancelled) return;
      url = URL.createObjectURL(file);
      setResult({ file, url });
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, name, venue, typeLabel, startDate, endDate, decidedBy, decidedAt]);

  const share = async () => {
    if (!result || sharing) return;
    setShareFailed(false);
    setSharing(true);
    try {
      // Call directly from the click, before awaiting anything, to retain device user activation.
      await navigator.share({ files: [result.file], title: subject });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setShareFailed(true);
    } finally {
      setSharing(false);
    }
  };

  const shareAvailable = canShare(result?.file ?? null);

  return (
    <div className="space-y-2 rounded-[12px] border border-line bg-paper/50 p-3" aria-label="Email attachment options">
      <p className="font-medium">Send to a department</p>
      <p className="text-[12px] text-mute">Enter the department’s address in To and choose a configured From account in your email app. Nothing is sent automatically.</p>
      {failed && <p role="alert" className="text-[12px] text-cinnabar">Couldn’t prepare the PDF. Close these options and try again.</p>}
      {!result && !failed && <output className="block text-[12px] text-mute">Preparing PDF…</output>}
      {result && (
        <>
          {shareAvailable && <Button size="sm" variant="secondary" icon={<Share className="size-4" />} loading={sharing} onClick={() => void share()}>Share PDF to email</Button>}
          {shareFailed && <p role="alert" className="text-[12px] text-cinnabar">Couldn’t share the PDF. Use the download and draft options below.</p>}
          <p className="text-[12px] text-mute">{shareAvailable && "If your email app isn’t in the share menu: "}Download the PDF, open a draft and attach the downloaded file.</p>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            <a className="inline-flex items-center gap-1.5 font-medium text-ink underline" href={result.url} download={result.file.name}><Download className="size-4" /> Download PDF</a>
            <a className="inline-flex items-center gap-1.5 font-medium text-ink underline" href={draft}><Mail className="size-4" /> Open email draft</a>
          </div>
        </>
      )}
    </div>
  );
}