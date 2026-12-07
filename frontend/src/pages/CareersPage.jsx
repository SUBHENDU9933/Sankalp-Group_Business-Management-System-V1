import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Briefcase, CheckCircle2, Clock, FileUp, IndianRupee, Loader2, MapPin, Search } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

// Public careers page: open jobs + apply with CV. No login.
const unwrap = ({ data, error }) => { if (error) throw error; return data; };
const listOpenJobs = async () =>
  unwrap(await supabase.from("hr_job_openings").select("code,title,department,description,responsibilities,eligibility,skills,employment_type,work_type,experience_required,salary_range,location").eq("status", "open").order("created_at"));
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
async function uploadCv(file) {
  const safe = file.name.replace(/[^\w.-]+/g, "_").slice(-80) || "cv";
  const path = `applications/${uuid()}/${safe}`;
  unwrap(await supabase.storage.from("hr-cvs").upload(path, file, { contentType: file.type, upsert: false }));
  return path;
}
const lines = (t) => String(t || "").split(/\n+/).map((x) => x.replace(/^[-•*\s]+/, "").trim()).filter(Boolean);
const shortPlace = (l) => (l || "").split(",")[0];
const NAVY = "#16213E";

function Shell({ children }) {
  return (
    <div className="min-h-screen bg-[#F6F4F0] text-slate-800">
      <header style={{ background: NAVY }} className="text-white">
        <div className="mx-auto max-w-5xl px-5 py-5 flex items-center justify-between">
          <Link to="/careers" className="font-display text-lg font-bold tracking-tight">Sankalp Group</Link>
          <div className="flex items-center gap-5"><Link to="/careers/status" className="text-sm text-white/80 hover:text-white">Check status</Link><a href="https://sankalpinterior.com" className="hidden sm:inline text-sm text-white/70 hover:text-white">sankalpinterior.com</a></div>
        </div>
      </header>
      {children}
      <footer className="mx-auto max-w-5xl px-5 py-10 text-xs text-slate-500">Sankalp Interior Solution, Kolkata. We never ask for money to apply or to get a job.</footer>
    </div>
  );
}

function JobList() {
  const [jobs, setJobs] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => { listOpenJobs().then(setJobs).catch((e) => { setErr(e.message); setJobs([]); }); }, []);
  return (
    <Shell>
      <section style={{ background: NAVY }} className="text-white">
        <div className="mx-auto max-w-5xl px-5 pt-8 pb-16">
          <h1 className="font-display text-[40px] md:text-[56px] leading-[1.02] font-bold tracking-tight max-w-3xl">We design and build homes in Kolkata. Come build them with us.</h1>
          <p className="mt-5 max-w-xl text-white/70 text-[17px] leading-relaxed">Designers, site supervisors, sales and relationship people. Pick a role, send your details and CV, and we'll call you to fix an interview.</p>
        </div>
      </section>
      <main className="mx-auto max-w-5xl px-5 -mt-8">
        <div className="rounded-2xl bg-white shadow-[0_1px_0_rgba(22,33,62,.06),0_12px_32px_-12px_rgba(22,33,62,.25)] overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 text-sm text-slate-500">{jobs ? `${jobs.length} open ${jobs.length === 1 ? "role" : "roles"}` : "Loading roles…"}</div>
          {err && <p className="px-6 py-8 text-sm text-rose-700">Couldn't load jobs. Please refresh the page.</p>}
          {jobs && jobs.length === 0 && !err && <p className="px-6 py-10 text-slate-500">No open roles right now. Please check again soon.</p>}
          <ul data-testid="careers-list">
            {(jobs || []).map((j) => (
              <li key={j.code} className="border-b last:border-0 border-slate-100">
                <Link to={`/careers/${j.code}`} className="group grid md:grid-cols-[1fr_auto] gap-2 md:gap-8 px-6 py-5 hover:bg-[#FBFAF7]">
                  <div>
                    <div className="font-display text-[19px] font-semibold text-slate-900 group-hover:text-[#1D4ED8]">{j.title}</div>
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-500">
                      <span className="inline-flex items-center gap-1.5"><Briefcase className="h-3.5 w-3.5" />{j.employment_type}</span>
                      <span className="inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />{j.experience_required}</span>
                      <span className="inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{shortPlace(j.location)}</span>
                    </div>
                  </div>
                  <div className="md:text-right self-center"><div className="text-[15px] font-medium text-slate-800">{j.salary_range}</div><div className="text-sm text-[#1D4ED8] mt-0.5">See role and apply</div></div>
                </Link>
              </li>))}
          </ul>
        </div>
      </main>
    </Shell>
  );
}

