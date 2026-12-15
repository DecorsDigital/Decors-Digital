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

export const PAYSLIP_TEMPLATE = "invoice-reference-v2";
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
  const left = 51.36;
  const right = 538.42;
  const billingEdge = 507;
  const tableAmount = 508;
  const black = [0, 0, 0];
  const gray = [66, 66, 66];
  const white = [255, 255, 255];
  function write(value, x, y, { size = 7.08, bold = false, color = black, align = "left", width } = {}) {
    doc.setFont("Lora", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const string = String(value ?? "");
    const measured = doc.getTextWidth(string);
    if (width && measured > width) doc.setFontSize(size * width / measured);
    doc.text(string, x, y, { align });
  }
  const rightText = (value, y, options) => write(value, billingEdge, y, { align: "right", width: 287, ...options });
  const amount = (value, y, bold = false) => write(cash(value) + (bold ? "Tk" : ""), tableAmount, y,
    { align: "right", size: bold ? 7.44 : 6.36, bold, width: 52 });
  const redHeader = (y, height, textY, labels) => {
    doc.setFillColor(...red);
    doc.rect(left, y, right - left, height, "F");
    for (const [label, x] of labels) write(label, x, textY, { bold: true, color: white });
  };

  doc.addImage(invoiceLogo, "PNG", 51.725, 60.58, 62.611, 55.537);
  write("Decor's Digital", 60.12, 134.18, { bold: true });
  write("Jannat Tower, 8B, Road 02, South Khulshi,", 60.12, 146.90, { color: gray });
  write("Chattogram, Bangladesh", 60.12, 159.62, { color: gray });
  write("4225", 60.12, 172.34, { color: gray });

  rightText("SALARY INVOICE", 69.84, { size: 12.48, bold: true, color: red });
  rightText(record.invoiceNumber ? "# " + record.invoiceNumber : "", 85.34, { bold: true, color: gray });
  rightText(record.status === "Paid" ? "PAID" : "DUE", 98.06, { bold: true, color: [255, 0, 0] });
  rightText("Bill To: " + record.employee, 110.78, { bold: true });
  rightText([record.designation, record.employeeId].filter(Boolean).join(" · "), 123.50, { bold: true, color: gray });
  rightText("Payroll Period: " + record.period, 136.22, { color: gray });
  rightText("Invoice Date: " + date(record.generatedAt || record.approvedAt || record.createdAt), 161.66);
  if (record.dueDate) rightText("Due Date: " + date(record.dueDate), 174.38);

  redHeader(247.85, 16.08, 256.85, [
    ["#", 69.744], ["Item", 167.66], ["Qty", 292.49], ["Rate", 366.19], ["VAT", 428.47], ["Amount", 476.02],
  ]);
  const items = [["Basic salary", record.basic], ["Additional earnings", record.additions]].filter(([, value], index) => index === 0 || value > 0);
  items.forEach(([label, value], index) => {
    const y = 271.97 + 10.15 * index;
    write(index + 1, 73, y, { align: "center", size: 6.36 });
    write(label, 96.14, y, { size: 6.36 });
    write("1", 298, y, { align: "center", size: 6.36 });
    write(cash(value), 385, y, { align: "right", size: 6.36, width: 55 });
    write("-", 433, y, { align: "center", size: 6.36 });
    amount(value, y);
  });

  doc.setFillColor(217, 217, 217);
  doc.rect(left, 296.69, 410.02, 41.52, "F");
  for (const [label, value, y] of [
    ["Sub Total", record.basic + record.additions, 305.69],
    ["Total Payable Amount", record.net, 319.49],
    ["Deductions", record.deductions, 333.29],
  ]) {
    write(label, 459.8, y, { bold: true, align: "right" });
    amount(value, y, true);
  }
  const whole = Math.floor(record.net / 100);
  const fraction = record.net % 100;
  write("With Words: " + words(whole) + " Taka" + (fraction ? " and " + words(fraction) + " Poisha" : "") + " Only",
    294.6, 359.81, { bold: true, align: "center", color: red, width: 460 });

  write("Transactions:", 52.56, 386.33, { bold: true });
  redHeader(396.41, 13.92, 405.29, [
    ["Payment #", 54.12], ["Payment Mode", 225.89], ["Date", 426.79], ["Amount", 476.38],
  ]);
  write(record.paymentReference || "-", 54.12, 422.47, { width: 39 });
  if (record.paidAt) write(date(record.paidAt), 434, 447.91, { align: "center", width: 46 });
  amount(record.net, 447.91, true);
  const bank = record.bank;
  if (bank) {
    [
      ["Bank Name: " + bank.bankName, true],
      ["A/C Number: " + bank.account, true],
      ["Branch name: " + bank.branch, false],
      ["Name: " + bank.holder, false],
      ...(bank.routing ? [["Routing Number: " + bank.routing, true]] : []),
    ].forEach(([label, bold], index) => write(label, 96.144, 422.47 + index * 12.72, { bold, width: 305 }));
  }

  write("Terms & Conditions:", 52.56, 490.39);
  write("i. This document records the approved payroll for the period shown.", 52.56, 503.11);
  write("ii. Payment is made to the employee bank account shown above.", 52.56, 515.83);
  write("Please contact HR for help with payroll or bank details.", 52.56, 556.75);
  write("This is a computer generated e-payroll statement and require no signature", 52.56, 582.22);
  return Buffer.from(doc.output("arraybuffer"));
}
