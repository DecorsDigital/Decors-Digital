import { isIP } from "node:net";

export function normalizeIp(value) {
  if (typeof value !== "string") return null;
  const ip = value.trim();
  const version = isIP(ip);
  if (version === 4) return ip;
  if (version !== 6 || ip.includes("%")) return null;
  const normalized = new URL("http://[" + ip + "]").hostname.slice(1, -1);
  const mapped = /^::ffff:([\da-f]+):([\da-f]+)$/.exec(normalized);
  if (!mapped) return normalized;
  const [high, low] = mapped.slice(1).map((segment) => parseInt(segment, 16));
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

export function requestIp(request, onVercel = process.env.VERCEL === "1") {
  return onVercel ? normalizeIp(request.headers.get("x-forwarded-for")) : null;
}

export function canClock(policy, ip) {
  return !policy?.enabled || Boolean(ip && policy.ips?.includes(ip));
}
