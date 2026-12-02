import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { fetchReceiptById, fetchReceiptAttachments } from "@/services/receiptService";
import { Button } from "@/components/ui/button";
import { formatINR, formatDate } from "@/utils/format";
import { Printer, ArrowLeft, ShieldCheck, User as UserIcon, Clock, CalendarDays, Phone, Globe, MapPin, FileText, Coins, BookOpen, Layers, Wallet, Briefcase, Hash, NotebookPen, ScanLine } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { SANKALP_TAGLINE_BN, SANKALP_CONTACT } from "@/lib/brand";
import logo from "@/assets/receipt/sankalp-logo.png";
import headerRoom from "@/assets/receipt/header-room.jpg";

const NAVY = "#0B2D6B";
const ORANGE = "#F26A1B";
const GOLD = "#E8B04A";
// Receipt-only phone number (agreed with Subhendu 2026-12-03). Other pages keep SANKALP_CONTACT.phone.
const RECEIPT_PHONE = "+91 9748297025";

const numToWords = (num) => {
  if (num == null || isNaN(num)) return "";
  const a = ["","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten","Eleven","Twelve","Thirteen","Fourteen","Fifteen","Sixteen","Seventeen","Eighteen","Nineteen"];
  const b = ["","","Twenty","Thirty","Forty","Fifty","Sixty","Seventy","Eighty","Ninety"];
  const w = (n) => {
    if (n < 20) return a[n];
    if (n < 100) return b[Math.floor(n/10)] + (n%10 ? " " + a[n%10] : "");
    if (n < 1000) return a[Math.floor(n/100)] + " Hundred" + (n%100 ? " " + w(n%100) : "");
    if (n < 100000) return w(Math.floor(n/1000)) + " Thousand" + (n%1000 ? " " + w(n%1000) : "");
    if (n < 10000000) return w(Math.floor(n/100000)) + " Lakh" + (n%100000 ? " " + w(n%100000) : "");
    return w(Math.floor(n/10000000)) + " Crore" + (n%10000000 ? " " + w(n%10000000) : "");
  };
  const i = Math.floor(num); const p = Math.round((num - i) * 100);
  let s = w(i) + " Rupees";
  if (p) s += " and " + w(p) + " Paise";
  return s + " Only";
};

// One labelled line of the main box: icon, bold label, value on an underline.
const Field = ({ icon: I, label, children, bold, stacked }) => (
  <div className={`flex ${stacked ? "items-start" : "items-center"} gap-2 py-1`}>
    <I className="w-[18px] h-[18px] shrink-0" style={{ color: ORANGE }} />
    <div className={`flex-1 border-b border-slate-300 pb-1 ${stacked ? "" : "flex items-baseline gap-1.5 flex-wrap"}`}>
      <span className="font-bold whitespace-nowrap">{label}</span>
      {stacked ? <div>{children}</div> : <span className={bold ? "font-bold uppercase" : ""}>{children}</span>}
    </div>
  </div>
);

