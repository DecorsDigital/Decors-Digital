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

const hostingerHosts = ["decorsdigital.com", "cultured-magenta-boar-43.hostingersite.com"];

export function requestIp(request, onVercel = process.env.VERCEL === "1") {
  if (onVercel) return normalizeIp(request.headers.get("x-forwarded-for"));

  // Node hosting may use an internal URL even when its proxy preserves the public Host header.
  const publicHost = request.headers.get("host")?.toLowerCase().replace(/:\d+$/, "");
  const hostnames = [new URL(request.url).hostname, publicHost];
  const configuredHosts = [...hostingerHosts, process.env.OFFICE_NETWORK_HOSTINGER_HOST].filter(Boolean);
  if (!hostnames.some((hostname) => configuredHosts.includes(hostname))) {
    return null;
  }

  // Enable only on Hostinger hosts where the proxy overwrites X-Real-IP and appends the client IP.
  const realIp = normalizeIp(request.headers.get("x-real-ip"));
  const forwarded = request.headers.get("x-forwarded-for")?.split(",").at(-1);
  return realIp === normalizeIp(forwarded) ? realIp : null;
}

export function canClock(policy, ip) {
  return !policy?.enabled || Boolean(ip && policy.ips?.includes(ip));
}
