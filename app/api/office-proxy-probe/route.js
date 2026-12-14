import { normalizeIp } from "../../operations/office-network.mjs";

export function GET(request) {
  const realIp = normalizeIp(request.headers.get("x-real-ip"));
  const forwarded = (request.headers.get("x-forwarded-for") ?? "").split(",").map(normalizeIp);
  const probeIp = "192.0.2.12";
  const officeIp = "182.48.93.72";
  return Response.json({
    realIpPresent: Boolean(realIp),
    realIpIsProbe: realIp === probeIp,
    realIpIsOffice: realIp === officeIp,
    lastForwardedIsProbe: forwarded.at(-1) === probeIp,
    lastForwardedIsOffice: forwarded.at(-1) === officeIp,
    lastForwardedValid: Boolean(forwarded.at(-1)),
  }, { headers: { "Cache-Control": "no-store" } });
}
