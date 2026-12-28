// Return text and validated links separately. The view renders React nodes, never HTML.
export function linkParts(value) {
  const text = String(value || "");
  const parts = [];
  let last = 0;
  const candidate = /(?<![\p{L}\d_@/])(?:https?:\/\/|www\.)[^\s<>"\u0000-\u001f\u007f]+/giu;
  for (const match of text.matchAll(candidate)) {
    const raw = match[0].replace(/[.,!?;:'’”।…]+$/u, "");
    let label = raw;
    // Preserve balanced brackets in paths such as Wikipedia article titles.
    for (const [left, right] of [["(", ")"], ["[", "]"], ["{", "}"]]) {
      let extra = label.split(right).length - label.split(left).length;
      while (extra-- > 0 && label.endsWith(right)) label = label.slice(0, -1);
    }
    if (/[\u202a-\u202e\u2066-\u2069\\]/u.test(label) || /^https?:\/\/[/]/i.test(label)) continue;
    let url;
    try { url = new URL(/^www\./i.test(label) ? "https://" + label : label); } catch { continue; }
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || !url.hostname || url.hostname === "www.") continue;
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ text: label, href: url.href });
    last = match.index + label.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
