import { jsPDF } from "jspdf";

export function payslip(record) {
  const doc = new jsPDF();
  const amount = (minor) => "BDT " + (minor / 100).toFixed(2);
  doc.setFillColor(31, 40, 67);
  doc.rect(0, 0, 210, 48, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(21);
  doc.text("Decors Digital", 19, 21);
  doc.setFontSize(12);
  doc.text("Payslip invoice / " + record.period, 19, 33);
  if (record.invoiceNumber) doc.text(record.invoiceNumber, 19, 41);
  doc.setTextColor(31, 40, 67);
  doc.text(doc.splitTextToSize(record.employee + " / " + record.designation, 172), 19, 64);
  const rows = [
    ["Basic salary", record.basic],
    ["Additional earnings", record.additions],
    ["Gross earnings", record.basic + record.additions],
    ["Deductions", record.deductions],
    ["Net payable", record.net],
  ];
  rows.forEach(([label, value], index) => {
    const y = 94 + index * 13;
    doc.text(label, 19, y);
    doc.text(amount(value), 191, y, { align: "right" });
    doc.setDrawColor(220, 224, 232);
    doc.line(19, y + 5, 191, y + 5);
  });
  doc.text("Status: " + record.status, 19, 171);
  return Buffer.from(doc.output("arraybuffer"));
}
