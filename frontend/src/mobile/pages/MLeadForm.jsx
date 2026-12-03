import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { AlertTriangle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { createLead, updateLead, checkLeadPhone, fetchLeadById } from "@/services/leadService";
import { fetchProfiles } from "@/services/profileService";
import { LEAD_SOURCES, PROJECT_TYPES, PROPERTY_TYPES, LEAD_PRIORITIES } from "@/utils/format";
import { SubHeader, Card, Field, inputCls, textareaCls, Btn, BottomSheet, Spinner, todayIST, phoneDigits } from "@/mobile/ui";
import { cn } from "@/lib/utils";

const EMPTY = {
  name: "", phone: "", phone_secondary: "", source: "", location: "", area: "", pincode: "",
  project_type: "", property_type: "", area_sqft: "", budget: "", requirement: "", priority: "",
  next_followup_date: "", reminder_note: "", assigned_to: "",
};
const SEG_TEXT = { Active: "Active Leads", Unassigned: "Unassigned Leads", Lost: "Lost Leads", Customer: "Customer" };

export default function MLeadForm() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const nav = useNavigate();
  const { user, isAdmin } = useAuth();
  const { can } = usePermissions();
  const [v, setV] = useState({ ...EMPTY });
  const [orig, setOrig] = useState(null);
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [profiles, setProfiles] = useState([]);
  const [dup, setDup] = useState(null);
  const [more, setMore] = useState(isEdit);

  useEffect(() => {
    if (isAdmin) fetchProfiles().then((p) => setProfiles(p.filter((x) => x.is_active !== false))).catch(() => {});
  }, [isAdmin]);

  useEffect(() => {
    if (!isEdit) { setV((s) => ({ ...s, assigned_to: user?.id || "" })); return; }
    fetchLeadById(id).then((l) => {
      if (!l) { toast.error("Lead not found"); nav(-1); return; }
      setOrig(l);
      const next = { ...EMPTY };
      Object.keys(EMPTY).forEach((k) => { next[k] = l[k] ?? ""; });
      setV(next);
    }).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  }, [id, isEdit, user?.id, nav]);

  const set = (k) => (e) => setV((s) => ({ ...s, [k]: e.target.value }));
  const allowed = can("leads", isEdit ? "edit" : "create");

  const save = async (skipDup = false) => {
    if (!v.name.trim()) { toast.error("Enter the customer name (use NO NAME if unknown)"); return; }
    if (phoneDigits(v.phone).length < 10) { toast.error("Enter a valid 10-digit phone number"); return; }
    if (!v.source) { toast.error("Choose the lead source"); return; }
    const phoneChanged = !isEdit || phoneDigits(v.phone).slice(-10) !== phoneDigits(orig?.phone).slice(-10);
    if (!skipDup && phoneChanged) {
      try {
        const matches = await checkLeadPhone(v.phone, isEdit ? id : null);
        if (matches.length) { setDup(matches); return; }
      } catch (_) { /* the check never blocks saving */ }
    }
    setSaving(true);
    try {
      const payload = {
        ...v,
        name: v.name.trim(),
        budget: v.budget ? Number(v.budget) : null,
        area_sqft: v.area_sqft ? Number(v.area_sqft) : null,
        assigned_to: isAdmin ? (v.assigned_to || null) : (isEdit ? (orig?.assigned_to ?? null) : user?.id || null),
        next_followup_date: v.next_followup_date || null,
        priority: v.priority || null,
        property_type: v.property_type || null,
      };
      if (isEdit) {
        await updateLead(id, payload);
        toast.success("Lead updated");
        nav(-1);
      } else {
        const created = await createLead(payload, user.id);
        toast.success("Lead created");
        nav(`/m/leads/${created.id}`, { replace: true });
      }
    } catch (e) {
      const msg = e.message || "Failed to save lead";
      toast.error(msg.startsWith("DUPLICATE_PHONE:") ? msg.replace("DUPLICATE_PHONE:", "").trim() : msg);
    } finally { setSaving(false); }
  };

  if (loading) return <div className="min-h-screen bg-[#F3F6FB]"><SubHeader title={isEdit ? "Edit Lead" : "New Lead"} /><div className="py-20 grid place-items-center"><Spinner /></div></div>;
  if (!allowed) return <div className="min-h-screen bg-[#F3F6FB]"><SubHeader title="Lead" /><div className="p-8 text-center text-slate-500">You do not have permission to {isEdit ? "edit" : "create"} leads.</div></div>;

  return (
    <div className="min-h-screen bg-[#F3F6FB] pb-[calc(96px+env(safe-area-inset-bottom))]">
      <SubHeader title={isEdit ? "Edit Lead" : "Add New Lead"} subtitle={isEdit ? v.name : "New business enquiry"} />
      <div className="px-4 pt-4 space-y-3">
        <Card className="p-4 space-y-4">
          <Field label="Full name" required><input className={inputCls} value={v.name} onChange={set("name")} placeholder="Customer name" autoCapitalize="words" /></Field>
          <Field label="Phone number" required><input className={inputCls} value={v.phone} onChange={set("phone")} inputMode="tel" type="tel" placeholder="10-digit mobile" /></Field>
          <Field label="Lead source" required>
            <div className="flex flex-wrap gap-2">
              {LEAD_SOURCES.map((s) => (
                <button key={s} type="button" onClick={() => setV((x) => ({ ...x, source: s }))}
                  className={cn("h-9 px-3.5 rounded-full text-[13px] font-semibold border", v.source === s ? "bg-[#0F5BD7] text-white border-[#0F5BD7]" : "bg-white text-slate-600 border-slate-200")}>{s}</button>
              ))}
            </div>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Area"><input className={inputCls} value={v.area} onChange={set("area")} placeholder="e.g. New Town" /></Field>
            <Field label="City"><input className={inputCls} value={v.location} onChange={set("location")} placeholder="e.g. Kolkata" /></Field>
          </div>
          <Field label="Requirement"><textarea className={textareaCls} value={v.requirement} onChange={set("requirement")} placeholder="Modular kitchen, 3 bedrooms, false ceiling…" /></Field>
          <Field label="Priority">
            <div className="flex gap-2">
              {LEAD_PRIORITIES.map((p) => (
                <button key={p.key} type="button" onClick={() => setV((x) => ({ ...x, priority: x.priority === p.key ? "" : p.key }))}
                  className={cn("flex-1 h-10 rounded-xl text-[13px] font-semibold border", v.priority === p.key ? "bg-[#0F5BD7] text-white border-[#0F5BD7]" : "bg-white text-slate-600 border-slate-200")}>{p.label}</button>
              ))}
            </div>
          </Field>
          <Field label="Next follow-up"><input type="date" min={isEdit ? undefined : todayIST()} className={inputCls} value={v.next_followup_date} onChange={set("next_followup_date")} /></Field>
        </Card>

        {!more ? (
          <button onClick={() => setMore(true)} className="w-full h-11 text-[14px] font-semibold text-[#0F5BD7]">+ More details (budget, property, pincode…)</button>
        ) : (
          <Card className="p-4 space-y-4">
            <Field label="Additional phone"><input className={inputCls} value={v.phone_secondary} onChange={set("phone_secondary")} inputMode="tel" type="tel" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Project type"><select className={inputCls} value={v.project_type} onChange={set("project_type")}><option value="">Select</option>{PROJECT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
              <Field label="Property type"><select className={inputCls} value={v.property_type} onChange={set("property_type")}><option value="">Select</option>{PROPERTY_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Area (sq ft)"><input className={inputCls} value={v.area_sqft} onChange={set("area_sqft")} inputMode="numeric" type="number" /></Field>
              <Field label="Budget (₹)"><input className={inputCls} value={v.budget} onChange={set("budget")} inputMode="numeric" type="number" /></Field>
            </div>
            <Field label="Pincode"><input className={inputCls} value={v.pincode} onChange={set("pincode")} inputMode="numeric" maxLength={10} /></Field>
            <Field label="Reminder note"><textarea className={textareaCls} value={v.reminder_note} onChange={set("reminder_note")} /></Field>
            {isAdmin && (
              <Field label="Assign to">
                <select className={inputCls} value={v.assigned_to || ""} onChange={set("assigned_to")}>
                  <option value="">Unassigned</option>
                  {profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
                </select>
              </Field>
            )}
          </Card>
        )}
      </div>

      <div className="fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-100 px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
        <Btn className="w-full" disabled={saving} onClick={() => save(false)}>{saving ? "Saving…" : isEdit ? "Save changes" : "Save Lead"}</Btn>
      </div>

      <BottomSheet open={Boolean(dup)} onClose={() => setDup(null)} title="This phone number is already saved"
        footer={isAdmin
          ? <div className="flex gap-2"><Btn variant="ghost" className="flex-1" onClick={() => setDup(null)}>Don't save</Btn><Btn variant="orange" className="flex-1" onClick={() => { setDup(null); save(true); }}>Save anyway</Btn></div>
          : <Btn className="w-full" onClick={() => setDup(null)}>OK</Btn>}>
        <div className="space-y-2.5">
          {(dup || []).map((m) => (
            <div key={m.id} className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3">
              <div className="font-semibold text-slate-900">{m.name || "NO NAME"}</div>
              <div className="text-[13px] text-slate-600 mt-0.5">{SEG_TEXT[m.segment] || m.segment}{m.owner ? ` · ${m.owner}` : ""}</div>
            </div>
          ))}
          {isAdmin
            ? <div className="text-[13px] text-slate-500">As Admin you can still save it if this number really belongs to a different customer.</div>
            : <div className="flex gap-2 text-[14px] font-medium text-rose-700"><AlertTriangle className="w-5 h-5 shrink-0" />This lead cannot be saved again. Please inform Admin — Admin will decide.</div>}
        </div>
      </BottomSheet>
    </div>
  );
}
