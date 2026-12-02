import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LEAD_SOURCES, PROJECT_TYPES, PROPERTY_TYPES, LEAD_PRIORITIES } from "@/utils/format";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { createLead, updateLead, checkLeadPhone } from "@/services/leadService";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { fetchProfiles } from "@/services/profileService";
import { toast } from "sonner";

const SEG_LABEL = { Active: "Active Leads", Unassigned: "Unassigned Leads", Lost: "Lost Leads", Customer: "Customer" };
const SEG_CLS = { Active: "bg-emerald-50 text-emerald-800 border-emerald-300", Unassigned: "bg-sky-50 text-sky-800 border-sky-300", Lost: "bg-stone-100 text-stone-700 border-stone-300", Customer: "bg-violet-50 text-violet-800 border-violet-300" };
const whoLine = (m) => {
  const who = m.owner ? `${m.owner}${m.owner_role ? ` (${m.owner_role})` : ""}` : null;
  if (m.segment === "Unassigned") return "Nobody has claimed it yet";
  if (m.segment === "Lost") return who ? `Was handled by ${who}` : "No previous owner";
  if (m.segment === "Customer") return who ? `Customer owner: ${who}` : "Converted to customer";
  return who ? `Handled by ${who}` : "No owner";
};

const inputCls = "rounded-none mt-1.5 border-stone-300 focus-visible:ring-2 focus-visible:ring-stone-900 focus-visible:ring-offset-0";

