import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export type ApprovalFields = readonly (readonly [label: string, value: string])[];

export async function leaveApprovalPdf(id: number, fields: ApprovalFields) {
  const pdf = await PDFDocument.create();
  pdf.setTitle("Approved leave details");
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.08, 0.07, 0.06);
  const muted = rgb(0.37, 0.32, 0.28);
  page.drawText("ORIENTAL TEAHOUSE GROUP", { x: 44, y: 786, size: 11, font: bold, color: muted });
  page.drawText("Approved leave details", { x: 44, y: 746, size: 26, font: bold, color: ink });
  page.drawLine({ start: { x: 44, y: 728 }, end: { x: 551, y: 728 }, color: rgb(0.72, 0.57, 0.29), thickness: 1 });

  for (const [i, [label, rawValue]] of fields.entries()) {
    const y = 689 - 53 * i;
    const value = rawValue.replace(/\s+/g, " ").trim() || "Not recorded";
    page.drawText(label, { x: 44, y, size: 10, font: bold, color: muted });
    let width: number;
    try {
      width = font.widthOfTextAtSize(value, 14);
    } catch {
      // Standard PDF fonts can't render all staff names. Preserve those glyphs using the device font.
      const canvas = document.createElement("canvas");
      canvas.width = 1014;
      canvas.height = 42;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Could not render PDF text");
      ctx.fillStyle = "#15110e";
      ctx.font = "28px sans-serif";
      ctx.textBaseline = "middle";
      ctx.fillText(value, 0, 21, canvas.width);
      const image = await pdf.embedPng(canvas.toDataURL("image/png"));
      page.drawImage(image, { x: 44, y: y - 26, width: 507, height: 21 });
      continue;
    }
    page.drawText(value, { x: 44, y: y - 20, size: Math.min(14, 14 * 507 / Math.max(width, 1)), font, color: ink });
  }
  const bytes = await pdf.save();
  return new File([new Uint8Array(bytes)], `approved-leave-${id}.pdf`, { type: "application/pdf" });
}