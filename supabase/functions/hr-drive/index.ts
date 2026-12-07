// hr-drive — HR files in the company Google Drive (approved by the owner, 8 Dec 2026).
//
// Signed-in users (Authorization: Bearer <user JWT>), file is streamed after a permission check that runs as the caller:
//   { action: "attendance_selfie", id }   check-in selfie (self, or HR-unlocked manager/admin)
//   { action: "cv", id }                  job application CV (HR-unlocked admin)
//   { action: "old_visit_file", id: "<visit>|photo|<n>" or "<visit>|selfie|0" }   old HRMS visit file (whoever can see that visit)
//
// Internal (header x-hr-drive-key, nightly cron + one-off moves):
//   sweep                 check-in selfies (days before today) and new CVs: Supabase storage → Drive, then removed from storage;
//                         when switch 'selfie_retention' is on, Drive selfies older than 6 months are deleted
//   legacy_attendance     old HRMS check-in selfies → Drive (HRMS copy is left alone)
//   legacy_cvs            old HRMS CVs → Drive
//   legacy_photos         old HRMS employee photos → Drive (HR/Employees), applicant photos → hr-cvs bucket
//   legacy_visits         old HRMS visit photos + selfies → the lead's own Drive folder (registered in bms_files)
//
// Drive layout: SANKALP BMS / HR / Attendance / YYYY-MM, SANKALP BMS / HR / Recruitment / CVs,
//               SANKALP BMS / HR / HRMS Visit Photos / Not linked (visits without a lead), lead folders as in google-drive-storage-v2.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-hr-drive-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const URL_ = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { autoRefreshToken: false, persistSession: false } });

// ---- token (same encryption as google-drive-storage-v2) ----------------------------------------
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const bytes = (s: string) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const aesKey = async () => {
  const raw = Deno.env.get("GOOGLE_OAUTH_ENCRYPTION_KEY")!;
  let b: Uint8Array; try { b = bytes(raw); } catch { b = new TextEncoder().encode(raw); }
  return crypto.subtle.importKey("raw", b, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
};
const decrypt = async (v: string) => { const p = v.split("."); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(p[0]) }, await aesKey(), bytes(p[1]))); };
const encrypt = async (v: string) => { const iv = new Uint8Array(12); crypto.getRandomValues(iv); return b64(iv) + "." + b64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(), new TextEncoder().encode(v)))); };

let cachedToken: { t: string; exp: number } | null = null;
async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.exp > Date.now() + 60000) return cachedToken.t;
  const { data: c, error } = await db.from("google_drive_connections").select("*").maybeSingle();
  if (error || !c || c.status !== "connected") throw new Error("Google Drive is not connected");
  const exp = Date.parse(c.token_expires_at || "");
  if (c.access_token_encrypted && exp && exp > Date.now() + 120000) { cachedToken = { t: await decrypt(c.access_token_encrypted), exp }; return cachedToken.t; }
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_OAUTH_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_OAUTH_CLIENT_SECRET")!, refresh_token: await decrypt(c.refresh_token_encrypted), grant_type: "refresh_token" }),
  });
  const t = await r.json();
  if (!r.ok) throw new Error(t?.error_description || "Google token refresh failed");
  const newExp = Date.now() + Number(t.expires_in || 3600) * 1000;
  await db.from("google_drive_connections").update({ access_token_encrypted: await encrypt(t.access_token), token_expires_at: new Date(newExp).toISOString(), last_error: null, updated_at: new Date().toISOString() }).eq("id", c.id);
  cachedToken = { t: t.access_token, exp: newExp };
  return t.access_token;
}

