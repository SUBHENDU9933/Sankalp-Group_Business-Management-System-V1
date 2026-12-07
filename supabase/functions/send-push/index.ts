// send-push (2026-12-03, mobile app Phase 1)
// Sends a Web Push to every phone where the notification's user turned on
// notifications in the mobile app (/m). Called only by the database trigger
// trg_push_on_notification (header x-internal-push-token). Expired phones are removed.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const URGENT = new Set(["reminder_chime", "daily_report", "admin_broadcast"]);
const mobileUrl = (link: string | null) => {
  if (!link) return "/m/alerts";
  if (/^https?:\/\//i.test(link)) return link;
  const v = link.match(/^\/(?:m\/visits\/|field-visits\?visit=)([0-9a-f-]{36})/i);
  if (v) return `/m/visits/${v[1]}`;
  const m = link.match(/^\/leads\/?(?:\?.*lead(?:_id)?=([0-9a-f-]{36}))?/i);
  if (m) return m[1] ? `/m/leads/${m[1]}` : "/m/leads";
  if (link.startsWith("/schedule")) return "/m/schedule";
  if (link.startsWith("/people/leave")) return "/m/leave";
  if (link.startsWith("/people/attendance")) return "/hr/attendance";
  if (link.startsWith("/people/payroll")) return "/hr/pay";
  if (link.startsWith("/m/") || link.startsWith("/hr")) return link;
  return "/m/alerts";
};

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  const token = req.headers.get("x-internal-push-token") || "";
  // Many reminders fire at once; the config lookup can fail under that burst, so retry before giving up.
  let cfg: { public_key?: string; private_key?: string } | null = null;
  for (let i = 0; i < 4; i++) {
    const { data, error } = await db.rpc("get_push_config", { candidate: token });
    if (!error) { cfg = data; break; }
    console.error("get_push_config failed", i, error.message);
    await new Promise((r) => setTimeout(r, 400 * (i + 1)));
  }
  if (!cfg?.private_key) return json({ error: "unauthorized" }, 401);

  let body: { notification_id?: string } = {};
  try { body = await req.json(); } catch (_) { /* empty */ }
  if (!body.notification_id) return json({ error: "notification_id required" }, 400);

  const { data: n } = await db.from("notifications").select("id,user_id,type,title,body,link,read").eq("id", body.notification_id).maybeSingle();
  if (!n) return json({ skipped: "not found" });

  const { data: subs } = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", n.user_id);
  if (!subs?.length) return json({ sent: 0 });

  webpush.setVapidDetails("mailto:info.subhendu@gmail.com", cfg.public_key, cfg.private_key);
  const payload = JSON.stringify({
    id: n.id,
    tag: n.id,
    title: n.title || "Sankalp BMS",
    body: String(n.body || "").slice(0, 300),
    url: mobileUrl(n.link),
    urgent: URGENT.has(n.type),
  });

  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 12, urgency: URGENT.has(n.type) ? "high" : "normal" });
      sent += 1;
      await db.from("push_subscriptions").update({ last_used_at: new Date().toISOString(), last_error: null }).eq("id", s.id);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("id", s.id);
      else await db.from("push_subscriptions").update({ last_error: `${code || ""} ${String((e as Error).message || e)}`.slice(0, 300) }).eq("id", s.id);
    }
  }));
  return json({ sent, total: subs.length });
});
