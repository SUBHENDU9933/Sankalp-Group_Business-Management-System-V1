// audit-archive (2026-12-03, agreed with Subhendu)
// Keeps the last 3 months of audit_log in the database. Every older month is exported as one CSV
// to Google Drive "SANKALP BMS / AUDIT LOG / <year> / <YYYY-MM>.csv", checked, and only then removed
// from the database. Each archived month is recorded in public.audit_archives.
// Called by: pg_cron (monthly, header x-internal-cron-token) or an Admin ("Archive now").
// Body (optional): { "dry_run": true } → only reports what would be archived;
//                 { "month": "2026-07" } → archive just that (old enough) month.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-internal-cron-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const KEEP_MONTHS = 3;
const COLUMNS = ["created_at", "action", "entity_type", "entity_id", "entity_label", "actor_name", "actor_email", "actor_role", "actor_id", "id", "changes"];

// ---- Google token helpers (same scheme as google-drive-storage-v2) ----
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const bytes = (s: string) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const key = async () => {
  const raw = Deno.env.get("GOOGLE_OAUTH_ENCRYPTION_KEY");
  if (!raw) throw new Error("GOOGLE_OAUTH_ENCRYPTION_KEY is not configured");
  let b: Uint8Array;
  try { b = bytes(raw); } catch { b = new TextEncoder().encode(raw); }
  if (b.length !== 32) throw new Error("GOOGLE_OAUTH_ENCRYPTION_KEY must decode to exactly 32 bytes");
  return crypto.subtle.importKey("raw", b, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
};
const decrypt = async (value: string) => {
  const [iv, data] = value.split(".");
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(iv) }, await key(), bytes(data));
  return new TextDecoder().decode(plain);
};
const encrypt = async (value: string) => {
  const iv = new Uint8Array(12); crypto.getRandomValues(iv);
  return b64(iv) + "." + b64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), new TextEncoder().encode(value))));
};

async function driveToken(db: any): Promise<{ token: string; rootId: string }> {
  const { data: c, error } = await db.from("google_drive_connections").select("*").maybeSingle();
  if (error) throw new Error(error.message);
  if (!c || c.status !== "connected") throw new Error("Google Drive is not connected");
  if (!c.root_folder_id) throw new Error("Google Drive root folder is not configured");
  let token = await decrypt(c.access_token_encrypted);
  const probe = await fetch("https://www.googleapis.com/drive/v3/about?fields=user", { headers: { Authorization: "Bearer " + token } });
  if (probe.status === 401) {
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: Deno.env.get("GOOGLE_OAUTH_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_OAUTH_CLIENT_SECRET")!,
        refresh_token: await decrypt(c.refresh_token_encrypted), grant_type: "refresh_token",
      }),
    });
    const t = await r.json();
    if (!r.ok) throw new Error(t?.error_description || "Google token refresh failed");
    token = t.access_token;
    await db.from("google_drive_connections").update({
      access_token_encrypted: await encrypt(token),
      token_expires_at: new Date(Date.now() + Number(t.expires_in || 3600) * 1000).toISOString(),
      status: "connected", last_error: null, updated_at: new Date().toISOString(),
    }).eq("id", c.id);
  }
  return { token, rootId: c.root_folder_id };
}

