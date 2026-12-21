// Only inert browser-renderable types are ever returned inline. File names are not trusted.
export function attachmentPreviewType(name, bytes) {
  const ext = String(name || "").split(".").pop().toLowerCase();
  const signature = (...values) => values.every((value, index) => bytes[index] === value);
  const ascii = (offset, text) => [...text].every((char, index) => bytes[offset + index] === char.charCodeAt(0));
  if (ext === "png" && signature(137, 80, 78, 71, 13, 10, 26, 10)) return "image/png";
  if (["jpg", "jpeg"].includes(ext) && signature(255, 216, 255)) return "image/jpeg";
  if (ext === "webp" && ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";
  if (ext === "pdf" && ascii(0, "%PDF-")) return "application/pdf";
  if (["txt", "csv"].includes(ext)) {
    try {
      if (!new TextDecoder("utf-8", { fatal: true }).decode(bytes).includes("\0")) return "text/plain; charset=utf-8";
    } catch {}
  }
  return null;
}