const input = "h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3.5 text-[15px] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/25 focus:border-[#1D4ED8]";
const Label = ({ children, opt }) => <span className="text-sm font-medium text-slate-700">{children}{opt && <span className="font-normal text-slate-400"> (optional)</span>}</span>;

function ApplyForm({ job }) {
  const [f, setF] = useState({ name: "", phone: "", email: "", experience: "", education: "", company: "", address: "", salary: "", cover: "" });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault(); setErr(null);
    if (file && file.size > 5 * 1024 * 1024) { setErr("Your CV is bigger than 5 MB. Please send a smaller file."); return; }
    setBusy(true);
    try {
      const cvPath = file ? await uploadCv(file) : null;
      const no = unwrap(await supabase.rpc("hr_submit_application", {
        p_job_code: job.code, p_name: f.name, p_email: f.email || null, p_phone: f.phone, p_experience: f.experience === "" ? null : Number(f.experience),
        p_company: f.company || null, p_education: f.education || null, p_address: f.address || null, p_expected_salary: f.salary === "" ? null : Number(f.salary),
        p_cover: f.cover || null, p_cv_path: cvPath,
      }));
      setDone(no);
      setTimeout(() => document.getElementById("apply")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (e2) { setErr(e2.message?.replace(/^.*?: /, "") || "Something went wrong. Please try again."); }
    finally { setBusy(false); }
  };

  if (done) return (
    <div className="rounded-2xl bg-white p-7 ring-1 ring-slate-200" data-testid="careers-done">
      <CheckCircle2 className="h-9 w-9 text-emerald-600" />
      <h2 className="mt-3 font-display text-2xl font-bold text-slate-900">Application sent</h2>
      <p className="mt-2 text-slate-600">Thank you, {f.name.split(" ")[0]}. We'll call you on {f.phone} to fix an interview.</p>
      <p className="mt-4 text-sm text-slate-500">Your application number is <b className="text-slate-800 tabular-nums">{done}</b>. We've also emailed it to {f.email}.</p>
      <Link to="/careers/status" className="mt-4 inline-block text-sm font-semibold text-[#1D4ED8]">Check your application status</Link>
    </div>
  );

  return (
    <form onSubmit={submit} className="rounded-2xl bg-white p-6 md:p-7 ring-1 ring-slate-200 space-y-4" data-testid="careers-form">
      <h2 className="font-display text-xl font-bold text-slate-900">Apply for this role</h2>
      <label className="block min-w-0"><Label>Full name</Label><input required value={f.name} onChange={set("name")} className={cn(input, "mt-1")} autoComplete="name" /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block min-w-0"><Label>Mobile number</Label><input required inputMode="tel" value={f.phone} onChange={set("phone")} className={cn(input, "mt-1")} placeholder="98xxxxxxxx" autoComplete="tel" /></label>
        <label className="block min-w-0"><Label>Email</Label><input required type="email" value={f.email} onChange={set("email")} className={cn(input, "mt-1")} autoComplete="email" /></label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="block min-w-0"><Label>Experience (years)</Label><input required type="number" min="0" max="50" step="0.5" inputMode="decimal" value={f.experience} onChange={set("experience")} className={cn(input, "mt-1")} placeholder="0 if fresher" /></label>
        <label className="block min-w-0"><Label opt>Expected pay (₹/month)</Label><input type="number" min="0" step="500" inputMode="numeric" value={f.salary} onChange={set("salary")} className={cn(input, "mt-1")} /></label>
      </div>
      <label className="block min-w-0"><Label>Highest education</Label><input required value={f.education} onChange={set("education")} className={cn(input, "mt-1")} placeholder="For example: B.Com, Diploma in Interior Design" /></label>
      <label className="block min-w-0"><Label opt>Where you work now</Label><input value={f.company} onChange={set("company")} className={cn(input, "mt-1")} /></label>
      <label className="block min-w-0"><Label>Where you live</Label><input required value={f.address} onChange={set("address")} className={cn(input, "mt-1")} placeholder="Area and city" /></label>
      <label className="block min-w-0"><Label opt>Anything you'd like us to know</Label><textarea rows={3} value={f.cover} onChange={set("cover")} className={cn(input, "mt-1 h-auto py-2.5")} /></label>
      <div>
        <Label>CV</Label>
        <label className={cn("mt-1 flex items-center gap-3 rounded-lg border border-dashed px-4 py-3.5 cursor-pointer", file ? "border-emerald-400 bg-emerald-50/50" : "border-slate-300 hover:border-[#1D4ED8]")}>
          <FileUp className="h-5 w-5 text-slate-500 shrink-0" />
          <span className="text-sm text-slate-600 truncate">{file ? file.name : "Choose a PDF, Word file or a clear photo (up to 5 MB)"}</span>
          <input required type="file" accept=".pdf,.doc,.docx,image/jpeg,image/png" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] || null)} data-testid="careers-cv" />
        </label>
      </div>
      {err && <p className="text-sm text-rose-700" role="alert">{err}</p>}
      <button disabled={busy} className="h-12 w-full inline-flex items-center justify-center gap-2 rounded-lg text-[15px] font-semibold text-white disabled:opacity-60" style={{ background: NAVY }} data-testid="careers-submit">
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}{busy ? "Sending…" : "Send application"}
      </button>
    </form>
  );
}