export default function LeadFormDialog({ open, onOpenChange, lead, onSaved }) {
  const { user, isAdmin } = useAuth();
  const { can } = usePermissions();
  const isEdit = Boolean(lead?.id);
  const allowed = can("leads", isEdit ? "edit" : "create");
  const [profiles, setProfiles] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  // Duplicate-phone warning: { matches, values } while the popup is open
  const [dupWarn, setDupWarn] = useState(null);
  const { register, handleSubmit, reset, setValue, watch, formState: { errors } } = useForm();

  useEffect(() => {
    if (!open) return;
    fetchProfiles().then(setProfiles).catch(() => {});
    reset({
      name: lead?.name || "", phone: lead?.phone || "", phone_secondary: lead?.phone_secondary || "",
      location: lead?.location || "", area: lead?.area || "", pincode: lead?.pincode || "",
      project_type: lead?.project_type || "", property_type: lead?.property_type || "", area_sqft: lead?.area_sqft || "",
      budget: lead?.budget || "", requirement: lead?.requirement || "",
      assigned_to: lead?.assigned_to || (isEdit ? "" : (user?.id || "")), source: lead?.source || "",
      priority: lead?.priority || "", next_followup_date: lead?.next_followup_date || "",
      last_contact_date: lead?.last_contact_date || "", reminder_note: lead?.reminder_note || "",
    });
  }, [open, lead, reset, isEdit, user?.id]);

  const onSubmit = async (values, { skipDupCheck = false } = {}) => {
    if (!allowed) {
      toast.error(`You do not have permission to ${isEdit ? "edit" : "create"} leads`);
      return;
    }
    if (!values.source) {
      toast.error("Please choose the Lead Source");
      return;
    }
    const phoneChanged = !isEdit || String(values.phone || "").replace(/\D/g, "").slice(-10) !== String(lead?.phone || "").replace(/\D/g, "").slice(-10);
    if (!skipDupCheck && phoneChanged) {
      try {
        const matches = await checkLeadPhone(values.phone, isEdit ? lead.id : null);
        if (matches.length) { setDupWarn({ matches, values }); return; }
      } catch (_e) { /* the check must never block saving */ }
    }
    setSubmitting(true);
    try {
      const payload = {
        ...values,
        budget: values.budget ? Number(values.budget) : null,
        area_sqft: values.area_sqft ? Number(values.area_sqft) : null,
        assigned_to: isAdmin ? (values.assigned_to || null) : (values.assigned_to || user?.id || null),
        next_followup_date: values.next_followup_date || null,
        last_contact_date: values.last_contact_date || null,
        priority: values.priority || null,
        property_type: values.property_type || null,
      };
      if (isEdit) {
        await updateLead(lead.id, payload);
        toast.success("Lead updated");
      } else {
        await createLead(payload, user.id);
        toast.success("Lead created");
      }
      onSaved?.();
      onOpenChange(false);
    } catch (e) {
      const msg = e.message || "Failed to save lead";
      toast.error(msg.startsWith("DUPLICATE_PHONE:") ? msg.replace("DUPLICATE_PHONE:", "").trim() : msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-none border-stone-300 max-w-3xl p-0 max-h-[92vh] overflow-y-auto" data-testid="lead-form-dialog">
        <DialogHeader className="px-6 py-5 border-b border-stone-200">
          <div className="label-uppercase">{isEdit ? "Edit Lead" : "New Lead"}</div>
          <DialogTitle className="font-display text-2xl tracking-tight">{isEdit ? lead.name : "Add a new business enquiry"}</DialogTitle>
          <DialogDescription className="sr-only">Lead intake form. Capture contact, location, project requirements and follow-up tracking.</DialogDescription>
        </DialogHeader>
        {!allowed ? (
          <div className="p-8 text-center text-sm text-stone-500" data-testid="lead-form-denied">You do not have permission to {isEdit ? "edit" : "create"} leads.</div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="grid md:grid-cols-2 gap-0 grid-divider-x">
            <div className="p-6 space-y-4">
              <div><Label className="label-uppercase">Name *</Label><Input className={inputCls} {...register("name", { required: true })} data-testid="lead-input-name" />{errors.name && <span className="text-xs text-rose-600 mt-1">Required</span>}</div>
              <div className="grid grid-cols-2 gap-3"><div><Label className="label-uppercase">Phone *</Label><Input className={inputCls} {...register("phone", { required: true })} data-testid="lead-input-phone" />{errors.phone && <span className="text-xs text-rose-600 mt-1">Required</span>}</div><div><Label className="label-uppercase">Additional Phone</Label><Input className={inputCls} {...register("phone_secondary")} data-testid="lead-input-phone-secondary" /></div></div>
              <div><Label className="label-uppercase">Location (City)</Label><Input className={inputCls} {...register("location")} data-testid="lead-input-location" placeholder="e.g. Kolkata" /></div>
              <div className="grid grid-cols-2 gap-3"><div><Label className="label-uppercase">Area</Label><Input className={inputCls} {...register("area")} data-testid="lead-input-area" placeholder="e.g. New Town" /></div><div><Label className="label-uppercase">Pincode</Label><Input className={inputCls} {...register("pincode")} data-testid="lead-input-pincode" maxLength={10} /></div></div>
              <div className="grid grid-cols-2 gap-3"><div><Label className="label-uppercase">Project Type</Label><Select value={watch("project_type") || ""} onValueChange={(v) => setValue("project_type", v)}><SelectTrigger className="rounded-none mt-1.5 border-stone-300" data-testid="lead-select-project-type"><SelectValue placeholder="Select" /></SelectTrigger><SelectContent className="rounded-none">{PROJECT_TYPES.map((t) => <SelectItem key={t} value={t} className="rounded-none">{t}</SelectItem>)}</SelectContent></Select></div><div><Label className="label-uppercase">Property Type</Label><Select value={watch("property_type") || ""} onValueChange={(v) => setValue("property_type", v)}><SelectTrigger className="rounded-none mt-1.5 border-stone-300" data-testid="lead-select-property-type"><SelectValue placeholder="Select" /></SelectTrigger><SelectContent className="rounded-none">{PROPERTY_TYPES.map((t) => <SelectItem key={t} value={t} className="rounded-none">{t}</SelectItem>)}</SelectContent></Select></div></div>
              <div className="grid grid-cols-2 gap-3"><div><Label className="label-uppercase">Area (sq ft)</Label><Input type="number" className={inputCls} {...register("area_sqft")} data-testid="lead-input-area-sqft" /></div><div><Label className="label-uppercase">Budget (₹)</Label><Input type="number" className={inputCls} {...register("budget")} data-testid="lead-input-budget" /></div></div>
            </div>
            <div className="p-6 space-y-4">
              <div><Label className="label-uppercase">Requirement</Label><Textarea className={`${inputCls} min-h-[90px]`} {...register("requirement")} data-testid="lead-input-requirement" placeholder="Modular kitchen, 3 bedrooms, false ceiling…" /></div>
              <div><Label className="label-uppercase">Assign To {isAdmin ? "(RM)" : "(You)"}</Label><Select value={watch("assigned_to") || ""} onValueChange={(v) => setValue("assigned_to", v)} disabled={!isAdmin}><SelectTrigger className="rounded-none mt-1.5 border-stone-300 disabled:opacity-100 disabled:bg-stone-50" data-testid="lead-select-assignee"><SelectValue placeholder="Unassigned" /></SelectTrigger><SelectContent className="rounded-none">{profiles.map((p) => <SelectItem key={p.id} value={p.id} className="rounded-none">{p.full_name || p.email} <span className="text-stone-500 ml-1">({p.role})</span></SelectItem>)}</SelectContent></Select>{!isAdmin && <div className="text-[10px] tracking-widest uppercase text-stone-400 mt-1.5">Auto-assigned to you. Admin can reassign.</div>}</div>
              <div className="grid grid-cols-2 gap-3"><div><Label className="label-uppercase">Lead Source *</Label><Select value={watch("source") || ""} onValueChange={(v) => setValue("source", v)}><SelectTrigger className="rounded-none mt-1.5 border-stone-300" data-testid="lead-select-source"><SelectValue placeholder="Select" /></SelectTrigger><SelectContent className="rounded-none">{LEAD_SOURCES.map((t) => <SelectItem key={t} value={t} className="rounded-none">{t}</SelectItem>)}</SelectContent></Select></div><div><Label className="label-uppercase">Priority</Label><Select value={watch("priority") || ""} onValueChange={(v) => setValue("priority", v)}><SelectTrigger className="rounded-none mt-1.5 border-stone-300" data-testid="lead-select-priority"><SelectValue placeholder="Select" /></SelectTrigger><SelectContent className="rounded-none">{LEAD_PRIORITIES.map((p) => <SelectItem key={p.key} value={p.key} className="rounded-none">{p.label}</SelectItem>)}</SelectContent></Select></div></div>
              <div className="grid grid-cols-2 gap-3"><div><Label className="label-uppercase">Next Follow-up</Label><Input type="date" className={inputCls} {...register("next_followup_date")} data-testid="lead-input-followup" /></div><div><Label className="label-uppercase">Last Contact</Label><Input type="date" className={inputCls} {...register("last_contact_date")} data-testid="lead-input-last-contact" /></div></div>
              <div><Label className="label-uppercase">Reminder Notes</Label><Textarea className={`${inputCls} min-h-[80px]`} {...register("reminder_note")} data-testid="lead-input-reminder" /></div>
            </div>
            <DialogFooter className="md:col-span-2 px-6 py-4 border-t border-stone-200 bg-stone-50 flex-row justify-end gap-2"><Button type="button" variant="outline" className="rounded-none border-stone-300 hover:bg-stone-100" onClick={() => onOpenChange(false)} data-testid="lead-form-cancel">Cancel</Button><Button type="submit" disabled={submitting} className="rounded-none bg-stone-900 hover:bg-stone-800 text-white" data-testid="lead-form-submit">{submitting ? "Saving…" : isEdit ? "Save Changes" : "Create Lead"}</Button></DialogFooter>
          </form>
        )}
      </DialogContent>
      <AlertDialog open={Boolean(dupWarn)} onOpenChange={(o) => { if (!o) setDupWarn(null); }}>
        <AlertDialogContent className="rounded-none border-stone-300 max-w-lg" data-testid="lead-duplicate-warning">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-xl">This phone number is already saved</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-stone-700">
                {(dupWarn?.matches || []).map((m) => (
                  <div key={m.id} className="border border-amber-300 bg-amber-50 px-3 py-2.5">
                    <div className="font-semibold text-stone-900">{m.name || "NO NAME"}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                      <span className={`px-1.5 py-0.5 border font-semibold uppercase tracking-wider text-[10px] ${SEG_CLS[m.segment] || ""}`}>{SEG_LABEL[m.segment] || m.segment}</span>
                      <span>{whoLine(m)}</span>
                    </div>
                    {m.co_assignees?.length ? <div className="text-xs text-stone-500 mt-0.5">Co-assigned: {m.co_assignees.join(", ")}</div> : null}
                    <div className="text-xs text-stone-500 mt-0.5">Saved since {new Date(m.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</div>
                  </div>
                ))}
                {isAdmin
                  ? <div className="text-xs text-stone-500">As Admin you can still save it, e.g. when this number really belongs to a different customer.</div>
                  : <div className="text-sm font-medium text-rose-700" data-testid="lead-duplicate-inform-admin">This lead cannot be saved again. Please inform Admin — Admin will decide.</div>}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-none" data-testid="lead-duplicate-cancel">{isAdmin ? "Don't save" : "OK"}</AlertDialogCancel>
            {isAdmin && <AlertDialogAction className="rounded-none bg-amber-600 hover:bg-amber-700" data-testid="lead-duplicate-save-anyway" onClick={() => { const v = dupWarn?.values; setDupWarn(null); if (v) onSubmit(v, { skipDupCheck: true }); }}>Save anyway</AlertDialogAction>}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