// Round radio: navy with a white tick when chosen.
const Radio = ({ label, checked }) => (
  <span className="inline-flex items-center gap-1.5">
    <span className="w-[16px] h-[16px] rounded-full border-[1.5px] grid place-items-center" style={{ borderColor: NAVY, background: checked ? NAVY : "#fff" }}>
      {checked && <svg width="9" height="9" viewBox="0 0 10 10"><path d="M1.5 5.2 L4 7.5 L8.5 2.5" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" /></svg>}
    </span>
    <span className="text-[12px] tracking-wide">{label}</span>
  </span>
);

// Coloured slanted title tab at the top of a card.
const TabTitle = ({ color, icon: I, children }) => (
  <div className="flex justify-center -mx-4">
    <div className="text-white font-display font-extrabold text-[14px] tracking-wide px-6 py-1.5 inline-flex items-center gap-2"
      style={{ background: color, clipPath: "polygon(4% 0,100% 0,96% 100%,0 100%)", borderBottom: `3px solid ${GOLD}` }}>
      <I className="w-4 h-4" />{children}
    </div>
  </div>
);

export default function ReceiptPrintPage() {
  const { id } = useParams();
  const [receipt, setReceipt] = useState(null);
  const [attachments, setAttachments] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchReceiptById(id).then((r) => {
      setReceipt(r);
      if (r?.id) fetchReceiptAttachments(r.id).then(setAttachments).catch(() => {});
    }).finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="p-12 text-center text-slate-500">Loading receipt…</div>;
  if (!receipt) return <div className="p-12 text-center text-slate-500">Receipt not found.</div>;

  const verifyUrl = `${window.location.origin}/verify/${receipt.receipt_uid || receipt.id}`;
  const receiptId = `${(receipt.si_no || "").split("/")[0] || "2026CR"}-${(receipt.receipt_no || "").replace(/^SG-/, "")}-${receipt.receipt_uid || ""}`;
  const dt = new Date(receipt.created_at);
  const dd = String(dt.getDate()).padStart(2,"0");
  const mm = String(dt.getMonth()+1).padStart(2,"0");
  const yy = dt.getFullYear();
  const time = dt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

  return (
    <div className="min-h-screen bg-slate-100 py-6 px-4 print:p-0 print:bg-white">
      {/* Toolbar */}
      <div className="max-w-[210mm] mx-auto flex items-center justify-between mb-3 no-print">
        <Button variant="outline" className="rounded-lg" onClick={() => window.close()} data-testid="receipt-back-button">
          <ArrowLeft className="w-4 h-4 mr-1" />Close
        </Button>
        <Link to={`/verify/${receipt.receipt_uid || receipt.id}`} className="text-sm text-blue-700 hover:underline no-print" target="_blank" rel="noreferrer">
          Verification Link →
        </Link>
        <Button className="rounded-lg bg-blue-700 hover:bg-blue-800 text-white" onClick={() => window.print()} data-testid="receipt-print-button">
          <Printer className="w-4 h-4 mr-1" />Print / Save as PDF
        </Button>
      </div>

      {/* A4 Receipt page — premium design (2026-12) */}
      <div className="receipt-a4 rcp mx-auto bg-white print-page shadow-xl print:shadow-none border border-slate-200 print:border-none relative overflow-hidden flex flex-col" data-testid="receipt-print-document">
        {/* HEADER */}
        <div className="relative h-[170px] shrink-0">
          <img src={headerRoom} alt="" className="absolute top-0 right-0 h-[168px] w-[300px] object-cover" />
          <div className="absolute inset-y-0 right-[250px] w-[90px] bg-gradient-to-r from-white to-transparent" />
          {/* top-left swoosh */}
          <svg className="absolute top-0 left-0" width="150" height="110" viewBox="0 0 150 110" aria-hidden="true">
            <path d="M0 0 H150 C90 10 40 45 0 110 Z" fill={NAVY} />
            <path d="M0 0 H105 C60 12 25 40 0 80 Z" fill={ORANGE} opacity="0.95" />
          </svg>
          <div className="absolute left-[44px] top-[30px] flex items-center gap-5">
            <img src={logo} alt="Sankalp Interior Solution" className="h-[92px] w-auto" />
            <div className="w-[2px] h-[86px] bg-slate-800/80" />
            <div>
              <div className="font-display font-extrabold leading-[1.05] text-[25px] tracking-tight" style={{ color: NAVY }}>SANKALP GROUP &amp;<br />BUSINESS SOLUTIONS</div>
              <div className="mt-2 inline-block rounded-md px-3 py-1 font-bengali font-bold text-white text-[15px]" style={{ background: ORANGE }}>“{SANKALP_TAGLINE_BN}।”</div>
            </div>
          </div>
          {/* bottom waves of the header */}
          <svg className="absolute bottom-0 left-0 w-full" height="44" viewBox="0 0 794 44" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 30 C200 6 420 40 794 4 V44 H0 Z" fill="#fff" />
            <path d="M0 33 C220 12 430 42 794 8" stroke={NAVY} strokeWidth="5" fill="none" />
            <path d="M0 38 C230 18 450 46 794 14" stroke={ORANGE} strokeWidth="3" fill="none" />
            <path d="M120 42 C300 26 520 46 794 22" stroke={GOLD} strokeWidth="2" fill="none" />
          </svg>
        </div>

        <div className="relative z-10 px-7 flex-1 flex flex-col">
          {/* DATE + SI NO */}
          <div className="grid grid-cols-[1fr_auto_1fr] items-center mt-1 text-[15px] text-slate-900">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-5 h-5" style={{ color: NAVY }} />
              <span className="font-bold">Date:</span>
              <span className="tracking-[0.2em] border-b border-slate-700 px-0.5">{dd[0]} {dd[1]}</span><span>/</span>
              <span className="tracking-[0.2em] border-b border-slate-700 px-0.5">{mm[0]} {mm[1]}</span><span>/</span>
              <span className="font-bold">{yy}</span>
            </div>
            <div className="w-[2px] h-7 bg-slate-800 mx-4" />
            <div className="flex items-center gap-2 justify-end">
              <FileText className="w-5 h-5" style={{ color: NAVY }} />
              <span className="font-bold">SI No:</span>
              <span className="tracking-wide">{receipt.si_no || `${yy}CR/${mm}/00X/${(receipt.receipt_uid || "____").slice(0,4)}`}</span>
            </div>
          </div>

          {/* PAYMENT RECEIPT RIBBON */}
          <div className="flex items-center justify-center gap-3 mt-3">
            <div className="h-[2px] flex-1" style={{ background: `linear-gradient(to right, transparent, ${ORANGE})` }} />
            <svg width="22" height="44" viewBox="0 0 22 44" aria-hidden="true"><path d="M22 0 L4 22 L22 44 H12 L0 22 L12 0 Z" fill={ORANGE} /></svg>
            <div className="text-white font-display font-extrabold text-[26px] tracking-wide px-8 py-1.5 -mx-3" style={{ background: NAVY, clipPath: "polygon(4% 0,96% 0,100% 50%,96% 100%,4% 100%,0 50%)" }}>PAYMENT RECEIPT</div>
            <svg width="22" height="44" viewBox="0 0 22 44" aria-hidden="true"><path d="M0 0 L18 22 L0 44 H10 L22 22 L10 0 Z" fill={ORANGE} /></svg>
            <div className="h-[2px] flex-1" style={{ background: `linear-gradient(to left, transparent, ${ORANGE})` }} />
          </div>

          {/* MAIN BOX */}
          <div className="mt-3 rounded-xl border-2 px-4 py-3 text-[13px] text-slate-900" style={{ borderColor: ORANGE }}>
            <div className="grid grid-cols-2 gap-x-6">
              <Field icon={UserIcon} label="Customer Name:" bold>
                {receipt.customer?.name || receipt.lead?.name || ""}
                {!receipt.customer && receipt.lead && <span className="font-normal normal-case ml-1" style={{ color: ORANGE }}>(Lead)</span>}
              </Field>
              <Field icon={Coins} label="Amount Received (₹):">
                <span className="font-extrabold text-[17px]" style={{ color: "#1D4ED8" }}>{formatINR(receipt.amount)}</span>
              </Field>
              <Field icon={MapPin} label="Address:">{receipt.customer?.address || receipt.lead?.location || ""}</Field>
              <Field icon={BookOpen} label="Amount in Words:" stacked>{numToWords(Number(receipt.amount))}</Field>
            </div>
            <Field icon={Layers} label="Project / Work / Job Details:">{receipt.project?.project_name || receipt.customer?.project_details || ""}</Field>

            <div className="border-t border-slate-300 mt-2 pt-2.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-2 items-center">
              <Wallet className="w-[18px] h-[18px]" style={{ color: ORANGE }} />
              <div className="flex items-center flex-wrap gap-x-3 gap-y-2">
                <span className="font-bold">Payment Method:</span>
                <Radio label="CASH" checked={receipt.payment_mode === "cash"} />
                <Radio label="UPI" checked={receipt.payment_mode === "upi"} />
                <Radio label="TRANSFER" checked={receipt.payment_mode === "bank"} />
                <span className="inline-flex items-center gap-1.5 ml-3"><Briefcase className="w-[18px] h-[18px]" style={{ color: ORANGE }} /><span className="font-bold">Payment Purpose:</span></span>
                <Radio label="ADVANCE" checked={receipt.payment_purpose === "advance"} />
                <Radio label="TOKEN" checked={receipt.payment_purpose === "token"} />
                <Radio label="PART" checked={receipt.payment_purpose === "part"} />
                <Radio label="VISIT CHARGE" checked={receipt.payment_purpose === "visit_charge"} />
                <Radio label="CONSULTANCY CHARGE" checked={receipt.payment_purpose === "consultancy_charge"} />
                <Radio label="OTHERS" checked={receipt.payment_purpose === "others"} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-x-6 mt-1">
              <Field icon={Hash} label="Transaction Ref No.:">{receipt.transaction_ref || ""}</Field>
              <Field icon={NotebookPen} label="Notes:">{receipt.note || ""}</Field>
            </div>
          </div>

          {/* RECEIVED BY + QR */}
          <div className="grid grid-cols-2 gap-4 mt-3">
            <div className="rounded-xl border-2 border-blue-200 px-4 pb-3 pt-0 bg-gradient-to-br from-blue-50 to-white relative overflow-hidden">
              <TabTitle color={NAVY} icon={UserIcon}>RECEIVED / GENERATED BY</TabTitle>
              <div className="mt-3 space-y-2 text-[13px]">
                {[[UserIcon, "Name", receipt.creator?.full_name || receipt.creator?.email || ""], [Clock, "Time", time], [CalendarDays, "Date", formatDate(receipt.created_at)]].map(([I, l, v]) => (
                  <div key={l} className="flex items-center gap-2">
                    <I className="w-4 h-4 shrink-0" style={{ color: NAVY }} />
                    <span className="font-semibold w-11">{l}</span><span>:</span>
                    <span className="border-b border-slate-300 flex-1 pb-0.5 pl-2">{v}</span>
                  </div>
                ))}
              </div>
              <div className="mt-3 border-t border-blue-200 pt-2.5 flex items-start gap-2.5 relative">
                <ShieldCheck className="w-8 h-8 shrink-0" style={{ color: NAVY }} />
                <div>
                  <div className="font-display font-extrabold text-[14px] tracking-wide" style={{ color: "#1D4ED8" }}>SECURE &amp; VERIFIED</div>
                  <div className="text-[10.5px] text-slate-700 leading-snug pr-8">This receipt contains encrypted data verifiable via the QR. Any tampering will invalidate the receipt.</div>
                </div>
                <ShieldCheck className="absolute right-0 bottom-0 w-9 h-9 text-blue-200" />
              </div>
            </div>

            <div className="rounded-xl border-2 border-orange-200 px-4 pb-3 pt-0 bg-gradient-to-br from-orange-50 to-white text-center">
              <TabTitle color={ORANGE} icon={ScanLine}>AUTHENTICATE THIS RECEIPT</TabTitle>
              <div className="text-[11px] text-slate-700 mt-2 leading-snug">Scan QR code to verify the authenticity<br />of this receipt and view full details.</div>
              <div className="flex justify-center mt-2">
                <div className="bg-white p-1.5 rounded-lg border-2" style={{ borderColor: ORANGE }}>
                  <QRCodeSVG value={verifyUrl} size={92} level="H" includeMargin={false} />
                </div>
              </div>
              <div className="text-[13px] mt-1.5">
                <span className="font-bold">Receipt ID:</span> <span className="font-extrabold tracking-wide" style={{ color: ORANGE }}>{receiptId}</span>
              </div>
              <div className="text-[10.5px] text-slate-700">Keep this receipt safe for future reference.</div>
            </div>
          </div>

          {/* TERMS */}
          <div className="mt-3 rounded-xl border border-dashed px-4 py-2.5 text-[11px] text-slate-800 leading-snug" style={{ borderColor: ORANGE }}>
            <ul className="space-y-0.5">
              {[
                "The amount received shall be adjusted against the final project billing.",
                "Advance / Token / Part amount is strictly non-refundable and shall be adjusted against completed work, materials procured, or custom-made items.",
                "Final billing shall be done based on actual site measurement and executed scope of work.",
                "This receipt is for record purposes only — GST is not included. If the Client requests a GST Invoice, applicable GST shall be applied extra.",
              ].map((t) => (
                <li key={t} className="flex gap-2"><span className="mt-[5px] w-[7px] h-[7px] rounded-full shrink-0" style={{ background: ORANGE }} /><span>{t}</span></li>
              ))}
            </ul>
          </div>

          {/* FOOTER PILL */}
          <div className="mt-3 rounded-full px-6 py-2.5 grid grid-cols-[1fr_auto_1fr] items-center text-white border-[3px]" style={{ background: `linear-gradient(90deg, ${NAVY}, #12398F)`, borderColor: GOLD }}>
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full grid place-items-center shrink-0" style={{ background: GOLD }}><Phone className="w-5 h-5" style={{ color: NAVY }} /></div>
              <div>
                <div className="text-[11px] tracking-wider uppercase font-semibold">Call / Whatsapp</div>
                <div className="font-extrabold text-[19px] leading-tight">{RECEIPT_PHONE}</div>
              </div>
            </div>
            <div className="w-[2px] h-10 mx-4" style={{ background: GOLD }} />
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full grid place-items-center shrink-0" style={{ background: GOLD }}><Globe className="w-5 h-5" style={{ color: NAVY }} /></div>
              <div>
                <div className="text-[11px] tracking-wider uppercase font-semibold">Visit Our Website</div>
                <div className="font-extrabold text-[17px] leading-tight">{SANKALP_CONTACT.website}</div>
              </div>
            </div>
          </div>
          <div className="mt-2 text-center text-[11.5px] text-slate-800 flex items-start gap-1.5 justify-center px-6">
            <MapPin className="w-4 h-4 mt-0.5 shrink-0" style={{ color: ORANGE }} />
            <span><span className="font-bold">Office:</span> {SANKALP_CONTACT.address}</span>
          </div>
        </div>

        {/* bottom waves */}
        <div className="h-[64px] shrink-0" />
        <svg className="absolute bottom-0 left-0 w-full" height="64" viewBox="0 0 794 64" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 30 C260 2 520 46 794 14 V64 H0 Z" fill={NAVY} />
          <path d="M0 26 C260 -2 520 42 794 10" stroke={GOLD} strokeWidth="3.5" fill="none" />
          <path d="M0 48 C280 26 540 62 794 34 V64 H0 Z" fill="#12398F" />
        </svg>
      </div>

      {/* PAGE 2 — Attachments (only if any) */}
      {attachments && attachments.length > 0 && (
        <div className="receipt-a4 mx-auto bg-white print-page shadow-xl print:shadow-none border border-slate-200 print:border-none mt-4 print:mt-0 attach-page" data-testid="receipt-attachments-page">
          <div className="p-8 h-full flex flex-col">
            <div className="border-b-2 border-blue-700 pb-3 mb-5">
              <div className="text-[10px] tracking-[0.25em] uppercase font-bold text-slate-500">Payment Proof / Attachments</div>
              <div className="font-display text-2xl font-bold text-blue-900">Receipt {receipt.receipt_no}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">{attachments.length} file(s) attached · Generated {new Date().toLocaleString('en-IN')}</div>
            </div>
            <div className="flex-1 grid gap-4">
              {attachments.map((a) => {
                const isImg = (a.file_type || "").startsWith("image/") || /\.(png|jpe?g|gif|webp|heic)$/i.test(a.file_name || "");
                const isPdf = (a.file_type || "").includes("pdf") || /\.pdf$/i.test(a.file_name || "");
                return (
                  <div key={a.id} className="border border-slate-300 bg-slate-50 p-3 avoid-break">
                    <div className="flex items-center justify-between text-[10px] uppercase tracking-widest font-semibold text-slate-600 mb-2">
                      <span>{a.file_name || "attachment"}</span>
                      <span>{a.file_type || ""}{a.size_bytes ? ` · ${Math.round(a.size_bytes/1024)} KB` : ""}</span>
                    </div>
                    {isImg ? (
                      <img src={a.file_url} alt={a.file_name || "attachment"} className="w-full max-h-[220mm] object-contain bg-white" />
                    ) : isPdf ? (
                      <div className="bg-white border border-slate-200 p-3 text-xs text-slate-700">
                        <div className="mb-2 font-semibold">PDF document — preview not embedded in printed page.</div>
                        <div>Verification URL: <a href={a.file_url} className="text-blue-700 underline break-all">{a.file_url}</a></div>
                      </div>
                    ) : (
                      <div className="bg-white border border-slate-200 p-3 text-xs">
                        <a href={a.file_url} className="text-blue-700 underline break-all">{a.file_url}</a>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="mt-6 pt-3 border-t border-slate-300 text-center text-[9px] text-slate-500 tracking-widest uppercase">
              Sankalp Group · Business Solutions · Verify at {verifyUrl}
            </div>
          </div>
        </div>
      )}

      <style>{`
        .receipt-a4 {
          width: 210mm;
          min-height: 297mm;
          max-width: 210mm;
        }
        .rcp.receipt-a4 { height: 297mm; }
        @media print {
          @page { size: A4 portrait; margin: 0; }
          html, body { width: 210mm; }
          .receipt-a4 {
            width: 210mm;
            min-height: 297mm;
            page-break-inside: avoid;
          }
          .rcp, .rcp * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .rcp.receipt-a4 { height: 296mm; min-height: 296mm; max-height: 296mm; }
          .receipt-a4:not(.attach-page) {
            max-height: 297mm;
            overflow: hidden;
          }
          .attach-page { page-break-before: always; }
          .avoid-break  { page-break-inside: avoid; }
        }
      `}</style>
    </div>
  );
}