function JobPage({ code }) {
  const [jobs, setJobs] = useState(null);
  useEffect(() => { listOpenJobs().then(setJobs).catch(() => setJobs([])); }, []);
  const job = useMemo(() => (jobs || []).find((j) => j.code.toLowerCase() === code.toLowerCase()), [jobs, code]);
  useEffect(() => { if (job) document.title = `${job.title} — Sankalp Group careers`; }, [job]);
  const Section = ({ title, items }) => items.length > 0 && (
    <section className="mt-8"><h2 className="font-display text-lg font-semibold text-slate-900">{title}</h2>
      <ul className="mt-3 space-y-2">{items.map((x, i) => <li key={i} className="flex gap-3 text-[15px] leading-relaxed text-slate-700"><span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#B08D57]" />{x}</li>)}</ul></section>
  );
  return (
    <Shell>
      <main className="mx-auto max-w-5xl px-5 py-8">
        <Link to="/careers" className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900"><ArrowLeft className="h-4 w-4" />All roles</Link>
        {!jobs ? <div className="py-20 text-center text-slate-400"><Loader2 className="h-5 w-5 animate-spin inline" /></div>
          : !job ? <p className="py-16 text-slate-600">This role is closed or doesn't exist. <Link to="/careers" className="text-[#1D4ED8] underline">See open roles</Link>.</p>
          : (
          <div className="mt-5 grid gap-10 grid-cols-1 lg:grid-cols-[1fr_420px]">
            <article className="min-w-0">
              <h1 className="font-display text-[34px] md:text-[42px] leading-tight font-bold tracking-tight text-slate-900">{job.title}</h1>
              <dl className="mt-5 grid grid-cols-2 gap-4 text-sm">
                <div><dt className="text-slate-500 inline-flex items-center gap-1.5"><IndianRupee className="h-3.5 w-3.5" />Pay</dt><dd className="mt-0.5 font-medium text-slate-800">{job.salary_range}</dd></div>
                <div><dt className="text-slate-500 inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />Experience</dt><dd className="mt-0.5 font-medium text-slate-800">{job.experience_required}</dd></div>
                <div><dt className="text-slate-500 inline-flex items-center gap-1.5"><Briefcase className="h-3.5 w-3.5" />Type</dt><dd className="mt-0.5 font-medium text-slate-800">{job.employment_type} · {job.work_type}</dd></div>
                <div><dt className="text-slate-500 inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />Where</dt><dd className="mt-0.5 font-medium text-slate-800">{job.location}</dd></div>
              </dl>
              <a href="#apply" className="lg:hidden mt-6 h-12 w-full inline-flex items-center justify-center rounded-lg text-[15px] font-semibold text-white" style={{ background: NAVY }}>Apply for this role</a>
              {job.description && <p className="mt-8 text-[16px] leading-relaxed text-slate-700">{job.description}</p>}
              <Section title="What you'll do" items={lines(job.responsibilities)} />
              <Section title="Who can apply" items={lines(job.eligibility)} />
              <Section title="Skills that help" items={lines(job.skills)} />
            </article>
            <div id="apply" className="min-w-0 lg:sticky lg:top-6 self-start scroll-mt-4"><ApplyForm job={job} /></div>
          </div>)}
      </main>
    </Shell>
  );
}

const STATUS_TEXT = {
  new: ["Application received", "Our HR team will review it soon."],
  shortlisted: ["Shortlisted", "Good news. We'll contact you about the next step."],
  interview_scheduled: ["Interview fixed", "Please come a few minutes early."],
  interviewed: ["Interview done", "We'll let you know the result soon."],
  selected: ["Selected", "Congratulations! HR will call you with joining details."],
  joined: ["Joined", "Welcome to Sankalp Group."],
  rejected: ["Not selected this time", "Thank you for applying. We wish you the best."],
  withdrawn: ["Withdrawn", "This application is closed."],
};
const MODE_TEXT = { in_person: "At our office", phone: "Phone call", video: "Video call" };

function StatusPage() {
  const [f, setF] = useState({ number: "", contact: "" });
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState(undefined);
  useEffect(() => { document.title = "Application status — Sankalp Group careers"; }, []);
  const check = async (e) => {
    e.preventDefault(); setBusy(true);
    try { setR(unwrap(await supabase.rpc("hr_check_application_status", { p_number: f.number, p_contact: f.contact })) || null); }
    catch { setR(null); } finally { setBusy(false); }
  };
  const st = r && (STATUS_TEXT[r.status] || [r.status, ""]);
  return (
    <Shell>
      <main className="mx-auto max-w-5xl px-5 py-8">
        <Link to="/careers" className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900"><ArrowLeft className="h-4 w-4" />All roles</Link>
        <h1 className="mt-5 font-display text-[34px] leading-tight font-bold tracking-tight text-slate-900">Check your application</h1>
        <div className="mt-6 grid gap-8 lg:grid-cols-[380px_1fr] items-start">
          <form onSubmit={check} className="rounded-2xl bg-white p-6 ring-1 ring-slate-200 space-y-4" data-testid="status-form">
            <label className="block min-w-0"><Label>Application number</Label><input required value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} placeholder="APP-2026-SKD-1A2B3" className={cn(input, "mt-1 uppercase")} /></label>
            <label className="block min-w-0"><Label>Mobile number or email</Label><input required value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} className={cn(input, "mt-1")} /></label>
            <button disabled={busy} className="h-12 w-full inline-flex items-center justify-center gap-2 rounded-lg text-[15px] font-semibold text-white disabled:opacity-60" style={{ background: NAVY }}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}Check status</button>
            <p className="text-xs text-slate-500">Details show only when the number and your mobile or email match.</p>
          </form>
          <div aria-live="polite">
            {r === null && <div className="rounded-2xl bg-white p-6 ring-1 ring-amber-200 text-slate-700">No application matches these details. Check the number in your email and try again.</div>}
            {r && (
              <div className="rounded-2xl bg-white ring-1 ring-slate-200 overflow-hidden" data-testid="status-result">
                <div className="px-6 py-5 text-white" style={{ background: NAVY }}>
                  <div className="text-sm text-white/70">{r.job_title}</div>
                  <div className="mt-1 font-display text-2xl font-bold">{r.name}</div>
                  <div className="mt-1 text-xs text-white/60 tabular-nums">{r.application_number} · applied {new Date(r.applied_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</div>
                </div>
                <div className="p-6 space-y-4">
                  <div><div className="font-display text-xl font-bold text-slate-900">{st[0]}</div><p className="text-slate-600">{st[1]}</p></div>
                  {r.status === "interview_scheduled" && r.interview_date && <dl className="grid grid-cols-3 gap-3 rounded-xl bg-[#F6F4F0] p-4 text-sm">
                    <div><dt className="text-slate-500">Date</dt><dd className="font-semibold text-slate-900">{new Date(`${r.interview_date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</dd></div>
                    <div><dt className="text-slate-500">Time</dt><dd className="font-semibold text-slate-900">{r.interview_time ? String(r.interview_time).slice(0, 5) : "—"}</dd></div>
                    <div><dt className="text-slate-500">How</dt><dd className="font-semibold text-slate-900">{MODE_TEXT[r.interview_mode] || "—"}</dd></div>
                  </dl>}
                  {r.joining_date && ["selected", "joined"].includes(r.status) && <p className="text-sm text-slate-700">Joining date: <b>{new Date(`${r.joining_date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</b></p>}
                  <p className="text-sm text-slate-500">Questions? Email care.sankalpgrp@gmail.com</p>
                </div>
              </div>)}
          </div>
        </div>
      </main>
    </Shell>
  );
}

export default function CareersPage() {
  const { code } = useParams();
  useEffect(() => { if (!code) document.title = "Careers — Sankalp Group"; }, [code]);
  if (code === "status") return <StatusPage />;
  return code ? <JobPage code={code} /> : <JobList />;
}
