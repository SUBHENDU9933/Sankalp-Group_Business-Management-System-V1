import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { X, UserPlus, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { createCustomer, updateCustomer, addCustomerAssignee, removeCustomerAssignee } from "@/services/customerService";
import { fetchProfiles } from "@/services/profileService";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";

const NO_OWNER = "__none__";
const roleOf = (p) => String(p?.role || "").toLowerCase();
const roleLabel = (p) => (["rm", "manager"].includes(roleOf(p)) ? "RM" : ["re", "executive"].includes(roleOf(p)) ? "RE" : "Admin");
const nameOf = (p) => p?.full_name || p?.email || "Unknown";

function initials(name = "?") {
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() || "").join("") || "?";
}
function Avatar({ profile }) {
  const name = nameOf(profile);
  return <span title={name} className="inline-flex w-6 h-6 items-center justify-center rounded-full border-2 border-white bg-stone-200 text-stone-700 text-[10px] font-semibold">{initials(name)}</span>;
}

// Edit a customer's details. Who owns / is co-assigned is Admin's decision only (agreed 2026-12-02):
// the owner, the co-assignees and Admin see the customer, its projects and its payments.
// Admin may also leave a customer with no owner, so that only Admin sees it.
export default function CustomerFormDialog({ open, onOpenChange, customer, profiles: profilesProp, onSaved }) {
  const { user, isAdmin } = useAuth();
  const { can } = usePermissions();
  const isEdit = Boolean(customer?.id);
  const [submitting, setSubmitting] = useState(false);
  const [team, setTeam] = useState([]);
  const [newAssignee, setNewAssignee] = useState("");
  const [loadedProfiles, setLoadedProfiles] = useState([]);
  const profiles = profilesProp?.length ? profilesProp : loadedProfiles;
  const { register, handleSubmit, reset, setValue, watch, formState: { errors } } = useForm({ defaultValues: { assigned_to: "" } });
  const assignedTo = watch("assigned_to");

  useEffect(() => {
    if (!open) return;
    if (!profilesProp?.length) fetchProfiles().then(setLoadedProfiles).catch(() => {});
    reset({
      name: customer?.name || "", phone: customer?.phone || "", address: customer?.address || "",
      project_details: customer?.project_details || "",
      assigned_to: isEdit ? (customer?.assigned_to || NO_OWNER) : (user?.id || ""),
    });
    setTeam(customer?.assignees || []); setNewAssignee("");
  }, [open, customer, reset, user?.id, isEdit, profilesProp]);

  const activeProfiles = useMemo(() => profiles.filter((p) => p.is_active !== false || p.id === customer?.assigned_to), [profiles, customer?.assigned_to]);
  const assigneeCandidates = useMemo(
    () => activeProfiles.filter((p) => p.is_active !== false && p.id !== assignedTo && !team.some((a) => (a.user_id || a.profile?.id) === p.id)),
    [activeProfiles, assignedTo, team]
  );
  const ownerProfile = profiles.find((p) => p.id === customer?.assigned_to) || customer?.assigned_profile;

  const onSubmit = async (values) => {
    if (!can("customers", isEdit ? "edit" : "create")) return;
    setSubmitting(true);
    try {
      const payload = { name: values.name, phone: values.phone, address: values.address, project_details: values.project_details };
      if (isAdmin) payload.assigned_to = values.assigned_to === NO_OWNER ? null : (values.assigned_to || null);
      if (isEdit) await updateCustomer(customer.id, payload);
      else await createCustomer(payload, user.id);
      toast.success(isEdit ? "Customer updated" : "Customer created");
      onSaved?.(); onOpenChange(false);
    } catch (e) { toast.error(e.message); } finally { setSubmitting(false); }
  };

  const addAssignee = async () => {
    if (!isAdmin || !isEdit || !newAssignee) return;
    try {
      await addCustomerAssignee(customer.id, newAssignee, user.id);
      const p = profiles.find((x) => x.id === newAssignee);
      setTeam((v) => [...v, { user_id: p.id, profile: p }]); setNewAssignee("");
      toast.success("Co-assignee added"); onSaved?.();
    } catch (e) { toast.error(e.message); }
  };
  const removeAssignee = async (a) => {
    const id = a.user_id || a.profile?.id;
    if (!isAdmin || !isEdit || !id) return;
    if (!window.confirm("Remove this co-assignee? They will no longer see this customer.")) return;
    try {
      await removeCustomerAssignee(customer.id, id);
      setTeam((v) => v.filter((x) => (x.user_id || x.profile?.id) !== id));
      toast.success("Co-assignee removed"); onSaved?.();
    } catch (e) { toast.error(e.message); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-none border-stone-300 max-w-xl p-0 max-h-[92vh] overflow-y-auto" data-testid="customer-form-dialog">
        <DialogHeader className="px-6 py-5 border-b border-stone-200">
          <div className="label-uppercase">{isEdit ? "Edit Customer" : "New Customer"}</div>
          <DialogTitle className="font-display text-2xl tracking-tight">{isEdit ? customer.name : "Add a customer"}</DialogTitle>
          <DialogDescription className="sr-only">Customer details and team.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="p-6 space-y-4">
          <div><Label className="label-uppercase">Name *</Label><Input className="rounded-none mt-1.5 border-stone-300" {...register("name", { required: true })} data-testid="customer-input-name" />{errors.name && <span className="text-xs text-rose-600">Required</span>}</div>
          <div><Label className="label-uppercase">Phone *</Label><Input className="rounded-none mt-1.5 border-stone-300" {...register("phone", { required: true })} data-testid="customer-input-phone" />{errors.phone && <span className="text-xs text-rose-600">Required</span>}</div>
          <div><Label className="label-uppercase">Address</Label><Textarea className="rounded-none mt-1.5 border-stone-300" {...register("address")} data-testid="customer-input-address" /></div>
          <div><Label className="label-uppercase">Project Details</Label><Textarea className="rounded-none mt-1.5 border-stone-300 min-h-[80px]" {...register("project_details")} data-testid="customer-input-project" /></div>

          <div className="border-t border-stone-200 pt-4 space-y-3" data-testid="customer-team">
            <div className="flex items-center justify-between">
              <Label className="label-uppercase">Team</Label>
              <span className="text-xs text-stone-400">Owner + co-assignees see this customer, its projects and payments</span>
            </div>

            {isAdmin ? (
              <div>
                <div className="text-xs text-stone-500 mb-1">Owner</div>
                <Select value={assignedTo || NO_OWNER} onValueChange={(v) => setValue("assigned_to", v)}>
                  <SelectTrigger className="rounded-none border-stone-300" data-testid="customer-owner-select"><SelectValue placeholder="Select owner" /></SelectTrigger>
                  <SelectContent className="rounded-none">
                    <SelectItem value={NO_OWNER} className="rounded-none">No owner — only Admin can see</SelectItem>
                    {activeProfiles.map((p) => <SelectItem key={p.id} value={p.id} className="rounded-none">{nameOf(p)} ({roleLabel(p)})</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="text-sm">Owner: <b>{ownerProfile ? nameOf(ownerProfile) : "Admin only"}</b></div>
            )}

            {isEdit && (
              <div>
                <div className="text-xs text-stone-500 mb-1">Co-assignees</div>
                <div className="flex flex-wrap gap-2">
                  {team.length ? team.map((a) => {
                    const p = a.profile || profiles.find((x) => x.id === a.user_id);
                    return (
                      <span key={a.user_id || p?.id} className="inline-flex items-center gap-1.5 pl-1 pr-2 py-1 bg-stone-50 border border-stone-200 rounded-full">
                        <Avatar profile={p} /><span className="text-xs max-w-[140px] truncate">{nameOf(p)}</span>
                        {isAdmin && <button type="button" onClick={() => removeAssignee(a)} className="text-stone-400 hover:text-rose-600" aria-label="Remove co-assignee"><X className="w-3.5 h-3.5" /></button>}
                      </span>
                    );
                  }) : <span className="text-xs text-stone-400">No co-assignees</span>}
                </div>
                {isAdmin && (
                  <div className="flex gap-2 mt-2">
                    <Select value={newAssignee} onValueChange={setNewAssignee}>
                      <SelectTrigger className="rounded-none flex-1" data-testid="customer-coassignee-select"><SelectValue placeholder="Add co-assignee" /></SelectTrigger>
                      <SelectContent className="rounded-none">{assigneeCandidates.map((p) => <SelectItem key={p.id} value={p.id} className="rounded-none">{nameOf(p)} ({roleLabel(p)})</SelectItem>)}</SelectContent>
                    </Select>
                    <Button type="button" variant="outline" className="rounded-none" onClick={addAssignee} disabled={!newAssignee}><UserPlus className="w-4 h-4 mr-1" />Add</Button>
                  </div>
                )}
              </div>
            )}
            {!isAdmin && <div className="text-xs text-stone-500 flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" />Only Admin can change the owner or co-assignees.</div>}
          </div>

          <DialogFooter className="-mx-6 -mb-6 px-6 py-4 border-t border-stone-200 bg-stone-50">
            <Button type="button" variant="outline" className="rounded-none border-stone-300" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={submitting || !can("customers", isEdit ? "edit" : "create")} className="rounded-none bg-stone-900 hover:bg-stone-800 text-white" data-testid="customer-form-submit">{submitting ? "Saving…" : isEdit ? "Save" : "Create"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