async function drive(path: string, token: string, init: RequestInit = {}) {
  const r = await fetch("https://www.googleapis.com/drive/v3" + path, {
    ...init, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error?.message || "Google Drive request failed (" + r.status + ")");
  return d;
}
const esc = (v: string) => v.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
async function folder(token: string, parent: string, name: string) {
  const q = "name='" + esc(name) + "' and mimeType='application/vnd.google-apps.folder' and trashed=false and '" + esc(parent) + "' in parents";
  const f = await drive("/files?q=" + encodeURIComponent(q) + "&fields=files(id)&pageSize=5", token);
  if (f.files?.[0]?.id) return f.files[0].id as string;
  const c = await drive("/files?fields=id", token, { method: "POST", body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", parents: [parent] }) });
  return c.id as string;
}

// Upload a new file <name> into <parent>. Never overwrites: if the name is taken, a suffix is added.
async function uploadCsv(token: string, parent: string, name: string, csv: Uint8Array) {
  let finalName = name;
  for (let n = 2; ; n++) {
    const q = "name='" + esc(finalName) + "' and trashed=false and '" + esc(parent) + "' in parents";
    const existing = await drive("/files?q=" + encodeURIComponent(q) + "&fields=files(id)&pageSize=1", token);
    if (!existing.files?.length) break;
    finalName = name.replace(/\.csv$/, "") + " (" + n + ").csv";
  }
  const boundary = "sankalp" + crypto.randomUUID();
  const meta = { name: finalName, parents: [parent], mimeType: "text/csv" };
  const head = new TextEncoder().encode(
    "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(meta) +
    "\r\n--" + boundary + "\r\nContent-Type: text/csv\r\n\r\n");
  const tail = new TextEncoder().encode("\r\n--" + boundary + "--");
  const body = new Uint8Array(head.length + csv.length + tail.length);
  body.set(head, 0); body.set(csv, head.length); body.set(tail, head.length + csv.length);
  const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,webViewLink", {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "multipart/related; boundary=" + boundary }, body,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error?.message || "Drive upload failed (" + r.status + ")");
  return d as { id: string; name: string; size: string; webViewLink: string };
}

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
};

// First instant of a calendar month in IST, as an ISO string.
const istMonthStart = (y: number, m: number) => new Date(Date.UTC(y, m, 1) - 330 * 60 * 1000).toISOString();
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    // Who is calling: the monthly cron job, or an Admin.
    let actor: string | null = null;
    const cronToken = req.headers.get("x-internal-cron-token");
    if (cronToken) {
      const { data: ok } = await db.rpc("verify_audit_archive_token", { candidate: cronToken });
      if (ok !== true) return json({ error: "Unauthorized" }, 401);
    } else {
      const bearer = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") || "";
      const { data: u } = await db.auth.getUser(bearer);
      if (!u?.user) return json({ error: "Invalid or expired session" }, 401);
      const { data: p } = await db.from("profiles").select("role,is_active").eq("id", u.user.id).maybeSingle();
      if (!p || String(p.role).toLowerCase() !== "admin" || p.is_active === false) return json({ error: "Admin access required" }, 403);
      actor = u.user.id;
    }
    const body = await req.json().catch(() => ({}));
    const dryRun = body?.dry_run === true;
    const onlyMonth = typeof body?.month === "string" ? body.month : null;   // e.g. "2026-07"

    // Keep the current month + the last KEEP_MONTHS full months (IST).
    const nowIst = new Date(Date.now() + 330 * 60 * 1000);
    const cutoff = istMonthStart(nowIst.getUTCFullYear(), nowIst.getUTCMonth() - KEEP_MONTHS);
    const { data: oldest } = await db.from("audit_log").select("created_at").lt("created_at", cutoff).order("created_at").limit(1);
    if (!oldest?.length) return json({ success: true, archived: [], message: "Nothing older than " + cutoff });

    const first = new Date(new Date(oldest[0].created_at).getTime() + 330 * 60 * 1000);
    const months: { y: number; m: number }[] = [];
    let y0 = first.getUTCFullYear(), m0 = first.getUTCMonth();
    while (istMonthStart(y0, m0) < cutoff) {
      months.push({ y: y0, m: m0 });
      m0++; if (m0 > 11) { m0 = 0; y0++; }
    }

    if (onlyMonth) months.splice(0, months.length, ...months.filter(({ y, m }) => `${y}-${String(m + 1).padStart(2, "0")}` === onlyMonth));

    const drv = dryRun ? null : await driveToken(db);
    const results: any[] = [];
    for (const { y, m } of months) {
      const label = `${y}-${String(m + 1).padStart(2, "0")}`;
      const start = istMonthStart(y, m), end = istMonthStart(y, m + 1);
      // Read the whole month in pages.
      const rows: any[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await db.from("audit_log").select(COLUMNS.join(","))
          .gte("created_at", start).lt("created_at", end).order("created_at").order("id").range(from, from + 999);
        if (error) throw new Error(error.message);
        rows.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      if (!rows.length) continue;
      if (dryRun) { results.push({ month: label, rows: rows.length }); continue; }

      const csvText = "\ufeff" + [COLUMNS.join(","), ...rows.map((r) => COLUMNS.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n";
      const csv = new TextEncoder().encode(csvText);
      const yearFolder = await folder(drv!.token, await folder(drv!.token, await folder(drv!.token, drv!.rootId, "SANKALP BMS"), "AUDIT LOG"), String(y));
      const up = await uploadCsv(drv!.token, yearFolder, label + ".csv", csv);

      // Check: Drive must hold exactly the bytes we sent before anything is removed.
      const back = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(up.id) + "?alt=media", { headers: { Authorization: "Bearer " + drv!.token } });
      const backBytes = new Uint8Array(await back.arrayBuffer());
      const same = back.ok && backBytes.length === csv.length && backBytes.every((b, i) => b === csv[i]);
      if (!same) { results.push({ month: label, rows: rows.length, error: "Drive copy did not match — nothing deleted" }); continue; }

      const { error: recErr } = await db.from("audit_archives").insert({
        month: label, file_name: up.name, drive_file_id: up.id, drive_url: up.webViewLink, row_count: rows.length, bytes: csv.length,
        archived_by: actor,
      });
      if (recErr) { results.push({ month: label, rows: rows.length, file: up.webViewLink, error: "Saved to Drive but not recorded — nothing deleted: " + recErr.message }); continue; }

      // Remove exactly the rows that were written to the file.
      const ids = rows.map((r) => r.id);
      let deleted = 0;
      for (let i = 0; i < ids.length; i += 200) {
        const { count, error } = await db.from("audit_log").delete({ count: "exact" }).in("id", ids.slice(i, i + 200));
        if (error) throw new Error("Archived to Drive, but database cleanup stopped: " + error.message);
        deleted += count || 0;
      }
      results.push({ month: label, rows: rows.length, deleted, file: up.webViewLink });
    }
    return json({ success: true, dry_run: dryRun, cutoff, archived: results });
  } catch (e) {
    console.error("audit-archive", e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
