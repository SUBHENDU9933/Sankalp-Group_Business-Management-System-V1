import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CheckCircle2, AlertTriangle, ReceiptText, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { convertLeadToCustomer, fetchConversionContext } from "@/services/leadService";
import { formatINR, formatDate } from "@/utils/format";
import { cn } from "@/lib/utils";

const BOOKING = ["token", "advance"];
const PURPOSE_LABEL = { token: "Token", advance: "Advance", part: "Part Payment", visit_charge: "Visit Charge", consultancy_charge: "Consultancy Charge", others: "Others" };
const STEPS = ["Customer", "Project", "Booking"];

// Lead → Customer in three steps. Nothing is saved until the last step, and then
// everything is saved together in one database transaction.
export default function ConvertLeadWizard({ open, onOpenChange, lead, onConverted }) {
  const [step, setStep] = useState(0);
  const [ctx, setCtx] = useState(null);
  const [loadingCtx, setLoadingCtx] = useState(false);
  const [saving, setSaving] = useState(false);
  const [customer, setCustomer] = useState({ name: "", phone: "", address: "", project_details: "" });
  const [project, setProject] = useState({ name: "", location: "", start_date: "", total_value: "" });

  const loadContext = async () => {
    if (!lead?.id) return;
    setLoadingCtx(true);
    try {
      const data = await fetchConversionContext(lead.id);
      setCtx(data);
      return data;
    } catch (e) {
      toast.error(e.message || "Could not load lead receipts");
      return null;
    } finally { setLoadingCtx(false); }
  };

  useEffect(() => {
    if (!open || !lead) return;
    setStep(0);
    setCustomer({
      name: (lead.name || "").trim(),
      phone: (lead.phone || "").trim(),
      address: lead.location || "",
      project_details: [lead.project_type, lead.requirement].filter(Boolean).join(" — "),
    });
    setProject({ name: `${(lead.name || "").trim().toUpperCase()} - DREAM HOME`, location: lead.location || "", start_date: "", total_value: "" });
    loadContext().then((data) => {
      const est = data?.suggestedEstimate;
      if (est?.final_amount) setProject((p) => (p.total_value ? p : { ...p, total_value: String(Math.round(Number(est.final_amount))) }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lead?.id]);

  const bookingReceipts = useMemo(() => (ctx?.receipts || []).filter((r) => BOOKING.includes(r.payment_purpose)), [ctx]);
  const otherReceipts = useMemo(() => (ctx?.receipts || []).filter((r) => !BOOKING.includes(r.payment_purpose)), [ctx]);
  const bookingTotal = bookingReceipts.reduce((s, r) => s + Number(r.amount || 0), 0);
  const hasBooking = bookingReceipts.length > 0;

  const canNext = step === 0 ? customer.name.trim() && customer.phone.trim() : step === 1 ? project.name.trim() : hasBooking;

  const submit = async () => {
    if (!hasBooking) { toast.error("A Token or Advance receipt is needed before converting"); return; }
    setSaving(true);
    try {
      const result = await convertLeadToCustomer(lead, null, {
        customer,
        project: { create: true, ...project, total_value: project.total_value ? String(Number(project.total_value)) : "" },
      });
      toast.success(`Converted to customer · ${result.receipts_linked || 0} receipt(s) linked`);
      if (result.driveWarning) toast.warning(`Customer created, but the Drive folder was not moved: ${result.driveWarning}`);
      onOpenChange(false);
      onConverted?.(result);
    } catch (e) {
      toast.error(e.message || "Convert failed");
    } finally { setSaving(false); }
  };

  const openBookingReceipt = () => window.open(`/receipts?lead=${lead.id}`, "_blank", "noopener");

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!saving) onOpenChange(v); }}>
      <DialogContent className="rounded-none border-stone-300 max-w-xl p-0" data-testid="convert-wizard">
        <DialogHeader className="px-6 pt-5 pb-3 border-b border-stone-200">
          <div className="label-uppercase">Convert to Customer</div>
          <DialogTitle className="font-display text-2xl tracking-tight">{lead?.name}</DialogTitle>
          <DialogDescription className="text-xs text-stone-500">Customer, project and receipts are saved together in the last step.</DialogDescription>
          <div className="flex gap-2 pt-3">
            {STEPS.map((label, i) => (
              <div key={label} className={cn("flex-1 h-8 flex items-center justify-center text-[11px] font-semibold uppercase tracking-wider border",
                i === step ? "bg-stone-900 text-white border-stone-900" : i < step ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-white text-stone-400 border-stone-200")}>
                {i + 1}. {label}
              </div>
            ))}
          </div>
        </DialogHeader>

        <div className="px-6 py-5 space-y-4 max-h-[60vh] overflow-y-auto">
          {step === 0 && <>
            <Field label="Customer name *"><Input value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} className="rounded-none" data-testid="convert-name" /></Field>
            <Field label="Phone *"><Input value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} className="rounded-none" data-testid="convert-phone" /></Field>
            <Field label="Address"><Input value={customer.address} onChange={(e) => setCustomer({ ...customer, address: e.target.value })} className="rounded-none" /></Field>
            <Field label="Project details"><Textarea value={customer.project_details} onChange={(e) => setCustomer({ ...customer, project_details: e.target.value })} className="rounded-none min-h-[72px]" /></Field>
          </>}

          {step === 1 && <>
            <Field label="Project name *"><Input value={project.name} onChange={(e) => setProject({ ...project, name: e.target.value })} className="rounded-none" data-testid="convert-project-name" /></Field>
            <Field label="Site location"><Input value={project.location} onChange={(e) => setProject({ ...project, location: e.target.value })} className="rounded-none" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Agreed value (₹)"><Input type="number" min="0" value={project.total_value} onChange={(e) => setProject({ ...project, total_value: e.target.value })} className="rounded-none" data-testid="convert-project-value" /></Field>
              <Field label="Start date"><Input type="date" value={project.start_date} onChange={(e) => setProject({ ...project, start_date: e.target.value })} className="rounded-none" /></Field>
            </div>
            {ctx?.suggestedEstimate && <p className="text-xs text-stone-500">Value taken from estimate {ctx.suggestedEstimate.estimate_no || ""} ({ctx.suggestedEstimate.status}) · {formatINR(ctx.suggestedEstimate.final_amount)}. You can change it.</p>}
          </>}

          {step === 2 && <>
            {loadingCtx ? <div className="text-sm text-stone-500">Checking receipts…</div> : hasBooking ? (
              <div className="border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 flex gap-2"><CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /><div>Booking advance received: <b>{formatINR(bookingTotal)}</b> in {bookingReceipts.length} receipt{bookingReceipts.length !== 1 ? "s" : ""}. These go to the new customer and project.</div></div>
            ) : (
              <div className="border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 space-y-2">
                <div className="flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /><div>No booking advance yet. A lead becomes a customer only after a <b>Token</b> or <b>Advance</b> receipt.</div></div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" className="rounded-none h-8 text-xs" onClick={openBookingReceipt} data-testid="convert-create-booking"><ReceiptText className="w-3.5 h-3.5 mr-1" />Create booking receipt<ExternalLink className="w-3 h-3 ml-1" /></Button>
                  <Button type="button" variant="ghost" className="rounded-none h-8 text-xs" onClick={loadContext}>I've added it — check again</Button>
                </div>
              </div>
            )}
            {(ctx?.receipts || []).length > 0 && (
              <div className="border border-stone-200">
                {[...bookingReceipts, ...otherReceipts].map((r) => (
                  <div key={r.id} className="flex items-center justify-between px-3 py-2 text-sm border-b last:border-b-0 border-stone-100">
                    <div><span className="font-mono text-xs text-stone-500 mr-2">{r.receipt_no}</span>{PURPOSE_LABEL[r.payment_purpose] || r.payment_purpose || "—"}<span className="text-xs text-stone-400 ml-2">{formatDate(r.created_at)}</span></div>
                    <div className="tabular-nums font-medium">{formatINR(r.amount)}</div>
                  </div>
                ))}
              </div>
            )}
            <div className="text-xs text-stone-500 space-y-1">
              <div>On convert: customer <b>{customer.name}</b> · project <b>{project.name}</b>{project.total_value ? <> · value <b>{formatINR(project.total_value)}</b></> : null}.</div>
              <div>The lead's owner and co-assignees become the customer's owner and co-assignees. The lead is locked and keeps its full timeline.</div>
            </div>
          </>}
        </div>

        <DialogFooter className="px-6 py-4 border-t border-stone-200 flex-row justify-between sm:justify-between">
          <Button variant="outline" className="rounded-none" disabled={saving} onClick={() => (step === 0 ? onOpenChange(false) : setStep(step - 1))}>{step === 0 ? "Cancel" : "Back"}</Button>
          {step < 2
            ? <Button className="rounded-none bg-stone-900 hover:bg-stone-800 text-white" disabled={!canNext} onClick={() => setStep(step + 1)} data-testid="convert-next">Next</Button>
            : <Button className="rounded-none bg-emerald-600 hover:bg-emerald-700 text-white" disabled={saving || !hasBooking} onClick={submit} data-testid="convert-submit">{saving ? "Converting…" : "Convert to Customer"}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }) {
  return <div><Label className="label-uppercase">{label}</Label><div className="mt-1.5">{children}</div></div>;
}