async function drive(path: string, init: RequestInit = {}) {
  const r = await fetch("https://www.googleapis.com/drive/v3" + path, { ...init, headers: { Authorization: "Bearer " + await accessToken(), "Content-Type": "application/json", ...(init.headers || {}) } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error?.message || ("Drive " + r.status));
  return d;
}
const esc = (s: string) => s.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
const folderCache = new Map<string, string>();
async function folder(parent: string, name: string) {
  const ck = parent + "/" + name;
  if (folderCache.has(ck)) return folderCache.get(ck)!;
  const found = await drive("/files?q=" + encodeURIComponent(`name='${esc(name)}' and mimeType='application/vnd.google-apps.folder' and trashed=false and '${esc(parent)}' in parents`) + "&fields=files(id)&pageSize=5");
  const id = found.files?.[0]?.id || (await drive("/files?fields=id", { method: "POST", body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", parents: [parent] }) })).id;
  folderCache.set(ck, id);
  return id as string;
}
async function bmsRoot() {
  const { data: c } = await db.from("google_drive_connections").select("root_folder_id").maybeSingle();
  if (!c?.root_folder_id) throw new Error("Drive root folder missing");
  return await folder(c.root_folder_id, "SANKALP BMS");
}
const hrFolder = async (...path: string[]) => { let p = await folder(await bmsRoot(), "HR"); for (const n of path) p = await folder(p, n); return p; };

async function upload(parent: string, name: string, mime: string, data: Uint8Array) {
  const boundary = "hrdrive" + crypto.randomUUID();
  const meta = JSON.stringify({ name, parents: [parent] });
  const head = new TextEncoder().encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`);
  const tail = new TextEncoder().encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(head.length + data.length + tail.length);
  body.set(head, 0); body.set(data, head.length); body.set(tail, head.length + data.length);
  const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,mimeType,webViewLink,parents", {
    method: "POST", headers: { Authorization: "Bearer " + await accessToken(), "Content-Type": `multipart/related; boundary=${boundary}` }, body,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error?.message || ("Drive upload " + r.status));
  return d;
}
const copy = (srcId: string, parent: string, name: string) =>
  drive("/files/" + encodeURIComponent(srcId) + "/copy?fields=id,name,size,mimeType,webViewLink,parents", { method: "POST", body: JSON.stringify({ name, parents: [parent] }) });

async function stream(fileId: string, filename?: string) {
  const r = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?alt=media", { headers: { Authorization: "Bearer " + await accessToken() } });
  if (!r.ok) return json({ error: "File not found in Drive" }, 404);
  const h: Record<string, string> = { ...CORS, "Content-Type": r.headers.get("content-type") || "application/octet-stream", "Cache-Control": "private, max-age=600" };
  if (filename) h["Content-Disposition"] = `inline; filename="${filename.replace(/[^\w.\- ]+/g, "_")}"`;
  return new Response(r.body, { headers: h });
}
async function fetchBytes(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("download " + r.status);
  return { data: new Uint8Array(await r.arrayBuffer()), mime: r.headers.get("content-type") || "application/octet-stream" };
}
const extOf = (mime: string, url = "") => (url.match(/\.(jpe?g|png|webp|pdf|docx?|heic)(\?|$)/i)?.[1] || ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" } as Record<string, string>)[mime] || "bin").toLowerCase();
const driveIdOf = (u: string) => u.match(/googleusercontent\.com\/d\/([\w-]+)/)?.[1] || u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=)([\w-]+)/)?.[1] || null;
const ym = (d: string) => d.slice(0, 7);

// ---- lead folder (same naming as google-drive-storage-v2, including its lead-name rule) -------------
const leadFolderName = (name: string, phone: string) => String(name || "Lead").trim() + " - " + (String(phone || "").replace(/D/g, "").slice(-5) || "unknown");
const customerFolderName = (name: string, phone: string) => String(name || "Customer").trim() + " - " + (String(phone || "").replace(/\D/g, "").slice(-5) || "unknown");
async function leadFolder(leadId: string) {
  const { data: lead } = await db.from("leads").select("id,name,phone,drive_folder_id").eq("id", leadId).maybeSingle();
  if (!lead) throw new Error("lead not found");
  const root = await bmsRoot();
  if (lead.drive_folder_id) {
    try { const f = await drive("/files/" + encodeURIComponent(lead.drive_folder_id) + "?fields=id,trashed,mimeType"); if (!f.trashed && f.mimeType === "application/vnd.google-apps.folder") return f.id as string; } catch (_) { /* recreate below */ }
  }
  const { data: cust } = await db.from("customers").select("id,name,phone").eq("linked_lead_id", leadId).is("deleted_at", null).limit(1).maybeSingle();
  const id = cust ? await folder(await folder(root, "CUSTOMERS"), customerFolderName(cust.name, cust.phone)) : await folder(await folder(root, "LEADS"), leadFolderName(lead.name, lead.phone));
  await db.from("leads").update({ drive_folder_id: id }).eq("id", leadId);
  return id;
}

// ---- internal jobs ---------------------------------------------------------------------------------
async function sweep() {
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const out = { selfies: 0, cvs: 0, removed_old: 0, errors: [] as string[] };
  const { data: att } = await db.from("hr_attendance").select("id,date,selfie_fallback_path,employee:hr_employees(full_name)")
    .not("selfie_fallback_path", "is", null).is("selfie_drive_file_id", null).lt("date", today).limit(30);
  for (const a of att || []) {
    try {
      const { data: blob, error } = await db.storage.from("hr-selfies").download(a.selfie_fallback_path);
      if (error || !blob) throw new Error(error?.message || "missing in storage");
      const f = await upload(await hrFolder("Attendance", ym(a.date)), `${a.date} ${(a.employee as any)?.full_name || "employee"}.jpg`, "image/jpeg", new Uint8Array(await blob.arrayBuffer()));
      const { error: ue } = await db.from("hr_attendance").update({ selfie_drive_file_id: f.id, selfie_fallback_path: null }).eq("id", a.id);
      if (ue) throw new Error(ue.message);
      await db.storage.from("hr-selfies").remove([a.selfie_fallback_path]);
      out.selfies++;
    } catch (e) { out.errors.push(`selfie ${a.id}: ${(e as Error).message}`); }
  }
  const { data: apps } = await db.from("hr_job_applications").select("id,application_number,name,cv_path").not("cv_path", "is", null).is("cv_drive_file_id", null).limit(20);
  for (const a of apps || []) {
    try {
      const { data: blob, error } = await db.storage.from("hr-cvs").download(a.cv_path);
      if (error || !blob) throw new Error(error?.message || "missing in storage");
      const mime = blob.type || "application/octet-stream";
      const name = `${a.application_number} ${a.name}.${extOf(mime, a.cv_path)}`;
      const f = await upload(await hrFolder("Recruitment", "CVs"), name, mime, new Uint8Array(await blob.arrayBuffer()));
      const { error: ue } = await db.from("hr_job_applications").update({ cv_drive_file_id: f.id, cv_file_name: name, cv_path: null }).eq("id", a.id);
      if (ue) throw new Error(ue.message);
      await db.storage.from("hr-cvs").remove([a.cv_path]);
      out.cvs++;
    } catch (e) { out.errors.push(`cv ${a.id}: ${(e as Error).message}`); }
  }
  const { data: sw } = await db.from("hr_switches").select("enabled").eq("key", "selfie_retention").maybeSingle();
  if (sw?.enabled) {
    const cutoff = new Date(Date.now() - 183 * 86400000).toISOString().slice(0, 10);
    const { data: old } = await db.from("hr_attendance").select("id,selfie_drive_file_id").not("selfie_drive_file_id", "is", null).lt("date", cutoff).limit(100);
    for (const a of old || []) {
      try {
        const r = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(a.selfie_drive_file_id), { method: "DELETE", headers: { Authorization: "Bearer " + await accessToken() } });
        if (!r.ok && r.status !== 404) throw new Error("Drive delete " + r.status);
        await db.from("hr_attendance").update({ selfie_drive_file_id: null, selfie_deleted_at: new Date().toISOString() }).eq("id", a.id);
        out.removed_old++;
      } catch (e) { out.errors.push(`retention ${a.id}: ${(e as Error).message}`); }
    }
  }
  return out;
}

async function legacyAttendance(limit: number) {
  const out = { copied: 0, errors: [] as string[] };
  const { data: rows } = await db.from("hr_attendance").select("id,date,legacy_selfie_url,employee:hr_employees(full_name)")
    .not("legacy_selfie_url", "is", null).is("selfie_drive_file_id", null).is("selfie_deleted_at", null).order("date").limit(limit);
  for (const a of rows || []) {
    try {
      const did = driveIdOf(a.legacy_selfie_url);
      const parent = await hrFolder("Attendance", ym(a.date));
      const name = `${a.date} ${(a.employee as any)?.full_name || "employee"}.jpg`;
      const f = did ? await copy(did, parent, name) : await (async () => { const b = await fetchBytes(a.legacy_selfie_url); return upload(parent, name, b.mime, b.data); })();
      await db.from("hr_attendance").update({ selfie_drive_file_id: f.id }).eq("id", a.id);
      out.copied++;
    } catch (e) { out.errors.push(`${a.id}: ${(e as Error).message}`); }
  }
  const { count } = await db.from("hr_attendance").select("id", { count: "exact", head: true }).not("legacy_selfie_url", "is", null).is("selfie_drive_file_id", null).is("selfie_deleted_at", null);
  return { ...out, left: count };
}

async function legacyCvs() {
  const out = { copied: 0, errors: [] as string[] };
  const { data: apps } = await db.from("hr_job_applications").select("id,application_number,name,cv_url").not("cv_url", "is", null).is("cv_drive_file_id", null);
  for (const a of apps || []) {
    try {
      const did = driveIdOf(a.cv_url);
      const parent = await hrFolder("Recruitment", "CVs");
      let f; let name;
      if (did) { name = `${a.application_number} ${a.name}`; f = await copy(did, parent, name); }
      else { const b = await fetchBytes(a.cv_url); name = `${a.application_number} ${a.name}.${extOf(b.mime, a.cv_url)}`; f = await upload(parent, name, b.mime, b.data); }
      await db.from("hr_job_applications").update({ cv_drive_file_id: f.id, cv_file_name: name }).eq("id", a.id);
      out.copied++;
    } catch (e) { out.errors.push(`${a.application_number}: ${(e as Error).message}`); }
  }
  return out;
}

// Last HRMS-hosted pictures before HRMS is removed: employee photos → Drive (HR/Employees),
// applicant photos → BMS private bucket hr-cvs (the Recruitment page reads photo_path from there).
async function legacyPhotos() {
  const out = { employees: 0, applicants: 0, errors: [] as string[] };
  const { data: emps } = await db.from("hr_employees").select("id,full_name,employee_code,photo_url").not("photo_url", "is", null).is("photo_drive_file_id", null);
  for (const e of emps || []) {
    try {
      const did = driveIdOf(e.photo_url);
      const parent = await hrFolder("Employees");
      const name = `${e.employee_code || ""} ${e.full_name}`.trim();
      const f = did ? await copy(did, parent, name + ".jpg") : await (async () => { const b = await fetchBytes(e.photo_url); return upload(parent, `${name}.${extOf(b.mime, e.photo_url)}`, b.mime, b.data); })();
      const { error } = await db.from("hr_employees").update({ photo_drive_file_id: f.id }).eq("id", e.id);
      if (error) throw new Error(error.message);
      out.employees++;
    } catch (x) { out.errors.push(`employee ${e.id}: ${(x as Error).message}`); }
  }
  const { data: apps } = await db.from("hr_job_applications").select("id,photo_url").not("photo_url", "is", null).is("photo_path", null);
  for (const a of apps || []) {
    try {
      const b = await fetchBytes(a.photo_url);
      const path = `applications/${a.id}/photo.${extOf(b.mime, a.photo_url)}`;
      const { error: ue } = await db.storage.from("hr-cvs").upload(path, b.data, { contentType: b.mime, upsert: true });
      if (ue) throw new Error(ue.message);
      const { error } = await db.from("hr_job_applications").update({ photo_path: path }).eq("id", a.id);
      if (error) throw new Error(error.message);
      out.applicants++;
    } catch (x) { out.errors.push(`applicant ${a.id}: ${(x as Error).message}`); }
  }
  return out;
}

async function legacyVisits(limit: number) {
  const out = { copied: 0, to_leads: 0, errors: [] as string[] };
  const { data: items, error } = await db.rpc("hr_drive_legacy_queue", { p_limit: limit });
  if (error) throw new Error(error.message);
  for (const it of items || []) {
    try {
      const day = String(it.visit_at).slice(0, 10);
      const parent = it.lead_id ? await leadFolder(it.lead_id) : await folder(await hrFolder("HRMS Visit Photos"), "Not linked");
      const base = it.kind === "selfie" ? `Site visit ${day} - selfie (${it.person || "staff"})` : `Site visit ${day} - photo ${it.idx + 1}`;
      const did = driveIdOf(it.source_url);
      const f = did ? await copy(did, parent, base + ".jpg") : await (async () => { const b = await fetchBytes(it.source_url); return upload(parent, `${base}.${extOf(b.mime, it.source_url)}`, b.mime, b.data); })();
      let bmsId: string | null = null;
      if (it.lead_id) {
        const { data: row, error: ie } = await db.from("bms_files").insert({
          scope_type: "lead", lead_id: it.lead_id, file_name: f.name, file_type: f.mimeType || "image/jpeg", file_size: Number(f.size || 0),
          category: it.kind === "selfie" ? "visit_selfie" : "site_photo", source: "hrms_visit", storage_provider: "google_drive",
          drive_file_id: f.id, drive_url: f.webViewLink || ("https://drive.google.com/open?id=" + f.id), drive_parent_id: parent,
          uploaded_by: it.uploader || null, uploaded_at: it.visit_at,
        }).select("id").single();
        if (ie) throw new Error("bms_files: " + ie.message);
        bmsId = row.id; out.to_leads++;
      }
      await db.rpc("hr_drive_legacy_done", { p_legacy: it.legacy_hrms_id, p_kind: it.kind, p_idx: it.idx, p_drive: f.id, p_bms: bmsId, p_error: null });
      out.copied++;
    } catch (e) {
      const msg = (e as Error).message;
      await db.rpc("hr_drive_legacy_done", { p_legacy: it.legacy_hrms_id, p_kind: it.kind, p_idx: it.idx, p_drive: null, p_bms: null, p_error: msg });
      out.errors.push(`${it.legacy_hrms_id}/${it.kind}${it.idx}: ${msg}`);
    }
  }
  return out;
}

// ---- entry -----------------------------------------------------------------------------------------
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");
  try {
    const key = req.headers.get("x-hr-drive-key");
    if (key) {
      const { data: ok } = await db.rpc("hr_drive_key_ok", { p_key: key });
      if (!ok) return json({ error: "forbidden" }, 403);
      if (action === "sweep") return json(await sweep());
      if (action === "legacy_attendance") return json(await legacyAttendance(Math.min(Number(body.limit) || 10, 30)));
      if (action === "legacy_cvs") return json(await legacyCvs());
      if (action === "legacy_photos") return json(await legacyPhotos());
      if (action === "probe_thumb") {
        // Internal check: size of Drive's own thumbnail for one file (no file content is returned).
        const meta = await drive("/files/" + encodeURIComponent(String(body.drive_file_id || "")) + "?fields=size,thumbnailLink,hasThumbnail");
        if (!meta.thumbnailLink) return json({ original: Number(meta.size || 0), thumbnail: null });
        const out: Record<string, number | string> = { original: Number(meta.size || 0) };
        for (const px of [400, 1600]) {
          const r = await fetch(String(meta.thumbnailLink).replace(/=s\d+(-[a-z]+)?$/i, "") + "=s" + px, { headers: { Authorization: "Bearer " + await accessToken() } });
          out["s" + px] = r.ok ? (await r.arrayBuffer()).byteLength : "http " + r.status;
        }
        return json(out);
      }
      if (action === "legacy_visits") return json(await legacyVisits(Math.min(Number(body.limit) || 8, 30)));
      return json({ error: "unknown action" }, 400);
    }

    const auth = req.headers.get("Authorization") || "";
    if (!auth.startsWith("Bearer ")) return json({ error: "Sign in again." }, 401);
    const asUser = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const id = String(body.id || "");
    if (!id) return json({ error: "Missing file." }, 400);

    if (action === "attendance_selfie") {
      const { data: ok } = await asUser.rpc("hr_can_open_attendance", { p_id: id });
      if (!ok) return json({ error: "Not allowed." }, 403);
      const { data: a } = await db.from("hr_attendance").select("selfie_drive_file_id").eq("id", id).maybeSingle();
      if (!a?.selfie_drive_file_id) return json({ error: "No selfie." }, 404);
      return await stream(a.selfie_drive_file_id);
    }
    if (action === "cv") {
      const { data: ok } = await asUser.rpc("hr_can_open_cv", { p_id: id });
      if (!ok) return json({ error: "Not allowed." }, 403);
      const { data: a } = await db.from("hr_job_applications").select("cv_drive_file_id,cv_file_name").eq("id", id).maybeSingle();
      if (!a?.cv_drive_file_id) return json({ error: "No CV in Drive." }, 404);
      return await stream(a.cv_drive_file_id, a.cv_file_name || "cv");
    }
    if (action === "old_visit_file") {
      // id = "<legacy visit id>|photo|<n>" or "<legacy visit id>|selfie|0"
      const [legacy, kind, idx] = id.split("|");
      const { data: ok } = await asUser.rpc("can_open_old_visit", { p_legacy_id: legacy });
      if (!ok) return json({ error: "Not allowed." }, 403);
      const { data: fid } = await db.rpc("old_visit_file", { p_legacy: legacy, p_kind: kind === "selfie" ? "selfie" : "photo", p_idx: Number(idx) || 0 });
      if (!fid) return json({ error: "Not copied yet." }, 404);
      return await stream(fid);
    }
    return json({ error: "unknown action" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
