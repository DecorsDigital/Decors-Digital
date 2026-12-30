import { readFileSync } from "node:fs";
import { join } from "node:path";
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

export const PAYSLIP_TEMPLATE = "salary-statement-v3";
let fonts;

export function payslip(record) {
  const doc = new jsPDF({ unit: "pt", format: "letter", putOnlyUsedFonts: true });
  fonts ??= [
    readFileSync(join(process.cwd(), "app/operations/fonts/Lora-Regular.ttf"), "base64"),
    readFileSync(join(process.cwd(), "app/operations/fonts/Lora-Bold.ttf"), "base64"),
  ];
  for (const [index, style] of ["normal", "bold"].entries()) {
    const filename = "Lora-" + style + ".ttf";
    doc.addFileToVFS(filename, fonts[index]);
    doc.addFont(filename, "Lora", style);
  }

  const cash = (poisha) => (poisha / 100).toLocaleString("en-BD", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const left = 46, right = 566, width = right - left;
  const ink = [27, 37, 53], muted = [79, 94, 112], light = [240, 244, 249];
  const line = (y) => { doc.setDrawColor(219, 225, 234); doc.line(left, y, right, y); };
  const block = (y, height, color) => { doc.setFillColor(...color); doc.rect(left, y, width, height, "F"); };
  const write = (value, x, y, { size = 10, bold = false, color = ink, end = false, limit = width } = {}) => {
    doc.setFont("Lora", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(...color);
    let str = String(value ?? "").replace(/\s+/g, " ").trim();
    if (doc.getTextWidth(str) > limit) {
      doc.setFontSize(Math.max(8, size * limit / doc.getTextWidth(str)));
      if (doc.getTextWidth(str) > limit) {
        let lo = 0, hi = str.length;
        while (lo < hi) {
          const n = Math.ceil((lo + hi) / 2);
          if (doc.getTextWidth(str.slice(0, n) + "...") <= limit) lo = n; else hi = n - 1;
        }
        str = str.slice(0, lo) + "...";
      }
    }
    doc.text(str, x, y, { align: end ? "right" : "left" });
  };
  const atRight = (value, y, options) => write(value, right, y, { end: true, ...options });
  const caption = { color: muted, size: 9 };
  const strong = { bold: true, size: 11 };
  const pair = (captionText, value, x, y, max = 242) => {
    write(captionText, x, y, caption);
    write(value || "Not recorded", x, y + 17, { ...strong, limit: max });
  };

  block(0, 5, red);
  doc.addImage(invoiceLogo, "PNG", left, 44, 49, 44);
  write("Decor's Digital", 108, 53, { bold: true, size: 14 });
  write("Jannat Tower, 8B, Road 02, South Khulshi,", 108, 70, caption);
  write("Chattogram 4225, Bangladesh", 108, 84, caption);
  atRight("Salary payslip", 57, { size: 20, bold: true });
  atRight(record.invoiceNumber || record.period, 78, { ...caption, limit: 211 });
  line(107);
  pair("Employee", record.employee, left, 130, 290);
  write([record.designation, record.employeeId].filter(Boolean).join("  /  "), left, 165, { ...caption, limit: 296 });
  pair("Pay period", record.period, 363, 130, 98);
  pair("Status", record.status, 472, 130, 92);
  write("Issued: " + date(record.generatedAt || record.approvedAt || record.createdAt), 363, 165, caption);
  if (record.dueDate) write("Due: " + date(record.dueDate), 472, 165, caption);

  block(190, 34, light);
  write("Pay breakdown", left + 12, 212, strong);
  write("Amount (BDT)", right - 12, 212, { ...strong, end: true });
  const rows = [
    ["Basic pay", record.basic], ["Additional earnings", record.additions],
    ["Gross pay", record.basic + record.additions, true], ["Deductions", record.deductions],
  ];
  rows.forEach(([name, amount, bold], index) => {
    const y = 246 + index * 32;
    write(name, left + 12, y, { bold });
    write(cash(amount), right - 12, y, { end: true, bold, limit: 215 });
    line(y + 11);
  });
  block(360, 47, ink);
  const highlight = { color: [255, 255, 255], size: 14, bold: true };
  write("Net pay", left + 12, 389, highlight);
  write("BDT " + cash(record.net), right - 12, 389, { ...highlight, end: true, limit: 350 });
  const whole = Math.floor(record.net / 100);
  const fraction = record.net % 100;
  const spelled = words(whole) + " Taka" + (fraction ? " and " + words(fraction) + " Poisha" : "") + " Only";
  doc.setFont("Lora", "normal"); doc.setFontSize(10);
  doc.splitTextToSize(spelled, width).forEach((part, index) => write(part, left, 430 + index * 14));

  write("Payment details", left, 485, { size: 13, bold: true });
  line(496);
  pair("Payment reference", record.paymentReference || "Not recorded", left, 517);
  pair("Payment date", record.paidAt ? date(record.paidAt) : "Not yet paid", 322, 517);
  if (record.bank) {
    const bank = record.bank;
    pair("Account holder", bank.holder, left, 566);
    pair("Account number", bank.account, 322, 566);
    pair("Bank", bank.bankName, left, 615);
    pair("Branch", bank.branch, 322, 615);
    if (bank.routing) write("Routing number: " + bank.routing, left, 658, caption);
  }
  line(702);
  write("Please contact HR if you have a question about your pay or bank details.", left, 725, caption);
  write("This computer-generated payslip does not require a signature.", left, 743, caption);
  atRight("1 / 1", 743, caption);
  return Buffer.from(doc.output("arraybuffer"));
}
