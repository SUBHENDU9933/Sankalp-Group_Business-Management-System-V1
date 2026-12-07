import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import PlanVisitDialog from "@/components/visits/PlanVisitDialog";
import { toast } from "sonner";
import {
  Phone, MessageCircle, Pencil, MapPin, IndianRupee, Home, User, CalendarClock, StickyNote, History, PhoneCall,
  PhoneOff, CheckCircle2, XCircle, ReceiptText, Camera, FileText, Image as ImageIcon, Upload, Inbox, RotateCcw, BadgeCheck, CalendarDays, Layers,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { fetchLeadById, updateLead, updateLeadStatus } from "@/services/leadService";
import { fetchLeadActivities, addLeadActivity, logLeadCallOutcome } from "@/services/leadActivityService";
import { claimUnassignedLead, claimLostLead, loseUnassignedLead } from "@/services/leadSegmentService";
import { fetchLeadFiles, uploadLeadFile, downloadLeadFile, previewLeadImage } from "@/services/googleDriveService";
import ConvertLeadWizard from "@/components/leads/ConvertLeadWizard";
import { LEAD_STATUSES, formatINR } from "@/utils/format";
import {
  SubHeader, Card, Avatar, StatusPill, PriorityPill, Pill, Btn, BottomSheet, Field, inputCls, textareaCls, Tabs, Spinner, Empty,
  fmtDate, fmtDateTime, timeAgo, todayIST, waNumber,
} from "@/mobile/ui";
import { cn } from "@/lib/utils";

const STAGES = LEAD_STATUSES.filter((s) => !["lost", "converted", "not_contacted"].includes(s.key));
const FOLLOWUP_OUTCOMES = [
  ["connected", "Customer connected"], ["interested", "Interested / positive"], ["needs_time", "Needs more time"],
  ["site_visit_discussion", "Site visit discussed"], ["estimate_discussion", "Estimate discussed"],
  ["not_connected", "Could not connect"], ["not_interested", "Not interested"],
];
const FILE_CATEGORIES = [
  ["site_photo", "Site Photo"], ["room_photo", "Room Photo"], ["floor_plan", "Floor Plan"], ["drawing", "Drawing"],
  ["reference_image", "Reference Image"], ["pdf_document", "PDF / Document"], ["quotation", "Quotation"],
  ["customer_requirement", "Customer Requirement"], ["other", "Other"],
];
const ACT_STYLE = {
  call: [PhoneCall, "bg-emerald-50 text-emerald-600"],
  status_change: [Layers, "bg-blue-50 text-[#0F5BD7]"],
  followup: [CalendarClock, "bg-orange-50 text-orange-500"],
  legacy_visit: [MapPin, "bg-violet-50 text-violet-600"],
  note: [StickyNote, "bg-amber-50 text-amber-600"],
};
const actStyle = (t) => ACT_STYLE[t] || (String(t).startsWith("schedule") ? [CalendarDays, "bg-violet-50 text-violet-600"] : [History, "bg-slate-100 text-slate-500"]);

const InfoRow = ({ icon: Icon, label, value }) => value ? (
  <div className="flex gap-3 py-2.5">
    <Icon className="w-[18px] h-[18px] text-slate-400 mt-0.5 shrink-0" />
    <div className="min-w-0"><div className="text-[12px] text-slate-500">{label}</div><div className="text-[15px] text-slate-900 break-words">{value}</div></div>
  </div>
) : null;

export default function MLeadDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user, isAdmin } = useAuth();
  const { can } = usePermissions();
  const [lead, setLead] = useState(undefined);
  const [planOpen, setPlanOpen] = useState(false);
  const [acts, setActs] = useState(null);
  const [files, setFiles] = useState(null);
  const [tab, setTab] = useState("details");
  const [sheet, setSheet] = useState(null); // update | stage | followup | note | lost | call
  const [busy, setBusy] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  // form state
  const [note, setNote] = useState("");
  const [outcome, setOutcome] = useState("");
  const [response, setResponse] = useState("");
  const [nextAction, setNextAction] = useState("");
  const [nextDate, setNextDate] = useState("");
  const [noMore, setNoMore] = useState(false);
  const [reason, setReason] = useState("");
  const [fileCat, setFileCat] = useState("site_photo");
  const [uploading, setUploading] = useState(null);
  const camRef = useRef(null);
  const fileRef = useRef(null);
  const calledRef = useRef(false);

  const loadLead = useCallback(async () => {
    try { setLead(await fetchLeadById(id)); } catch (e) { toast.error(e.message); setLead(null); }
  }, [id]);
  const loadActs = useCallback(async () => {
    try { setActs(await fetchLeadActivities(id)); } catch (_) { setActs([]); }
  }, [id]);
  const loadFiles = useCallback(async () => {
    setFiles(null);
    try { setFiles(await fetchLeadFiles(id)); } catch (e) { setFiles([]); toast.error(e.message || "Could not load files"); }
  }, [id]);

  useEffect(() => { loadLead(); loadActs(); }, [loadLead, loadActs]);
  useEffect(() => { if (tab === "files" && files === null) loadFiles(); }, [tab, files, loadFiles]);

  // After a call, ask how it went when the person comes back to the app.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && calledRef.current) { calledRef.current = false; setSheet("call"); }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  if (lead === undefined) return <div data-screen="1" className="min-h-screen bg-[#F3F6FB]"><SubHeader title="Lead" /><div className="grid place-items-center py-20"><Spinner /></div></div>;
  if (lead === null) return <div data-screen="1" className="min-h-screen bg-[#F3F6FB]"><SubHeader title="Lead" /><Empty icon={Inbox} title="Lead not found" text="It may have been deleted, merged, or you no longer have access." /></div>;

  const locked = lead.is_locked || lead.status === "converted";
  const isLost = lead.status === "lost";
  const isPool = !lead.assigned_to && !isLost && !locked;
  const isOwner = lead.assigned_to === user?.id;
  const canEdit = can("leads", "edit") && !locked && !isPool && !(isLost && !lead.assigned_to);
  const canConvert = !locked && !isLost && lead.assigned_to && (isAdmin || isOwner) && can("customers", "create");
  const today = todayIST();
  const overdue = lead.next_followup_date && lead.next_followup_date < today && !locked && !isLost;

  const done = async (msg) => { toast.success(msg); setSheet(null); await Promise.all([loadLead(), loadActs()]); };
  const run = async (fn, msg) => {
    setBusy(true);
    try { await fn(); await done(msg); } catch (e) { toast.error(e.message || "Something went wrong"); } finally { setBusy(false); }
  };

  const openSheet = (name) => {
    setNote(""); setReason(""); setOutcome(""); setResponse(""); setNextAction(""); setNoMore(false);
    setNextDate(lead.next_followup_date || "");
    setSheet(name);
  };

  const changeStage = (status) => {
    if (status === lead.status) { setSheet(null); return; }
    run(() => updateLeadStatus(lead.id, status, user.id), "Stage updated");
  };
  const logCall = (o) => run(() => logLeadCallOutcome({ leadId: lead.id, outcome: o, userId: user.id, note: note.trim() || undefined }),
    o === "connected" ? "Call connected — saved" : "Call not connected — attempt saved");
  const saveNote = () => {
    if (!note.trim()) { toast.error("Write a note first"); return; }
    run(() => addLeadActivity({ leadId: lead.id, type: "note", content: note.trim(), userId: user.id }), "Note added");
  };
  const completeFollowup = () => {
    if (!outcome) { toast.error("Select what happened"); return; }
    if (!noMore && !nextDate) { toast.error("Set the next follow-up date, or choose No further follow-up"); return; }
    const date = noMore ? null : nextDate;
    const label = FOLLOWUP_OUTCOMES.find(([k]) => k === outcome)?.[1] || outcome;
    const content = [
      `Outcome: ${label}`,
      response.trim() ? `Customer response: ${response.trim()}` : "",
      nextAction.trim() ? `Next action: ${nextAction.trim()}` : "",
      date ? `Next follow-up: ${date}` : "No further follow-up scheduled",
    ].filter(Boolean).join("\n");
    run(async () => {
      await addLeadActivity({
        leadId: lead.id, type: "followup", content, userId: user.id,
        meta: { outcome, customer_response: response.trim() || null, next_action: nextAction.trim() || null, next_followup_date: date, completed_at: new Date().toISOString() },
      });
      await updateLead(lead.id, { next_followup_date: date, reminder_note: nextAction.trim() || null, last_contact_date: new Date().toISOString().slice(0, 10) });
    }, "Follow-up saved");
  };
  const setFollowupDate = (d) => run(() => updateLead(lead.id, { next_followup_date: d || null }), d ? `Next follow-up set for ${fmtDate(d)}` : "Follow-up date cleared");
  const markLost = () => {
    if (reason.trim().length < 5) { toast.error("Please write why this lead is lost"); return; }
    if (isPool) { run(() => loseUnassignedLead(lead.id, reason.trim()), "Moved to Lost Leads"); return; }
    run(async () => {
      await addLeadActivity({ leadId: lead.id, type: "note", content: `Marked as lost — reason: ${reason.trim()}`, userId: user.id });
      await updateLeadStatus(lead.id, "lost", user.id);
    }, "Moved to Lost Leads");
  };
  const claim = () => {
    if (!window.confirm(isLost ? "Claim this lost lead for yourself?" : `Claim "${lead.name}"? It will move to your Active Leads.`)) return;
    run(() => (isLost ? claimLostLead(lead.id) : claimUnassignedLead(lead.id)), "Lead claimed — it is now in your Active Leads");
  };
  const onCall = () => { calledRef.current = true; window.location.href = `tel:${lead.phone}`; };

  const upload = async (fileList) => {
    const list = Array.from(fileList || []);
    if (!list.length) return;
    for (let i = 0; i < list.length; i += 1) {
      setUploading(`Uploading ${i + 1} of ${list.length}…`);
      try { await uploadLeadFile({ file: list[i], leadId: lead.id, category: fileCat }); }
      catch (e) { toast.error(`${list[i].name}: ${e.message || "upload failed"}`); }
    }
    setUploading(null);
    toast.success("Upload finished");
    loadFiles(); loadActs();
  };

  return (
    <div data-screen="1" className="min-h-screen bg-[#F3F6FB] pb-[calc(88px+env(safe-area-inset-bottom))]">
      <SubHeader title="Lead Details" right={canEdit && <button onClick={() => nav(`/m/leads/${lead.id}/edit`)} className="w-10 h-10 grid place-items-center rounded-full active:bg-slate-100" aria-label="Edit"><Pencil className="w-5 h-5 text-slate-700" /></button>} />

      {/* Profile card */}
      <div className="px-4 pt-4">
        <Card className="p-4">
          <div className="flex gap-3.5 items-start">
            <Avatar name={lead.name} className="w-14 h-14 text-base" />
            <div className="flex-1 min-w-0">
              <div className="text-lg font-bold text-slate-900 leading-tight break-words">{lead.name || "NO NAME"}</div>
              <a href={`tel:${lead.phone}`} className="text-[14px] text-[#0F5BD7] font-medium">{lead.phone}</a>
              {lead.phone_secondary && <div className="text-[13px] text-slate-500">{lead.phone_secondary}</div>}
              <div className="flex gap-1.5 mt-2 flex-wrap"><StatusPill status={lead.status} /><PriorityPill priority={lead.priority} />{locked && <Pill className="bg-emerald-50 text-emerald-700">Customer</Pill>}</div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 mt-4">
            <div className={cn("rounded-xl px-3 py-2.5", overdue ? "bg-rose-50" : "bg-slate-50")}>
              <div className="text-[11px] text-slate-500">Next follow-up</div>
              <div className={cn("text-[14px] font-semibold", overdue ? "text-rose-600" : "text-slate-800")}>{lead.next_followup_date ? fmtDate(lead.next_followup_date) : "Not set"}{overdue ? " · Overdue" : ""}</div>
            </div>
            <div className="rounded-xl px-3 py-2.5 bg-slate-50">
              <div className="text-[11px] text-slate-500">Owner</div>
              <div className="text-[14px] font-semibold text-slate-800 truncate">{lead.assigned_profile?.full_name || (isLost ? "Lost pool" : "Unassigned")}</div>
            </div>
          </div>
          {lead.reminder_note && <div className="mt-2 text-[13px] rounded-xl bg-amber-50 text-amber-800 px-3 py-2">📝 {lead.reminder_note}</div>}
          {!isLost && lead.status !== "converted" && <button onClick={() => setPlanOpen(true)} className="mt-3 w-full h-11 rounded-xl ring-1 ring-slate-200 text-[14px] font-semibold text-[#16213E] inline-flex items-center justify-center gap-2" data-testid="m-lead-plan-visit"><CalendarClock className="w-4 h-4" />Visit / Meeting</button>}
          <PlanVisitDialog open={planOpen} onOpenChange={setPlanOpen} mobileBase="/m" who={{ type: "lead", id: lead.id, name: lead.name, phone: lead.phone, address: [lead.area, lead.location].filter(Boolean).join(", ") }} />
        </Card>

        {/* Pool / lost / converted banners */}
        {(isPool || (isLost && !lead.assigned_to)) && (
          <Card className="p-4 mt-3 border-sky-100 bg-sky-50/60">
            <div className="text-[14px] text-slate-700">{isLost ? "This lead is in the Lost pool." : "Nobody owns this lead yet."} Claim it to start working on it.</div>
            <div className="flex gap-2 mt-3">
              <Btn className="flex-1" disabled={busy} onClick={claim}><BadgeCheck className="w-5 h-5" />Claim lead</Btn>
              {isPool && <Btn variant="danger" className="flex-1" disabled={busy} onClick={() => openSheet("lost")}>Send to Lost</Btn>}
            </div>
          </Card>
        )}
        {canConvert && (
          <Btn variant="orange" className="w-full mt-3" onClick={() => setConvertOpen(true)}><RotateCcw className="w-5 h-5 rotate-180" />Convert to Customer</Btn>
        )}
      </div>

      {/* Tabs */}
      <div className="px-4 mt-4">
        <Tabs value={tab} onChange={setTab} items={[["details", "Details"], ["timeline", "Timeline", acts?.length], ["files", "Files"]]} />
      </div>

      <div className="px-4 mt-3">
        {tab === "details" && (
          <Card className="px-4 py-1.5 divide-y divide-slate-100">
            <InfoRow icon={MapPin} label="Location" value={[lead.area, lead.location, lead.pincode].filter(Boolean).join(", ")} />
            <InfoRow icon={Home} label="Property" value={[lead.project_type, lead.property_type, lead.area_sqft ? `${lead.area_sqft} sq ft` : ""].filter(Boolean).join(" · ")} />
            <InfoRow icon={IndianRupee} label="Budget" value={lead.budget ? formatINR(lead.budget) : ""} />
            <InfoRow icon={FileText} label="Requirement" value={lead.requirement} />
            <InfoRow icon={Inbox} label="Source" value={[lead.source, lead.tag].filter(Boolean).join(" · ")} />
            <InfoRow icon={Phone} label="Last contact" value={lead.last_contact_date ? fmtDate(lead.last_contact_date) : ""} />
            <InfoRow icon={User} label="Co-assigned" value={(lead.assignees || []).filter((a) => a.user_id !== lead.assigned_to).map((a) => a.profile?.full_name).filter(Boolean).join(", ")} />
            <InfoRow icon={CalendarDays} label="Created" value={`${fmtDateTime(lead.created_at)}${lead.creator?.full_name ? ` · ${lead.creator.full_name}` : ""}`} />
          </Card>
        )}

        {tab === "timeline" && (
          acts === null ? <div className="py-10 grid place-items-center"><Spinner /></div> : acts.length === 0 ? <Empty icon={History} title="No activity yet" /> : (
            <div className="relative pl-1">
              {acts.map((a, i) => {
                const [Icon, tone] = actStyle(a.type);
                return (
                  <div key={a.id} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <div className={cn("w-9 h-9 rounded-full grid place-items-center shrink-0", tone)}><Icon className="w-[18px] h-[18px]" /></div>
                      {i < acts.length - 1 && <div className="w-0.5 flex-1 bg-slate-200 my-1" />}
                    </div>
                    <Card className="flex-1 p-3 mb-3 min-w-0">
                      <div className="flex justify-between gap-2">
                        <div className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{a.type === "legacy_visit" ? "Site visit (old HR app)" : String(a.type).replace(/_/g, " ")}</div>
                        <div className="text-[11px] text-slate-400 whitespace-nowrap">{timeAgo(a.created_at)}</div>
                      </div>
                      {a.content && <div className="text-[14px] text-slate-800 mt-1 whitespace-pre-line break-words">{a.content}</div>}
                      {a.creator?.full_name && <div className="text-[11px] text-slate-400 mt-1">by {a.creator.full_name}</div>}
                    </Card>
                  </div>
                );
              })}
            </div>
          )
        )}

        {tab === "files" && (
          <div className="space-y-3">
            {!locked && !(isPool || (isLost && !lead.assigned_to)) && (
              <Card className="p-4">
                <Field label="Category">
                  <select value={fileCat} onChange={(e) => setFileCat(e.target.value)} className={inputCls}>
                    {FILE_CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </Field>
                <div className="flex gap-2 mt-3">
                  <Btn className="flex-1" disabled={!!uploading} onClick={() => camRef.current?.click()}><Camera className="w-5 h-5" />Camera</Btn>
                  <Btn variant="soft" className="flex-1" disabled={!!uploading} onClick={() => fileRef.current?.click()}><Upload className="w-5 h-5" />Choose files</Btn>
                </div>
                <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
                <input ref={fileRef} type="file" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.dwg,.skp" className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
                {uploading && <div className="flex items-center gap-2 text-sm text-slate-600 mt-3"><Spinner className="w-4 h-4" />{uploading}</div>}
              </Card>
            )}
            {files === null ? <div className="py-8 grid place-items-center"><Spinner /></div> : files.length === 0 ? <Empty icon={ImageIcon} title="No files yet" /> : (
              <Card className="divide-y divide-slate-100">
                {files.map((f) => (
                  <button key={f.id} onClick={() => (String(f.file_type || "").startsWith("image/") ? previewLeadImage(f.id) : downloadLeadFile({ fileId: f.id, preview: true })).catch((e) => toast.error(e.message))} className="w-full flex items-center gap-3 p-3.5 text-left active:bg-slate-50">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 grid place-items-center shrink-0">{/image|jpe?g|png|webp|heic/i.test(f.file_type || f.file_name || "") ? <ImageIcon className="w-5 h-5 text-[#0F5BD7]" /> : <FileText className="w-5 h-5 text-[#0F5BD7]" />}</div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-medium text-slate-900 truncate">{f.file_name}</div>
                      <div className="text-[12px] text-slate-500">{FILE_CATEGORIES.find(([k]) => k === f.category)?.[1] || f.category} · {fmtDate(f.uploaded_at)}</div>
                    </div>
                  </button>
                ))}
              </Card>
            )}
          </div>
        )}
      </div>

      {/* Sticky action bar */}
      <div className="fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-100 px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] flex gap-2 shadow-[0_-4px_16px_rgba(15,40,90,0.06)]">
        <Btn variant="green" className="flex-1" onClick={onCall} disabled={!lead.phone}><Phone className="w-5 h-5" />Call</Btn>
        <a href={`https://wa.me/${waNumber(lead.phone)}`} target="_blank" rel="noreferrer" className="flex-1 h-12 rounded-xl bg-green-50 text-green-700 font-semibold text-[15px] inline-flex items-center justify-center gap-2"><MessageCircle className="w-5 h-5" />WhatsApp</a>
        {canEdit && <Btn className="flex-1" onClick={() => openSheet("update")}><Pencil className="w-5 h-5" />Update</Btn>}
      </div>

      {/* Update menu */}
      <BottomSheet open={sheet === "update"} onClose={() => setSheet(null)} title="Update lead">
        <div className="grid grid-cols-2 gap-2.5 pb-2">
          {[
            ["call", "Log a call", PhoneCall, "bg-emerald-50 text-emerald-600"],
            ["followup", "Complete follow-up", CheckCircle2, "bg-orange-50 text-orange-500"],
            ["date", "Next follow-up date", CalendarClock, "bg-blue-50 text-[#0F5BD7]"],
            ["stage", "Change stage", Layers, "bg-violet-50 text-violet-600"],
            ["note", "Add note", StickyNote, "bg-amber-50 text-amber-600"],
            ["lost", "Mark as lost", XCircle, "bg-rose-50 text-rose-600"],
            ...(can("receipts", "create") ? [["receipt", "New receipt", ReceiptText, "bg-sky-50 text-sky-600"]] : []),
          ].map(([k, label, Icon, tone]) => (
            <button key={k} onClick={() => (k === "receipt" ? nav(`/m/receipts/new?lead=${lead.id}`) : openSheet(k))} className="rounded-2xl border border-slate-100 p-4 text-left active:bg-slate-50">
              <span className={cn("w-10 h-10 rounded-xl grid place-items-center", tone)}><Icon className="w-5 h-5" /></span>
              <div className="text-[14px] font-semibold text-slate-800 mt-2">{label}</div>
            </button>
          ))}
        </div>
      </BottomSheet>

      <BottomSheet open={sheet === "call"} onClose={() => setSheet(null)} title="How did the call go?">
        <Field label="Note (optional)"><textarea className={textareaCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did the customer say?" /></Field>
        <div className="grid grid-cols-2 gap-2 mt-4 pb-2">
          <Btn variant="green" disabled={busy} onClick={() => logCall("connected")}><PhoneCall className="w-5 h-5" />Connected</Btn>
          <Btn variant="danger" disabled={busy} onClick={() => logCall("not_connected")}><PhoneOff className="w-5 h-5" />Not connected</Btn>
        </div>
      </BottomSheet>

      <BottomSheet open={sheet === "stage"} onClose={() => setSheet(null)} title="Change stage">
        <div className="space-y-2 pb-2">
          {STAGES.map((s) => (
            <button key={s.key} disabled={busy} onClick={() => changeStage(s.key)}
              className={cn("w-full h-12 px-4 rounded-xl text-left text-[15px] font-medium flex items-center justify-between border", lead.status === s.key ? "border-[#0F5BD7] bg-blue-50 text-[#0F5BD7]" : "border-slate-100 text-slate-800 active:bg-slate-50")}>
              {s.label}{lead.status === s.key && <CheckCircle2 className="w-5 h-5" />}
            </button>
          ))}
          <div className="text-[12px] text-slate-500 pt-1">To convert, use “Convert to Customer”. To lose, use “Mark as lost”.</div>
        </div>
      </BottomSheet>

      <BottomSheet open={sheet === "date"} onClose={() => setSheet(null)} title="Next follow-up date"
        footer={<div className="flex gap-2"><Btn variant="ghost" className="flex-1" disabled={busy} onClick={() => setFollowupDate(null)}>Clear</Btn><Btn className="flex-1" disabled={busy || !nextDate} onClick={() => setFollowupDate(nextDate)}>Save</Btn></div>}>
        <input type="date" min={today} value={nextDate} onChange={(e) => setNextDate(e.target.value)} className={inputCls} />
        <div className="flex gap-2 mt-3 flex-wrap">
          {[["Tomorrow", 1], ["In 3 days", 3], ["Next week", 7]].map(([l, n]) => {
            const d = new Date(`${today}T12:00:00+05:30`); d.setDate(d.getDate() + n);
            const v = d.toISOString().slice(0, 10);
            return <button key={l} onClick={() => setNextDate(v)} className={cn("h-9 px-3.5 rounded-full text-[13px] font-semibold border", nextDate === v ? "bg-[#0F5BD7] text-white border-[#0F5BD7]" : "border-slate-200 text-slate-600")}>{l}</button>;
          })}
        </div>
      </BottomSheet>

      <BottomSheet open={sheet === "followup"} onClose={() => setSheet(null)} title="Complete follow-up"
        footer={<Btn className="w-full" disabled={busy} onClick={completeFollowup}>{busy ? "Saving…" : "Save follow-up"}</Btn>}>
        <div className="space-y-4">
          <Field label="What happened?" required>
            <select value={outcome} onChange={(e) => setOutcome(e.target.value)} className={inputCls}>
              <option value="">Select outcome</option>
              {FOLLOWUP_OUTCOMES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="Customer response"><textarea className={textareaCls} value={response} onChange={(e) => setResponse(e.target.value)} placeholder="What did the customer say?" /></Field>
          <Field label="Next action"><input className={inputCls} value={nextAction} onChange={(e) => setNextAction(e.target.value)} placeholder="e.g. Send estimate, site visit…" /></Field>
          <Field label="Next follow-up date" required={!noMore}>
            <input type="date" min={today} disabled={noMore} value={nextDate} onChange={(e) => setNextDate(e.target.value)} className={cn(inputCls, noMore && "opacity-50")} />
          </Field>
          <label className="flex items-center gap-2.5 text-[14px] text-slate-700"><input type="checkbox" className="w-5 h-5 accent-[#0F5BD7]" checked={noMore} onChange={(e) => setNoMore(e.target.checked)} />No further follow-up</label>
        </div>
      </BottomSheet>

      <BottomSheet open={sheet === "note"} onClose={() => setSheet(null)} title="Add note"
        footer={<Btn className="w-full" disabled={busy} onClick={saveNote}>Save note</Btn>}>
        <textarea autoFocus className={textareaCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Write a note…" />
      </BottomSheet>

      <BottomSheet open={sheet === "lost"} onClose={() => setSheet(null)} title="Mark as lost"
        footer={<Btn variant="danger" className="w-full !bg-rose-600 !text-white" disabled={busy} onClick={markLost}>Move to Lost Leads</Btn>}>
        <Field label="Why is this lead lost?" required hint="Saved in the lead timeline."><textarea autoFocus className={textareaCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Budget too low, chose another vendor…" /></Field>
      </BottomSheet>

      {convertOpen && (
        <ConvertLeadWizard open={convertOpen} onOpenChange={setConvertOpen} lead={lead}
          onConverted={() => { setConvertOpen(false); toast.success("Converted to customer"); loadLead(); loadActs(); }} />
      )}
    </div>
  );
}
