// One notification link, opened the right way on desktop and on the phone apps.
const VISIT = /^\/(?:m\/visits\/|field-visits\?visit=)([0-9a-f-]{36})/i;

export const isExternal = (link) => /^https?:\/\//i.test(String(link || ""));

export function desktopLink(link) {
  if (!link) return null;
  const v = String(link).match(VISIT);
  if (v) return `/field-visits?visit=${v[1]}`;
  if (String(link).startsWith("/hr/attendance")) return "/people/leave";
  if (String(link).startsWith("/hr/pay")) return "/people/payroll";
  return link;
}

export function phoneLink(link) {
  if (!link) return null;
  const s = String(link);
  if (isExternal(s)) return s;
  const v = s.match(VISIT);
  if (v) return `/m/visits/${v[1]}`;
  const m = s.match(/^\/leads\/?(?:\?.*lead(?:_id)?=([0-9a-f-]{36}))?/i);
  if (m) return m[1] ? `/m/leads/${m[1]}` : "/m/leads";
  if (s.startsWith("/schedule")) return "/m/schedule";
  if (s.startsWith("/people/leave")) return "/m/leave";
  if (s.startsWith("/people/attendance")) return "/hr/attendance";
  if (s.startsWith("/people/payroll")) return "/hr/pay";
  if (s.startsWith("/m/") || s.startsWith("/hr")) return s;
  return null;
}
