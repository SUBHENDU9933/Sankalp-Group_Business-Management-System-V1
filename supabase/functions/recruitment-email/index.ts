// recruitment-email — applicant emails at each step, copied from the HRMS function (same design and wording).
// Called only by the database trigger private.hr_application_email (header x-hr-drive-key).
// Gmail app password for care.sankalpgrp@gmail.com: secrets SMTP_USER/SMTP_PASSWORD, or private.hr_mail_config.
// { kind: "test" } sends a sample "submitted" email to the HR mailbox itself.
import { createClient } from "npm:@supabase/supabase-js@2";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SMTP_HOST = Deno.env.get("SMTP_HOST") || "smtp.gmail.com";
const SMTP_PORT = Number(Deno.env.get("SMTP_PORT") || "465");
// Gmail login: edge-function secrets if set, otherwise the private DB setting (private.hr_mail_config).
let SMTP_USER = Deno.env.get("SMTP_USER") || "";
let SMTP_PASSWORD = Deno.env.get("SMTP_PASSWORD") || "";
const asciiSafe = (s: string) => s.replace(/[–—]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/•/g, "|").replace(/[^\x00-\x7F]/g, "");
const SMTP_FROM_NAME = asciiSafe(Deno.env.get("SMTP_FROM_NAME") || "Sankalp Group - HR");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const VALID_KINDS = ["submitted", "shortlisted", "interview_scheduled", "interview_rescheduled", "selected", "rejected"];
const APP = "https://app.sankalpdesign.com";
const BRAND = { royalBlue: "#0D47A1", orange: "#FF6A00", dark: "#0A3B8C", logo: `${APP}/sankalp-group-logo-email.png`, name: "Sankalp Group & Business Solutions", tagline: "INTERIOR | ARCHITECTURE | REAL ESTATE" };
const CONTACT = { phone: "8910546151", email: "care.sankalpgrp@gmail.com", website: "sankalpinterior.com", address: "Office, GB, Oishi Tower-II, Rabindra Pally, Jyangra, P.S. - Baguiati, VIP Rd, Raghunathpur, Kolkata, West Bengal 700059", map: "https://maps.app.goo.gl/kuycqqXVfVfPmZBb7" };
const SOCIAL = { facebook: "https://www.facebook.com/sankalpinterior", instagram: "https://www.instagram.com/sankalp_interior_solution/", threads: "https://www.threads.com/@sankalp_interior_solution", youtube: "https://www.youtube.com/@SankalpInterior" };
const COLORS: Record<string, string> = { submitted: "#1976D2", shortlisted: "#FF6A00", interview_scheduled: "#7C4DFF", interview_rescheduled: "#7C4DFF", selected: "#10B981", rejected: "#607D8B" };
const BADGE: Record<string, string> = { submitted: "APPLICATION RECEIVED", shortlisted: "SHORTLISTED", interview_scheduled: "INTERVIEW SCHEDULED", interview_rescheduled: "INTERVIEW RESCHEDULED", selected: "SELECTED", rejected: "APPLICATION UPDATE" };
const STATUS: Record<string, string> = { submitted: "Application Received", shortlisted: "Shortlisted", interview_scheduled: "Interview Scheduled", interview_rescheduled: "Interview Scheduled", selected: "Selected", rejected: "Not Selected" };
const MODE: Record<string, string> = { in_person: "In Person", phone: "Phone Call", video: "Video Call" };
const ICON: Record<string, string> = { calendar: '<rect x="3" y="5" width="18" height="16" rx="2" fill="none"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="8" y1="3" x2="8" y2="7"/><line x1="16" y1="3" x2="16" y2="7"/>', clock: '<circle cx="12" cy="12" r="9" fill="none"/><path d="M12 7v5l3.5 2" fill="none"/>', pin: '<path d="M12 22s7-7.58 7-12.5A7 7 0 0 0 5 9.5C5 14.42 12 22 12 22z" fill="none"/><circle cx="12" cy="9.5" r="2.5"/>', user: '<circle cx="12" cy="8" r="4" fill="none"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" fill="none"/>', briefcase: '<rect x="2" y="7" width="20" height="14" rx="2" fill="none"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" fill="none"/><line x1="2" y1="13" x2="22" y2="13"/>', document: '<path d="M6 2h9l5 5v15a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z"/><path d="M14 2v6h6" fill="none"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="16" y2="17"/>', mail: '<rect x="2" y="4" width="20" height="16" rx="2" fill="none"/><path d="M3 6l9 7 9-7" fill="none"/>', globe: '<circle cx="12" cy="12" r="9" fill="none"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" fill="none"/>' };
function esc(v: unknown) { return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"); }
function icon(name: string, color: string, size = 17) { const inner = ICON[name] || ICON.document; const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`; return `<img src="data:image/svg+xml,${encodeURIComponent(svg)}" width="${size}" height="${size}" alt="" style="display:block">`; }
const SOCIAL_ICON: Record<string, string> = { facebook: '<path d="M14 22v-8h3l.5-3.5H14V8.2c0-1 .3-1.7 1.8-1.7H18V3.3C17.6 3.2 16.4 3 15 3c-3 0-5 1.8-5 5.2V10.5H7V14h3v8h4z" fill="currentColor"/>', instagram: '<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="17.3" cy="6.7" r="1.1" fill="currentColor"/>', threads: '<circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 12a4 4 0 1 1-4-4" fill="none" stroke="currentColor" stroke-width="1.8"/><line x1="18" y1="16" x2="18" y2="18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>', youtube: '<rect x="2" y="6" width="20" height="12" rx="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10.5 9.5l5 2.5-5 2.5z" fill="currentColor"/>' };
function social(name: string) { const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" style="color:${BRAND.royalBlue}">${SOCIAL_ICON[name].replace(/currentColor/g, BRAND.royalBlue)}</svg>`; return `<td style="padding:0 4px"><a href="${SOCIAL[name as keyof typeof SOCIAL]}" style="text-decoration:none"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="30" height="30" style="background:#fff;border-radius:50%;text-align:center;vertical-align:middle"><img src="data:image/svg+xml,${encodeURIComponent(svg)}" width="15" height="15" alt="" style="display:block;margin:7px auto"></td></tr></table></a></td>`; }
function fmtDate(d: string | null) { if (!d) return ""; return new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }); }
function fmtTime(t: string | null) { if (!t) return ""; const [h, m] = t.split(":"); const n = parseInt(h, 10); return `${n % 12 || 12}:${m} ${n >= 12 ? "PM" : "AM"}`; }
function titleCase(s: string) { return s.toLowerCase().split(" ").filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" "); }
function card(rows: { i: string; l: string; v: string }[]) { return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F8FF;border:1px solid #E3E8F5;border-radius:12px;margin:20px 0"><tr><td style="padding:6px 20px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.filter((r) => r.v).map((r, n) => `${n ? '<tr><td colspan="2" style="border-top:1px solid #E3E8F5"></td></tr>' : ""}<tr><td width="40" style="padding:10px 0;vertical-align:top"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="32" height="32" style="background:#E3F0FF;border-radius:50%;text-align:center;vertical-align:middle">${icon(r.i, BRAND.royalBlue, 16)}</td></tr></table></td><td style="padding:10px 0 10px 12px"><div style="font-size:10px;font-weight:700;color:${BRAND.royalBlue};text-transform:uppercase;letter-spacing:.06em">${esc(r.l)}</div><div style="font-size:15px;font-weight:600;color:#1F2937;margin-top:3px">${esc(r.v)}</div></td></tr>`).join("")}</table></td></tr></table>`; }
function base(o: { kind: string; heading: string; intro: string; details: string; closing: string; pre: string }) {
  const accent = COLORS[o.kind], badge = BADGE[o.kind];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(o.heading)}</title><style>@media only screen and (max-width:600px){.wrap{width:100%!important}.pad{padding-left:20px!important;padding-right:20px!important}.col{display:block!important;width:100%!important;text-align:left!important}.right{text-align:left!important;padding-top:22px!important}.logo{max-width:210px!important}}</style></head><body style="margin:0;padding:0;background:#EEF2FA;font-family:Arial,Helvetica,sans-serif;color:#334155"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(o.pre)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF2FA;padding:30px 0"><tr><td align="center"><table role="presentation" class="wrap" width="620" cellpadding="0" cellspacing="0" style="width:620px;max-width:620px;background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 3px 18px rgba(13,71,161,.12)"><tr><td style="padding:28px 30px 22px;text-align:center;background:#fff"><img class="logo" src="${BRAND.logo}" width="235" alt="${esc(BRAND.name)}" style="display:block;margin:0 auto;max-width:235px;height:auto"><div style="width:58px;height:3px;background:${BRAND.orange};border-radius:2px;margin:15px auto 0"></div></td></tr><tr><td class="pad" style="padding:8px 30px 30px"><span style="display:inline-block;background:${accent};color:#fff;font-size:10px;font-weight:800;letter-spacing:.08em;padding:7px 13px;border-radius:999px">${esc(badge)}</span><div style="font-size:12px;color:#64748B;margin-top:10px">Current Application Status: <strong style="color:${accent}">${esc(STATUS[o.kind] || "")}</strong></div><h1 style="font-size:25px;line-height:1.25;color:${BRAND.royalBlue};margin:13px 0 12px;font-weight:800">${esc(o.heading)}</h1><div style="font-size:15px;line-height:1.65;color:#334155">${o.intro}</div>${o.details}${o.kind === "interview_scheduled" || o.kind === "interview_rescheduled" ? `<div style="margin:18px 0 4px;text-align:center"><a href="${CONTACT.map}" style="display:inline-block;background:${BRAND.orange};color:#fff;padding:11px 22px;border-radius:8px;text-decoration:none;font-size:14px;font-weight:700">${icon("pin", "#fff", 15)}&nbsp; View Office on Google Maps →</a></div>` : ""}<div style="font-size:15px;line-height:1.65;color:#334155;margin-top:5px">${o.closing}</div><div style="margin-top:24px;padding-top:18px;border-top:1px solid #E3E8F5;font-size:13px;color:#64748B">Questions about your application? <a href="mailto:${CONTACT.email}" style="color:${BRAND.orange};font-weight:700;text-decoration:none">${CONTACT.email}</a></div></td></tr><tr><td style="background:${BRAND.royalBlue};padding:26px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="col" width="50%" style="width:50%;vertical-align:top;padding-right:14px"><div style="background:#fff;border-radius:12px;padding:9px;display:inline-block"><img src="${BRAND.logo}" width="170" alt="Sankalp Group" style="display:block;max-width:170px;height:auto"></div><div style="color:#D7E4FA;font-size:11px;line-height:1.5;margin-top:9px">${BRAND.tagline}</div><table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:13px"><tr>${social("facebook")}${social("instagram")}${social("threads")}${social("youtube")}</tr></table></td><td class="col right" width="50%" style="width:50%;vertical-align:top;text-align:left;padding-left:14px;border-left:1px solid rgba(255,255,255,.25)"><div style="color:${BRAND.orange};font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;margin-bottom:10px">HR Desk • Urgent Matters Only</div><div style="font-size:12px;line-height:1.75;color:#fff"><a href="tel:${CONTACT.phone}" style="color:#fff;text-decoration:none">Call / WhatsApp: <strong>${CONTACT.phone}</strong></a><br><a href="mailto:${CONTACT.email}" style="color:#fff;text-decoration:none">Email: <strong>${CONTACT.email}</strong></a><br><a href="https://${CONTACT.website}/" style="color:#fff;text-decoration:none">Website: <strong>${CONTACT.website}</strong></a></div></td></tr><tr><td colspan="2" style="padding-top:22px"><div style="border-top:1px solid rgba(255,255,255,.25);padding-top:18px"><a href="${CONTACT.map}" style="color:#fff;text-decoration:none;font-size:12px;line-height:1.55"><span style="vertical-align:middle">${icon("pin", BRAND.orange, 17)}</span>&nbsp; <strong>Office Address / Interview Venue</strong><br><span style="padding-left:25px">${esc(CONTACT.address)}</span><br><span style="display:inline-block;margin:9px 0 0 25px;color:${BRAND.orange};font-weight:800">View Office on Google Maps →</span></a></div></td></tr></table></td></tr><tr><td style="background:${BRAND.dark};padding:14px 28px;text-align:center;color:#D7E4FA;font-size:11px">This is an automated message regarding your job application. Please do not reply directly to this email.</td></tr></table></td></tr></table></body></html>`;
}
function build(kind: string, a: any) {
  const p = asciiSafe(a.job_title || "the position"), name = titleCase(asciiSafe(a.name || ""));
  let details = "", intro = "", closing = "", heading = "", subject = "", pre = "";
  const common = card([{ i: "document", l: "Application Number", v: a.application_number }, { i: "briefcase", l: "Position", v: p }]);
  if (kind === "submitted") {
    details = card([{ i: "document", l: "Application Number", v: a.application_number }, { i: "briefcase", l: "Position Applied For", v: p }, { i: "calendar", l: "Submitted On", v: fmtDate(new Date().toISOString().slice(0, 10)) }]);
    intro = `Dear ${esc(name)},<br><br>Thank you for applying to <strong>${esc(BRAND.name)}</strong>. We've successfully received your application and our HR team will review it shortly.`;
    closing = `Please keep your application number handy for future correspondence.<br><br><a href="${APP}/careers/status" style="display:inline-block;background:${BRAND.royalBlue};color:#fff;padding:11px 22px;border-radius:8px;text-decoration:none;font-weight:700">Check Application Status</a>`;
    heading = "Thanks for applying!"; subject = `Application Received - ${p} (${a.application_number})`; pre = `Your application ${a.application_number} has been received.`;
  } else if (kind === "shortlisted") {
    details = common; intro = `Dear ${esc(name)},<br><br>Good news - you've been <strong>shortlisted</strong> for the ${esc(p)} position at ${esc(BRAND.name)}.`;
    closing = `We'll be in touch shortly with the next steps, which may include an interview.`; heading = "You've been shortlisted!"; subject = `You've Been Shortlisted - ${p} (${a.application_number})`; pre = `Good news about your application for ${p}.`;
  } else if (kind === "interview_scheduled" || kind === "interview_rescheduled") {
    const res = kind === "interview_rescheduled";
    const rows = [{ i: "briefcase", l: "Position", v: p }, { i: "calendar", l: res ? "New Interview Date" : "Interview Date", v: fmtDate(a.interview_date) }, { i: "clock", l: res ? "New Interview Time" : "Interview Time", v: fmtTime(a.interview_time) }, { i: a.interview_mode === "in_person" ? "pin" : "calendar", l: "Mode", v: MODE[a.interview_mode] || a.interview_mode || "" }, { i: "user", l: "Interviewer", v: a.interviewer || "" }];
    if (a.interview_mode === "in_person") rows.push({ i: "pin", l: "Office / Interview Venue", v: CONTACT.address });
    details = card(rows);
    intro = `Dear ${esc(name)},<br><br>Your interview for the <strong>${esc(p)}</strong> position has been ${res ? "<strong>rescheduled</strong>" : "scheduled"}. Please find ${res ? "the updated " : ""}details below.`;
    closing = res ? `Please make a note of the new date and time and be available a few minutes early. If you need any assistance, please contact our HR team.` : `Please be available a few minutes early. If you need to reschedule, contact our HR team as soon as possible.`;
    heading = res ? "Your interview has been rescheduled" : "Your interview is scheduled";
    subject = `${res ? "Interview Rescheduled" : "Interview Scheduled"} - ${p} on ${fmtDate(a.interview_date)}`;
    pre = `${res ? "Updated interview" : "Interview"} details for ${p} on ${fmtDate(a.interview_date)} at ${fmtTime(a.interview_time)}.`;
  } else if (kind === "selected") {
    details = common; intro = `Dear ${esc(name)},<br><br><strong>Congratulations!</strong> We are pleased to inform you that you have been selected for the ${esc(p)} position at ${esc(BRAND.name)}.`;
    closing = `Our HR team will reach out shortly with joining details and further instructions. Welcome aboard!`; heading = "Congratulations - you're selected!"; subject = `Congratulations! You've Been Selected - ${p}`; pre = `You've been selected for ${p}!`;
  } else {
    details = common; intro = `Dear ${esc(name)},<br><br>Thank you for applying for the ${esc(p)} position at ${esc(BRAND.name)}, and for the time you invested in the process.`;
    closing = `After careful consideration, we will not be moving forward with your application at this time. We wish you the very best in your job search.`; heading = "Application update"; subject = `Update on Your Application - ${p}`; pre = `An update on your application for ${p}.`;
  }
  return { subject: asciiSafe(subject), html: base({ kind, heading, intro, details, closing, pre }), text: asciiSafe(`${heading}\n\nDear ${a.name},\n\n${kind === "interview_rescheduled" ? "Your interview has been rescheduled." : heading}\nApplication Number: ${a.application_number}\nPosition: ${p}${a.interview_date ? `\nDate: ${fmtDate(a.interview_date)}\nTime: ${fmtTime(a.interview_time)}` : ""}\n\nSankalp Group HR`) };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const { data: keyOk } = await db.rpc("hr_drive_key_ok", { p_key: req.headers.get("x-hr-drive-key") || "" });
  if (!keyOk) return json({ ok: false, error: "forbidden" }, 403);
  if (!SMTP_USER || !SMTP_PASSWORD) {
    const { data: cfg } = await db.rpc("hr_mail_config");
    if (cfg?.user && cfg?.password) { SMTP_USER = cfg.user; SMTP_PASSWORD = String(cfg.password).replace(/\s+/g, ""); }
  }
  const SMTP_FROM_EMAIL = Deno.env.get("SMTP_FROM_EMAIL") || SMTP_USER;
  try {
    const { application_id, kind, force } = await req.json();
    if (kind === "test") {
      if (!SMTP_USER || !SMTP_PASSWORD) return json({ ok: false, error: "SMTP not configured" });
      const built = build("submitted", { name: "Test Applicant", application_number: "APP-TEST-0000", job_title: "Test Position" });
      const client = new SMTPClient({ connection: { hostname: SMTP_HOST, port: SMTP_PORT, tls: true, auth: { username: SMTP_USER, password: SMTP_PASSWORD } } });
      try { await client.send({ from: `${SMTP_FROM_NAME} <${SMTP_FROM_EMAIL}>`, to: SMTP_USER, subject: "[Test] " + built.subject, content: built.text, html: built.html }); await client.close(); return json({ ok: true, test: true }); }
      catch (e) { return json({ ok: false, error: String((e as Error)?.message || e) }); }
    }
    if (!application_id || !VALID_KINDS.includes(kind)) return json({ ok: false, error: "Invalid application_id or kind" }, 400);
    const q = await db.from("hr_job_applications").select("*,job_opening:hr_job_openings(title)").eq("id", application_id).single();
    if (q.error || !q.data) return json({ ok: false, error: "Application not found" }, 404);
    const a = q.data;
    if (!a.email) return json({ ok: false, error: "Candidate email is missing" });
    if (!force && a.last_emailed_kind === kind && a.last_email_status === "sent") return json({ ok: true, skipped: true, reason: "already sent" });
    await db.from("hr_job_applications").update({ last_emailed_kind: kind, last_email_status: "sending", last_email_error: null }).eq("id", application_id);
    const built = build(kind, { ...a, job_title: a.job_opening?.title || "the role" });
    if (!SMTP_USER || !SMTP_PASSWORD) {
      await db.from("hr_job_applications").update({ last_email_status: "failed", last_email_sent_at: new Date().toISOString(), last_email_error: "SMTP not configured" }).eq("id", application_id);
      return json({ ok: false, error: "SMTP not configured" });
    }
    const client = new SMTPClient({ connection: { hostname: SMTP_HOST, port: SMTP_PORT, tls: true, auth: { username: SMTP_USER, password: SMTP_PASSWORD } } });
    try {
      await client.send({ from: `${SMTP_FROM_NAME} <${SMTP_FROM_EMAIL}>`, to: a.email, subject: built.subject, content: built.text, html: built.html });
      await client.close();
      await db.from("hr_job_applications").update({ last_email_status: "sent", last_email_sent_at: new Date().toISOString(), last_email_error: null }).eq("id", application_id);
      return json({ ok: true, kind });
    } catch (e) {
      await db.from("hr_job_applications").update({ last_email_status: "failed", last_email_sent_at: new Date().toISOString(), last_email_error: String((e as Error)?.message || e) }).eq("id", application_id);
      return json({ ok: false, error: String((e as Error)?.message || e) });
    }
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message || e) }, 500);
  }
});
