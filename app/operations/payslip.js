import { jsPDF } from "jspdf";
import { invoiceLogo } from "./invoice-logo.mjs";

const red = [192, 0, 0];
const digits = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
  "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function words(number) {
  for (const [size, title] of [[10000000, "Crore"], [100000, "Lakh"], [1000, "Thousand"], [100, "Hundred"]]) {
    if (number >= size) return words(Math.floor(number / size)) + " " + title + (number % size ? " " + words(number % size) : "");
  }
  return number < 20 ? digits[number] : tens[Math.floor(number / 10)] + (number % 10 ? " " + digits[number % 10] : "");
}

function date(value) {
  return value ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Dhaka" }).format(new Date(value)) : "";
}

export function payslip(record) {
  const doc = new jsPDF();
  const left = 15;
  const right = 195;
  const cash = (poisha) => (poisha / 100).toLocaleString("en-BD", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const text = (value, x, y, size = 10, bold = false, options) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.text(String(value ?? ""), x, y, options);
  };
  const bar = (columns, y) => {
    doc.setFillColor(...red);
    doc.rect(left, y - 5, right - left, 8, "F");
    doc.setTextColor(255, 255, 255);
    columns.forEach(([label, x, align]) => text(label, x, y, 9, true, { align }));
    doc.setTextColor(25, 29, 37);
  };
  const rule = (y) => {
    doc.setDrawColor(218, 220, 224);
    doc.line(left, y, right, y);
  };

  doc.setTextColor(25, 29, 37);
  doc.addImage(invoiceLogo, "PNG", left, 15, 15, 15);
  text("Decor's Digital", left + 18, 25, 21, true);
  text("Jannat Tower, 8B, Road 02, South Khulshi", left, 33, 9);
  text("Chattogram, Bangladesh 4225", left, 38, 9);
  text("PAYROLL INVOICE", right, 24, 19, true, { align: "right" });
  text(record.invoiceNumber || "", right, 31, 9, true, { align: "right" });
  text(record.status, right, 37, 9, false, { align: "right" });
  text("Bill To", left, 53, 9, true);
  const billTo = doc.splitTextToSize(record.employee + (record.designation ? " / " + record.designation : ""), 95);
  doc.setFontSize(11);
  doc.text(billTo, left, 59);
  text("Payroll period  " + record.period, right, 53, 9, false, { align: "right" });
  text("Invoice date  " + date(record.generatedAt || record.approvedAt || record.createdAt), right, 59, 9, false, { align: "right" });
  if (record.dueDate) text("Due date  " + date(record.dueDate), right, 65, 9, false, { align: "right" });

  const base = Math.max(78, 63 + billTo.length * 5);
  bar([["#", 18], ["Item", 29], ["Qty", 122, "right"], ["Rate", 148, "right"], ["VAT", 168, "right"], ["Amount", 192, "right"]], base);
  const items = [["Basic salary", record.basic], ["Additional earnings", record.additions], ["Deductions", -record.deductions]];
  const amount = (value, x, y) => text(cash(value), x, y, 9, false, { align: "right" });
  items.forEach(([label, value], index) => {
    const y = base + 10 + index * 9;
    text(index + 1, 18, y, 9);
    text(label, 29, y, 9);
    text("1", 122, y, 9, false, { align: "right" });
    amount(value, 148, y);
    text("—", 168, y, 9, false, { align: "right" });
    amount(value, 192, y);
    rule(y + 3);
  });
  const subtotal = base + 38;
  text("Sub Total (gross earnings)", left, subtotal, 9);
  amount(record.basic + record.additions, 192, subtotal);
  text("Total Payable Amount (BDT)", left, subtotal + 9, 11, true);
  text(cash(record.net), 192, subtotal + 9, 11, true, { align: "right" });
  const whole = Math.floor(record.net / 100);
  const fraction = record.net % 100;
  text("With Words: " + words(whole) + " Taka" + (fraction ? " and " + words(fraction) + " Poisha" : "") + " Only", left, subtotal + 18, 9, false, { maxWidth: 175 });

  const payment = subtotal + 39;
  text("Transactions", left, payment - 10, 11, true);
  bar([["Payment #", 18], ["Payment Mode", 45], ["Date", 142], ["Amount", 192, "right"]], payment);
  text(record.paymentReference || "—", 18, payment + 11, 8, false, { maxWidth: 23 });
  const bank = record.bank;
  if (bank) {
    const lines = ["Bank transfer", "Bank Name: " + bank.bankName, "A/C Number: " + bank.account,
      "Branch Name: " + bank.branch, "Name: " + bank.holder, ...(bank.routing ? ["Routing Number: " + bank.routing] : [])];
    let lineY = payment + 11;
    const columns = lines.map((line) => doc.splitTextToSize(line, 91));
    columns.forEach((lines) => { text(lines.join("\n"), 45, lineY, 8.5); lineY += 4.4 * lines.length; });
    text(record.paidAt ? date(record.paidAt) : "—", 142, payment + 11, 8);
    amount(record.net, 192, payment + 11);
    rule(lineY + 4);
    text("Terms & Conditions", left, lineY + 13, 9, true);
    text("Payment is subject to the approved payroll record for the period shown.", left, lineY + 19, 8);
    text("Authorized Signature", left, lineY + 34, 9, true);
  }
  return Buffer.from(doc.output("arraybuffer"));
}
