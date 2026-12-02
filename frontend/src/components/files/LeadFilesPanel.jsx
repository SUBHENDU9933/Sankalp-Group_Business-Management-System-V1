import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  Upload, Image, Home, Map, Ruler, FileType, Quote, FolderOpen, FileSpreadsheet, X, Eye, Download, MoreVertical,
  FileImage, FileText, FileText as FileDocument,
} from "lucide-react";
import { formatDateTime } from "@/utils/format";
import { fetchLeadFiles, uploadLeadFile, downloadLeadFile, deleteLeadFile, getLeadFileBlob } from "@/services/googleDriveService";
import { cn } from "@/lib/utils";

// Files & documents of one lead, kept in Google Drive (SANKALP BMS / LEADS/<lead> or, once the lead
// is a customer, SANKALP BMS / CUSTOMERS/<customer>). Used in the lead details sheet and on the
// customer page (which passes the customer's linked lead). Extracted unchanged from LeadDetailsSheet.
export default function LeadFilesPanel({
  leadId,
  active = true,
  isAdmin = false,
  title = "Lead Files",
  subtitle = "All files related to this lead — photos, plans, drawings, quotations and documents.",
  uploadNote = "The file will be uploaded to the lead's Google Drive folder and registered in BMS.",
  onCountChange,
}) {
  const [uploadOpen, setUploadOpen] = useState(false);
  const [activeFileCategory, setActiveFileCategory] = useState("all");
  const [uploadCategory, setUploadCategory] = useState("site_photo");
  const [selectedFile, setSelectedFile] = useState(null);
  const [leadFiles, setLeadFiles] = useState([]);
  const [loadingLeadFiles, setLoadingLeadFiles] = useState(false);
  const [leadFileThumbs, setLeadFileThumbs] = useState({});
  const [uploadingLeadFile, setUploadingLeadFile] = useState(false);

  useEffect(() => { onCountChange?.(leadFiles.length); }, [leadFiles.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let cancelled = false;
    const imageFiles = leadFiles.filter((file) => String(file.file_type || "").startsWith("image/"));
    if (!imageFiles.length) {
      setLeadFileThumbs({});
      return () => { cancelled = true; };
    }
    Promise.all(imageFiles.map(async (file) => {
      try {
        const blob = await getLeadFileBlob(file.id);
        return [file.id, URL.createObjectURL(blob)];
      } catch (_) {
        return [file.id, null];
      }
    })).then((entries) => {
      if (cancelled) {
        entries.forEach(([, url]) => { if (url) URL.revokeObjectURL(url); });
        return;
      }
      setLeadFileThumbs((prev) => {
        Object.values(prev).forEach((url) => { if (url) URL.revokeObjectURL(url); });
        return Object.fromEntries(entries.filter(([, url]) => url));
      });
    });
    return () => { cancelled = true; };
  }, [leadFiles]);

  const loadLeadFiles = async () => {
    if (!leadId) return;
    setLoadingLeadFiles(true);
    try {
      setLeadFiles(await fetchLeadFiles(leadId));
    } catch (e) {
      toast.error(e.message || "Could not load lead files");
      setLeadFiles([]);
    } finally {
      setLoadingLeadFiles(false);
    }
  };

  useEffect(() => {
    if (!active || !leadId) return;
    loadLeadFiles();
  }, [active, leadId]);

  const handleLeadFileUpload = async () => {
    if (!selectedFile) {
      toast.error("Select a file first");
      return;
    }
    setUploadingLeadFile(true);
    try {
      await uploadLeadFile({
        file: selectedFile,
        leadId,
        category: uploadCategory,
        onProgress: () => {},
      });
      toast.success("File uploaded and registered successfully");
      setSelectedFile(null);
      setUploadOpen(false);
      await loadLeadFiles();
    } catch (e) {
      toast.error(e.message || "File upload failed");
    } finally {
      setUploadingLeadFile(false);
    }
  };

  const handleLeadFileDelete = async (fileId) => {
    if (!isAdmin) return;
    try {
      await deleteLeadFile(fileId);
      toast.success("File deleted");
      await loadLeadFiles();
    } catch (e) {
      toast.error(e.message || "Could not delete file");
    }
  };

  return (
    <>
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="label-uppercase mb-1">Files & Documents</div>
                  <h3 className="font-display text-xl tracking-tight text-stone-900">{title}</h3>
                  <p className="text-xs text-stone-500 mt-1">{subtitle}</p>
                </div>
                <Button type="button" onClick={() => { setSelectedFile(null); setUploadOpen(true); }} className="rounded-none bg-blue-700 hover:bg-blue-800 text-white h-9 text-xs font-semibold shrink-0">
                  <Upload className="w-3.5 h-3.5 mr-1.5" /> Upload File
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {LEAD_FILE_CATEGORIES.map((category) => {
                  const count = category.key === "all" ? leadFiles.length : leadFiles.filter((file) => file.category === category.key).length;
                  return (
                    <button key={category.key} type="button" onClick={() => setActiveFileCategory(category.key)}
                      className={cn("inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold border transition-colors",
                        activeFileCategory === category.key ? "bg-blue-50 text-blue-700 border-blue-300" : "bg-white text-stone-600 border-stone-200 hover:bg-stone-50")}>
                      <category.Icon className="w-3 h-3" /> {category.label} <span className="text-[10px] text-stone-400">({count})</span>
                    </button>
                  );
                })}
              </div>
              <div className="border border-stone-200 bg-white overflow-hidden">
                <div className="w-full overflow-hidden">
                  <div className="w-full min-w-0">
                    <div className="grid grid-cols-[20px_minmax(135px,1fr)_82px_58px_70px_76px_64px] gap-1.5 px-2 py-2 bg-stone-50 border-b border-stone-200 text-[8px] tracking-[0.05em] uppercase font-semibold text-stone-500">
                      <span className="flex items-center justify-center"><span className="w-3 h-3 border border-stone-300 bg-white" /></span>
                      <span>File Name</span><span>Category</span><span>Source</span><span>Uploaded By</span><span>Uploaded Date</span><span className="text-right">Actions</span>
                    </div>
                    {loadingLeadFiles ? (
                      <div className="min-h-[220px] flex items-center justify-center text-sm text-stone-500">Loading files…</div>
                    ) : (activeFileCategory === "all" ? leadFiles : leadFiles.filter((file) => file.category === activeFileCategory)).length === 0 ? (
                      <div className="min-h-[220px] flex flex-col items-center justify-center px-8 py-10 text-center">
                        <div className="w-12 h-12 border border-stone-200 bg-stone-50 flex items-center justify-center mb-4"><FolderOpen className="w-6 h-6 text-stone-300" /></div>
                        <div className="font-display text-lg tracking-tight text-stone-800">No files uploaded yet</div>
                        <p className="text-sm text-stone-500 mt-1 max-w-md mx-auto">Upload site photos, room photos, floor plans, drawings, reference images, quotations and other lead documents here.</p>
                      </div>
                    ) : (
                      (activeFileCategory === "all" ? leadFiles : leadFiles.filter((file) => file.category === activeFileCategory)).map((file) => {
                        const category = LEAD_FILE_CATEGORIES.find((item) => item.key === file.category);
                        const uploadedBy = file.uploader?.full_name || file.uploader?.email || "—";
                        const isImage = String(file.file_type || "").startsWith("image/");
                        const size = Number(file.file_size || 0);
                        const sizeLabel = size >= 1024 * 1024 ? (size / 1024 / 1024).toFixed(1) + " MB" : Math.max(1, Math.round(size / 1024)) + " KB";
                        const categoryClass = file.category === "room_photo" ? "bg-orange-50 text-orange-700 border-orange-200" : file.category === "floor_plan" ? "bg-violet-50 text-violet-700 border-violet-200" : file.category === "drawing" ? "bg-emerald-50 text-emerald-700 border-emerald-200" : file.category === "reference_image" ? "bg-rose-50 text-rose-700 border-rose-200" : file.category === "quotation" || file.category === "pdf_document" ? "bg-blue-50 text-blue-700 border-blue-200" : "bg-sky-50 text-sky-700 border-sky-200";
                        return (
                          <div key={file.id} className="grid grid-cols-[20px_minmax(135px,1fr)_82px_58px_70px_76px_64px] gap-1.5 px-2 py-2 border-b border-stone-100 last:border-0 items-center hover:bg-stone-50/70">
                            <span className="w-3 h-3 border border-stone-300 bg-white" />
                            <div className="min-w-0 flex items-center gap-2">
                              <div className="w-8 h-8 rounded border border-stone-200 bg-stone-50 overflow-hidden shrink-0 flex items-center justify-center">
                                {isImage && leadFileThumbs[file.id] ? <img src={leadFileThumbs[file.id]} alt="" className="w-full h-full object-cover" /> : isImage ? <FileImage className="w-4 h-4 text-blue-500" /> : <FileDocument className="w-4 h-4 text-red-500" />}
                              </div>
                              <span className="text-[10px] font-medium text-stone-800 truncate" title={file.file_name}>{file.file_name}</span>
                            </div>
                            <span className={cn("inline-flex w-fit max-w-full items-center rounded px-1.5 py-0.5 text-[8px] leading-tight font-semibold border truncate", categoryClass)}>{category?.label || file.category || "Other"}</span>
                            <span className="inline-flex w-fit items-center rounded px-1.5 py-0.5 text-[8px] font-semibold bg-stone-100 text-stone-600 border border-stone-200">{file.source === "schedule" ? "Schedule" : "Lead"}</span>
                            <span className="text-[9px] text-stone-600 truncate" title={uploadedBy}>{uploadedBy}</span>
                            <span className="text-[8px] leading-tight text-stone-500">{formatDateTime(file.uploaded_at)}</span>
                            <div className="flex items-center justify-end gap-0.5">
                              <Button type="button" variant="ghost" size="icon" className="h-6 w-6 text-blue-500 hover:text-blue-700 hover:bg-blue-50" title="Preview" onClick={async () => { try { await downloadLeadFile({ fileId: file.id, preview: true }); } catch (e) { toast.error(e.message || "Could not preview file"); } }}><Eye className="w-3.5 h-3.5" /></Button>
                              <Button type="button" variant="ghost" size="icon" className="h-6 w-6 text-stone-500 hover:text-blue-700 hover:bg-blue-50" title="Download" onClick={async () => { try { await downloadLeadFile({ fileId: file.id }); } catch (e) { toast.error(e.message || "Could not download file"); } }}><Download className="w-3.5 h-3.5" /></Button>
                              {isAdmin && <Button type="button" variant="ghost" size="icon" className="h-6 w-6 text-stone-500 hover:text-rose-700 hover:bg-rose-50" title="Delete" onClick={() => handleLeadFileDelete(file.id)}><MoreVertical className="w-3.5 h-3.5" /></Button>}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>

{uploadOpen && (
              <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4">
                <div className="w-full max-w-lg bg-white border border-stone-300 shadow-2xl">
                  <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
                    <div>
                      <div className="label-uppercase">Add Lead File</div>
                      <div className="font-display text-lg tracking-tight text-stone-900 mt-0.5">What are you uploading?</div>
                    </div>
                    <button type="button" onClick={() => { setUploadOpen(false); setSelectedFile(null); }} className="p-1.5 text-stone-500 hover:text-stone-900" aria-label="Close">
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-5 space-y-5">
                    <div>
                      <div className="label-uppercase mb-2">File Category *</div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {LEAD_FILE_CATEGORIES.filter((item) => item.key !== "all").map((category) => (
                          <button
                            key={category.key}
                            type="button"
                            onClick={() => setUploadCategory(category.key)}
                            className={cn(
                              "flex items-center gap-2 px-3 py-2.5 border text-left text-xs font-semibold",
                              uploadCategory === category.key
                                ? "border-blue-400 bg-blue-50 text-blue-700"
                                : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
                            )}
                          >
                            <category.Icon className="w-3.5 h-3.5 shrink-0" />
                            {category.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="label-uppercase mb-2">Select File</div>
                      <label className="block border border-dashed border-stone-300 bg-stone-50 hover:bg-stone-100 cursor-pointer p-7 text-center">
                        <input
                          type="file"
                          className="sr-only"
                          onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                        />
                        <FileText className="w-7 h-7 text-stone-400 mx-auto mb-2" />
                        <div className="text-sm font-semibold text-stone-800">
                          {selectedFile ? selectedFile.name : "Choose a file"}
                        </div>
                        <div className="text-xs text-stone-500 mt-1">
                          {selectedFile ? `${(selectedFile.size / 1024 / 1024).toFixed(2)} MB` : "Images, PDF, drawings, quotations and documents"}
                        </div>
                      </label>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <div className="text-xs text-stone-500">
                        Category: <span className="font-semibold text-stone-800">{LEAD_FILE_CATEGORIES.find((item) => item.key === uploadCategory)?.label}</span>
                      </div>
                      <Button
                        type="button"
                        disabled={!selectedFile || uploadingLeadFile}
                        onClick={handleLeadFileUpload}
                        className="rounded-none h-9 bg-blue-700 hover:bg-blue-800 text-white disabled:bg-stone-300 disabled:text-stone-600"
                      >
                        <Upload className="w-3.5 h-3.5 mr-1.5" /> {uploadingLeadFile ? "Uploading…" : "Upload"}
                      </Button>
                    </div>
                    <p className="text-[11px] text-stone-400 border-t border-stone-100 pt-3">
                      {uploadNote}
                    </p>
                  </div>
                </div>
              </div>
            )}
    </>
  );
}

const LEAD_FILE_CATEGORIES = [
  { key: "all", label: "All", Icon: FolderOpen },
  { key: "site_photo", label: "Site Photo", Icon: Image },
  { key: "room_photo", label: "Room Photo", Icon: Home },
  { key: "floor_plan", label: "Floor Plan", Icon: Map },
  { key: "drawing", label: "Drawing", Icon: Ruler },
  { key: "reference_image", label: "Reference Image", Icon: Image },
  { key: "pdf_document", label: "PDF / Document", Icon: FileType },
  { key: "quotation", label: "Quotation", Icon: Quote },
  { key: "customer_requirement", label: "Customer Requirement", Icon: FileSpreadsheet },
  { key: "other", label: "Other", Icon: FolderOpen },
];
