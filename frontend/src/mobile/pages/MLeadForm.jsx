import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { AlertTriangle, ChevronLeft, User, Phone, MapPin, ClipboardList, CalendarClock, ChevronDown } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { createLead, updateLead, checkLeadPhone, fetchLeadById } from "@/services/leadService";
import { fetchProfiles } from "@/services/profileService";
import { LEAD_SOURCES, PROJECT_TYPES, PROPERTY_TYPES, LEAD_PRIORITIES } from "@/utils/format";
import { BottomSheet, Btn, todayIST, phoneDigits } from "@/mobile/ui";

const EMPTY = {
  name: "", phone: "", phone_secondary: "", source: "", location: "", area: "", pincode: "",
  project_type: "", property_type: "", area_sqft: "", budget: "", requirement: "", priority: "",
  next_followup_date: "", reminder_note: "", assigned_to: "",
};
const SEG_TEXT = { Active: "Active Leads", Unassigned: "Unassigned Leads", Lost: "Lost Leads", Customer: "Customer" };

// New / Edit Lead — redesigned for phones (v1.1.2). Same drawing approach that fixed
// the iPhone home-screen app going blank: own fixed scroll panel, inline styles,
// plain bordered sections, no blur, shadows or animations.
const C = { blue: "#0F5BD7", dark: "#0A2E6B", orange: "#FF8A00", text: "#0f172a", sub: "#64748b", line: "#e2e8f0", bg: "#F3F6FB" };
const input = { width: "100%", height: 50, padding: "0 14px", borderRadius: 12, border: `1px solid ${C.line}`, background: "#fff", fontSize: 16, color: C.text, outline: "none", boxSizing: "border-box" };
const area = { ...input, height: "auto", minHeight: 92, padding: "12px 14px", resize: "vertical", fontFamily: "inherit" };
const chip = (on) => ({ height: 38, padding: "0 14px", borderRadius: 999, fontSize: 14, fontWeight: 600, border: `1px solid ${on ? C.blue : C.line}`, background: on ? C.blue : "#fff", color: on ? "#fff" : "#475569" });
const Label = ({ children, req }) => <div style={{ fontSize: 13, fontWeight: 600, color: "#334155", marginBottom: 6 }}>{children}{req && <span style={{ color: "#e11d48" }}> *</span>}</div>;
const Row = ({ children, gap = 14 }) => <div style={{ display: "flex", flexDirection: "column", gap }}>{children}</div>;
const Section = ({ icon: Icon, title, children }) => (
  <div style={{ background: "#fff", border: "1px solid #e8edf5", borderRadius: 16, padding: 16, marginTop: 12 }}>
    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
      <span style={{ width: 30, height: 30, borderRadius: 9, background: "#eff6ff", color: C.blue, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon size={16} /></span>
      <span style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{title}</span>
    </div>
    <Row>{children}</Row>
  </div>
);
const Shell = ({ title, subtitle, onBack, children, footer }) => (
  <div style={{ position: "fixed", inset: 0, overflowY: "auto", WebkitOverflowScrolling: "touch", background: C.bg, zIndex: 1 }}>
    <div style={{ background: "#fff", borderBottom: "1px solid #eef2f7", paddingTop: "env(safe-area-inset-top)" }}>
      <div style={{ height: 56, display: "flex", alignItems: "center", gap: 4, padding: "0 8px" }}>
        <button type="button" onClick={onBack} aria-label="Back" style={{ width: 40, height: 40, border: 0, background: "transparent", display: "flex", alignItems: "center", justifyContent: "center" }}><ChevronLeft size={24} color={C.text} /></button>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 17, fontWeight: 700, color: C.text }}>{title}</div>
          {subtitle && <div style={{ fontSize: 12, color: C.sub, marginTop: -1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{subtitle}</div>}
        </div>
      </div>
    </div>
    <div style={{ padding: "4px 16px calc(110px + env(safe-area-inset-bottom))" }}>{children}</div>
    {footer && (
      <div style={{ position: "fixed", left: 0, right: 0, bottom: 0, background: "#fff", borderTop: "1px solid #eef2f7", padding: "12px 16px calc(12px + env(safe-area-inset-bottom))", zIndex: 2 }}>{footer}</div>
    )}
  </div>
);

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

  const title = isEdit ? "Edit Lead" : "Add New Lead";
  if (loading) return <Shell title={title} onBack={() => nav(-1)}><div style={{ padding: 40, textAlign: "center", color: C.sub }}>Loading…</div></Shell>;
  if (!allowed) return <Shell title="Lead" onBack={() => nav(-1)}><div style={{ padding: 32, textAlign: "center", color: C.sub }}>You do not have permission to {isEdit ? "edit" : "create"} leads.</div></Shell>;

  return (
    <Shell title={title} subtitle={isEdit ? v.name : "New business enquiry"} onBack={() => nav(-1)}
      footer={
        <button type="button" disabled={saving} onClick={() => save(false)}
          style={{ width: "100%", height: 52, borderRadius: 14, border: 0, background: saving ? "#93b4ee" : C.blue, color: "#fff", fontSize: 16, fontWeight: 700 }}>
          {saving ? "Saving…" : isEdit ? "Save changes" : "Save Lead"}
        </button>
      }>
      <Section icon={User} title="Customer">
        <div><Label req>Full name</Label><input style={input} value={v.name} onChange={set("name")} placeholder="Customer name (NO NAME if unknown)" autoCapitalize="words" /></div>
        <div><Label req>Phone number</Label>
          <div style={{ position: "relative" }}>
            <Phone size={18} color="#94a3b8" style={{ position: "absolute", left: 14, top: 16 }} />
            <input style={{ ...input, paddingLeft: 42 }} value={v.phone} onChange={set("phone")} inputMode="tel" type="tel" placeholder="10-digit mobile" />
          </div>
        </div>
        <div><Label req>Lead source</Label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {LEAD_SOURCES.map((s) => <button key={s} type="button" style={chip(v.source === s)} onClick={() => setV((x) => ({ ...x, source: s }))}>{s}</button>)}
          </div>
        </div>
      </Section>

      <Section icon={MapPin} title="Location">
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div><Label>Area</Label><input style={input} value={v.area} onChange={set("area")} placeholder="e.g. New Town" /></div>
          <div><Label>City</Label><input style={input} value={v.location} onChange={set("location")} placeholder="e.g. Kolkata" /></div>
        </div>
      </Section>

      <Section icon={ClipboardList} title="Requirement">
        <div><Label>What does the customer want?</Label><textarea style={area} value={v.requirement} onChange={set("requirement")} placeholder="Modular kitchen, 3 bedrooms, false ceiling…" /></div>
        <div><Label>Priority</Label>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${LEAD_PRIORITIES.length}, 1fr)`, gap: 8 }}>
            {LEAD_PRIORITIES.map((p) => <button key={p.key} type="button" style={{ ...chip(v.priority === p.key), borderRadius: 12 }} onClick={() => setV((x) => ({ ...x, priority: x.priority === p.key ? "" : p.key }))}>{p.label}</button>)}
          </div>
        </div>
      </Section>

      <Section icon={CalendarClock} title="Follow-up">
        <div><Label>Next follow-up date</Label><input type="date" style={input} min={isEdit ? undefined : todayIST()} value={v.next_followup_date} onChange={set("next_followup_date")} /></div>
        <div><Label>Reminder note</Label><input style={input} value={v.reminder_note} onChange={set("reminder_note")} placeholder="e.g. Call after 6 pm" /></div>
      </Section>

      <button type="button" onClick={() => setMore((m) => !m)}
        style={{ width: "100%", height: 48, marginTop: 12, borderRadius: 12, border: `1px dashed #bfdbfe`, background: "#fff", color: C.blue, fontSize: 14, fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
        {more ? "Hide extra details" : "More details (budget, property, pincode…)"}
        <ChevronDown size={16} style={{ transform: more ? "rotate(180deg)" : "none" }} />
      </button>
      {more && (
        <Section icon={ClipboardList} title="More details">
          <div><Label>Additional phone</Label><input style={input} value={v.phone_secondary} onChange={set("phone_secondary")} inputMode="tel" type="tel" /></div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div><Label>Project type</Label><select style={input} value={v.project_type} onChange={set("project_type")}><option value="">Select</option>{PROJECT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
            <div><Label>Property type</Label><select style={input} value={v.property_type} onChange={set("property_type")}><option value="">Select</option>{PROPERTY_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div><Label>Area (sq ft)</Label><input style={input} value={v.area_sqft} onChange={set("area_sqft")} inputMode="numeric" type="number" /></div>
            <div><Label>Budget (₹)</Label><input style={input} value={v.budget} onChange={set("budget")} inputMode="numeric" type="number" /></div>
          </div>
          <div><Label>Pincode</Label><input style={input} value={v.pincode} onChange={set("pincode")} inputMode="numeric" maxLength={10} /></div>
          {isAdmin && (
            <div><Label>Assign to</Label>
              <select style={input} value={v.assigned_to || ""} onChange={set("assigned_to")}>
                <option value="">Unassigned</option>
                {profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
              </select>
            </div>
          )}
        </Section>
      )}

      <BottomSheet open={Boolean(dup)} onClose={() => setDup(null)} title="This phone number is already saved"
        footer={isAdmin
          ? <div style={{ display: "flex", gap: 8 }}><Btn variant="ghost" className="flex-1" onClick={() => setDup(null)}>Don't save</Btn><Btn variant="orange" className="flex-1" onClick={() => { setDup(null); save(true); }}>Save anyway</Btn></div>
          : <Btn className="w-full" onClick={() => setDup(null)}>OK</Btn>}>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {(dup || []).map((m) => (
            <div key={m.id} style={{ border: "1px solid #fde68a", background: "#fffbeb", borderRadius: 12, padding: "12px 14px" }}>
              <div style={{ fontWeight: 600, color: C.text }}>{m.name || "NO NAME"}</div>
              <div style={{ fontSize: 13, color: "#475569", marginTop: 2 }}>{SEG_TEXT[m.segment] || m.segment}{m.owner ? ` · ${m.owner}` : ""}</div>
            </div>
          ))}
          {isAdmin
            ? <div style={{ fontSize: 13, color: C.sub }}>As Admin you can still save it if this number really belongs to a different customer.</div>
            : <div style={{ display: "flex", gap: 8, fontSize: 14, fontWeight: 500, color: "#be123c" }}><AlertTriangle size={20} style={{ flexShrink: 0 }} />This lead cannot be saved again. Please inform Admin — Admin will decide.</div>}
        </div>
      </BottomSheet>
    </Shell>
  );
}
