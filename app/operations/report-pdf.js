import { jsPDF } from "jspdf";

export function reportPdf(title, subtitle, columns, rows) {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  const width = (pageWidth - margin * 2) / columns.length;
  let y;
  function header() {
    doc.setFont("helvetica", "bold").setFontSize(21).setTextColor(29, 34, 52);
    doc.text(title, margin, 52);
    doc.setFont("helvetica", "normal").setFontSize(10);
    doc.text(subtitle, margin, 73);
    doc.setFillColor(238, 236, 249).rect(margin, 89, pageWidth - margin * 2, 24, "F");
    doc.setFont("helvetica", "bold");
    columns.forEach((column, index) => doc.text(column, margin + index * width + 5, 105));
    doc.setFont("helvetica", "normal");
    y = 127;
  }
  header();
  for (const row of rows.length ? rows : [["No records for this period."]]) {
    const cells = row.map((value) => doc.splitTextToSize(String(value ?? ""), width - 10).slice(0, 4));
    const height = Math.max(...cells.map((lines) => lines.length), 1) * 12 + 9;
    if (y + height > pageHeight - margin) { doc.addPage(); header(); }
    cells.forEach((lines, index) => doc.text(lines, margin + index * width + 5, y));
    y += height;
  }
  for (let page = 1; page <= doc.getNumberOfPages(); page += 1) {
    doc.setPage(page).setFontSize(9).text("Decor's OS  |  " + page + " / " + doc.getNumberOfPages(), margin, pageHeight - 20);
  }
  return Buffer.from(doc.output("arraybuffer"));
}
