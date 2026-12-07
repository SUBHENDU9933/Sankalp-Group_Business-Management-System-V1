import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  Upload, Image, Home, Map, Ruler, FileType, Quote, FolderOpen, FileSpreadsheet, X, Eye, Download, Trash2,
  FileImage, FileText, FileText as FileDocument, LayoutGrid, List, ChevronLeft, ChevronRight, Loader2,
} from "lucide-react";
import { formatDateTime } from "@/utils/format";
import { fetchLeadFiles, uploadLeadFile, downloadLeadFile, deleteLeadFile, getLeadFileBlob, getLeadFileThumbUrl } from "@/services/googleDriveService";
import { cn } from "@/lib/utils";

// Files & documents of one lead, kept in Google Drive (SANKALP BMS / LEADS/<lead> or, once the lead
// is a customer, SANKALP BMS / CUSTOMERS/<customer>). Used in the lead details sheet and on the
// customer page (which passes the customer's linked lead).
// Upload: several files at once (same category), one after another.
// View: large-thumbnail grid (default) or the compact list; in-app preview with next / previous.
export default function LeadFilesPanel({
  leadId,
  active = true,
  isAdmin = false,
  title = "Lead Files",
  subtitle = "All files related to this lead — photos, plans, drawings, quotations and documents.",
  uploadNote = "The files will be uploaded to the lead's Google Drive folder and registered in BMS.",
  onCountChange,
}) {
  const [uploadOpen, setUploadOpen] = useState(false);
  const [activeFileCategory, setActiveFileCategory] = useState("all");
  const [uploadCategory, setUploadCategory] = useState("site_photo");
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [dragOver, setDragOver] = useState(false);
  const [leadFiles, setLeadFiles] = useState([]);
  const [loadingLeadFiles, setLoadingLeadFiles] = useState(false);
  const [leadFileThumbs, setLeadFileThumbs] = useState({});
  const [uploading, setUploading] = useState(null); // { done, total, current }
  const [view, setView] = useState("grid");
  const [previewIndex, setPreviewIndex] = useState(null); // index into visibleFiles
  const [previewUrl, setPreviewUrl] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const previewUrlOwned = useRef(false);

  useEffect(() => { onCountChange?.(leadFiles.length); }, [leadFiles.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Image thumbnails: Google Drive's own 400px thumbnail (~25 KB) instead of the full photo (3–9 MB).
  // URLs are cached for the session in googleDriveService, so they are not revoked here.
  useEffect(() => {
    let cancelled = false;
    const imageFiles = leadFiles.filter((file) => String(file.file_type || "").startsWith("image/"));
    if (!imageFiles.length) {
      setLeadFileThumbs({});
      return () => { cancelled = true; };
    }
    Promise.all(imageFiles.map(async (file) => [file.id, await getLeadFileThumbUrl(file.id, 400)]))
      .then((entries) => { if (!cancelled) setLeadFileThumbs(Object.fromEntries(entries.filter(([, url]) => url))); });
    return () => { cancelled = true; };
  }, [leadFiles]);

  const loadLeadFiles = useCallback(async () => {
    if (!leadId) return;
    setLoadingLeadFiles(true);
    try {
      setLeadFiles(await fetchLeadFiles(leadId));
    } catch (e) {
      toast.error(e.message || "Could not load files");
      setLeadFiles([]);
    } finally {
      setLoadingLeadFiles(false);
    }
  }, [leadId]);

  useEffect(() => {
    if (!active || !leadId) return;
    loadLeadFiles();
  }, [active, leadId, loadLeadFiles]);

  const visibleFiles = useMemo(
    () => (activeFileCategory === "all" ? leadFiles : leadFiles.filter((file) => file.category === activeFileCategory)),
    [leadFiles, activeFileCategory]
  );

  // ----- upload (one or many files, same category) -----
  const addFiles = (list) => {
    const incoming = Array.from(list || []);
    if (!incoming.length) return;
    setSelectedFiles((prev) => {
      const key = (f) => `${f.name}|${f.size}|${f.lastModified}`;
      const seen = new Set(prev.map(key));
      return [...prev, ...incoming.filter((f) => !seen.has(key(f)))];
    });
  };
  const removeSelected = (idx) => setSelectedFiles((prev) => prev.filter((_, i) => i !== idx));
  const closeUpload = () => { if (uploading) return; setUploadOpen(false); setSelectedFiles([]); };

  const handleUpload = async () => {
    if (!selectedFiles.length) { toast.error("Select at least one file"); return; }
    const files = [...selectedFiles];
    const failed = [];
    let done = 0;
    for (const file of files) {
      setUploading({ done, total: files.length, current: file.name });
      try {
        await uploadLeadFile({ file, leadId, category: uploadCategory, onProgress: () => {} });
        done += 1;
      } catch (e) {
        failed.push({ file, message: e.message || "Upload failed" });
      }
    }
    setUploading(null);
    if (done) toast.success(done === 1 ? "File uploaded" : `${done} files uploaded`);
    if (failed.length) {
      toast.error(`${failed.length} file(s) could not be uploaded: ${failed.map((f) => f.file.name).join(", ")}. ${failed[0].message}`);
      setSelectedFiles(failed.map((f) => f.file)); // keep only the failed ones to retry
    } else {
      setSelectedFiles([]);
      setUploadOpen(false);
    }
    await loadLeadFiles();
  };

  const handleLeadFileDelete = async (file) => {
    if (!isAdmin) return;
    if (!window.confirm(`Delete "${file.file_name}"? It will be moved to Google Drive trash.`)) return;
    try {
      await deleteLeadFile(file.id);
      toast.success("File deleted");
      setPreviewIndex(null);
      await loadLeadFiles();
    } catch (e) {
      toast.error(e.message || "Could not delete file");
    }
  };

  const download = async (file) => {
    try { await downloadLeadFile({ fileId: file.id }); } catch (e) { toast.error(e.message || "Could not download file"); }
  };

  // ----- in-app preview -----
  const previewFile = previewIndex != null ? visibleFiles[previewIndex] : null;
  useEffect(() => {
    let cancelled = false;
    if (previewUrlOwned.current && previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrlOwned.current = false;
    setPreviewUrl(null);
    if (!previewFile) return undefined;
    const isImage = String(previewFile.file_type || "").startsWith("image/");
    const isPdf = String(previewFile.file_type || "").includes("pdf");
    if (!isImage && !isPdf) return undefined;
    setPreviewLoading(true);
    if (isImage) {
      // Large preview (1600px, ~400 KB). The original photo is only fetched by Download.
      if (leadFileThumbs[previewFile.id]) setPreviewUrl(leadFileThumbs[previewFile.id]);
      getLeadFileThumbUrl(previewFile.id, 1600)
        .then((url) => { if (!cancelled && url) setPreviewUrl(url); })
        .finally(() => { if (!cancelled) setPreviewLoading(false); });
      return () => { cancelled = true; };
    }
    getLeadFileBlob(previewFile.id)
      .then((blob) => {
        if (cancelled) return;
        const typed = isPdf && blob.type !== "application/pdf" ? new Blob([blob], { type: "application/pdf" }) : blob;
        previewUrlOwned.current = true;
        setPreviewUrl(URL.createObjectURL(typed));
      })
      .catch((e) => { if (!cancelled) toast.error(e.message || "Could not open preview"); })
      .finally(() => { if (!cancelled) setPreviewLoading(false); });
    return () => { cancelled = true; };
  }, [previewFile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { if (previewUrlOwned.current && previewUrl) URL.revokeObjectURL(previewUrl); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const step = (dir) => setPreviewIndex((i) => (i == null || !visibleFiles.length ? i : (i + dir + visibleFiles.length) % visibleFiles.length));
  useEffect(() => {
    if (previewIndex == null) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setPreviewIndex(null);
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewIndex, visibleFiles.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const openPreview = (file) => setPreviewIndex(visibleFiles.findIndex((f) => f.id === file.id));

  return (
    <>
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="label-uppercase mb-1">Files & Documents</div>
            <h3 className="font-display text-xl tracking-tight text-stone-900">{title}</h3>
            <p className="text-xs text-stone-500 mt-1">{subtitle}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex border border-stone-200" role="group" aria-label="View">
              <button type="button" onClick={() => setView("grid")} title="Large thumbnails" className={cn("h-9 w-9 flex items-center justify-center", view === "grid" ? "bg-stone-900 text-white" : "bg-white text-stone-500 hover:bg-stone-50")} data-testid="files-view-grid"><LayoutGrid className="w-4 h-4" /></button>
              <button type="button" onClick={() => setView("list")} title="List" className={cn("h-9 w-9 flex items-center justify-center border-l border-stone-200", view === "list" ? "bg-stone-900 text-white" : "bg-white text-stone-500 hover:bg-stone-50")} data-testid="files-view-list"><List className="w-4 h-4" /></button>
            </div>
            <Button type="button" onClick={() => { setSelectedFiles([]); setUploadOpen(true); }} className="rounded-none bg-blue-700 hover:bg-blue-800 text-white h-9 text-xs font-semibold" data-testid="files-upload-open">
              <Upload className="w-3.5 h-3.5 mr-1.5" /> Upload Files
            </Button>
          </div>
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

        {loadingLeadFiles ? (
          <div className="min-h-[220px] flex items-center justify-center text-sm text-stone-500 border border-stone-200 bg-white">Loading files…</div>
        ) : visibleFiles.length === 0 ? (
          <div className="min-h-[220px] flex flex-col items-center justify-center px-8 py-10 text-center border border-stone-200 bg-white">
            <div className="w-12 h-12 border border-stone-200 bg-stone-50 flex items-center justify-center mb-4"><FolderOpen className="w-6 h-6 text-stone-300" /></div>
            <div className="font-display text-lg tracking-tight text-stone-800">No files uploaded yet</div>
            <p className="text-sm text-stone-500 mt-1 max-w-md mx-auto">Upload site photos, room photos, floor plans, drawings, reference images, quotations and other documents here.</p>
          </div>
        ) : view === "grid" ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3" data-testid="files-grid">
            {visibleFiles.map((file) => {
              const isImage = String(file.file_type || "").startsWith("image/");
              const category = LEAD_FILE_CATEGORIES.find((item) => item.key === file.category);
              return (
                <div key={file.id} className="group border border-stone-200 bg-white overflow-hidden flex flex-col">
                  <button type="button" onClick={() => openPreview(file)} className="relative aspect-[4/3] bg-stone-100 flex items-center justify-center overflow-hidden" title="Preview">
                    {isImage && leadFileThumbs[file.id]
                      ? <img src={leadFileThumbs[file.id]} alt={file.file_name} className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform" />
                      : isImage ? <FileImage className="w-10 h-10 text-blue-400" />
                      : <div className="flex flex-col items-center gap-1 text-stone-500"><FileDocument className="w-10 h-10 text-red-500" /><span className="text-[10px] uppercase tracking-wider">{fileExt(file.file_name)}</span></div>}
                    <span className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center"><Eye className="w-6 h-6 text-white opacity-0 group-hover:opacity-100 transition-opacity" /></span>
                  </button>
                  <div className="p-2 space-y-1 flex-1 flex flex-col">
                    <div className="text-xs font-medium text-stone-800 truncate" title={file.file_name}>{file.file_name}</div>
                    <span className={cn("inline-flex w-fit max-w-full items-center rounded px-1.5 py-0.5 text-[9px] leading-tight font-semibold border truncate", categoryClass(file.category))}>{category?.label || file.category || "Other"}</span>
                    <div className="text-[10px] text-stone-500 truncate">{file.uploader?.full_name || file.uploader?.email || "—"} · {formatDateTime(file.uploaded_at)}</div>
                    <div className="flex items-center justify-end gap-0.5 pt-1 mt-auto">
                      <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-blue-600 hover:bg-blue-50" title="Preview" onClick={() => openPreview(file)}><Eye className="w-4 h-4" /></Button>
                      <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-stone-600 hover:bg-blue-50" title="Download" onClick={() => download(file)}><Download className="w-4 h-4" /></Button>
                      {isAdmin && <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-stone-500 hover:text-rose-700 hover:bg-rose-50" title="Delete" onClick={() => handleLeadFileDelete(file)}><Trash2 className="w-4 h-4" /></Button>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="border border-stone-200 bg-white overflow-hidden">
            <div className="grid grid-cols-[minmax(150px,1fr)_100px_70px_110px_120px_92px] gap-2 px-3 py-2 bg-stone-50 border-b border-stone-200 text-[9px] tracking-[0.05em] uppercase font-semibold text-stone-500">
              <span>File Name</span><span>Category</span><span>Source</span><span>Uploaded By</span><span>Uploaded Date</span><span className="text-right">Actions</span>
            </div>
            {visibleFiles.map((file) => {
              const category = LEAD_FILE_CATEGORIES.find((item) => item.key === file.category);
              const isImage = String(file.file_type || "").startsWith("image/");
              const uploadedBy = file.uploader?.full_name || file.uploader?.email || "—";
              return (
                <div key={file.id} className="grid grid-cols-[minmax(150px,1fr)_100px_70px_110px_120px_92px] gap-2 px-3 py-2 border-b border-stone-100 last:border-0 items-center hover:bg-stone-50/70">
                  <button type="button" onClick={() => openPreview(file)} className="min-w-0 flex items-center gap-2 text-left">
                    <div className="w-10 h-10 rounded border border-stone-200 bg-stone-50 overflow-hidden shrink-0 flex items-center justify-center">
                      {isImage && leadFileThumbs[file.id] ? <img src={leadFileThumbs[file.id]} alt="" className="w-full h-full object-cover" /> : isImage ? <FileImage className="w-4 h-4 text-blue-500" /> : <FileDocument className="w-4 h-4 text-red-500" />}
                    </div>
                    <span className="text-xs font-medium text-stone-800 truncate" title={file.file_name}>{file.file_name}</span>
                  </button>
                  <span className={cn("inline-flex w-fit max-w-full items-center rounded px-1.5 py-0.5 text-[9px] leading-tight font-semibold border truncate", categoryClass(file.category))}>{category?.label || file.category || "Other"}</span>
                  <span className="inline-flex w-fit items-center rounded px-1.5 py-0.5 text-[9px] font-semibold bg-stone-100 text-stone-600 border border-stone-200">{file.source === "schedule" ? "Schedule" : "Lead"}</span>
                  <span className="text-[11px] text-stone-600 truncate" title={uploadedBy}>{uploadedBy}</span>
                  <span className="text-[10px] leading-tight text-stone-500">{formatDateTime(file.uploaded_at)}</span>
                  <div className="flex items-center justify-end gap-0.5">
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-blue-600 hover:bg-blue-50" title="Preview" onClick={() => openPreview(file)}><Eye className="w-4 h-4" /></Button>
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-stone-600 hover:bg-blue-50" title="Download" onClick={() => download(file)}><Download className="w-4 h-4" /></Button>
                    {isAdmin && <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-stone-500 hover:text-rose-700 hover:bg-rose-50" title="Delete" onClick={() => handleLeadFileDelete(file)}><Trash2 className="w-4 h-4" /></Button>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ----- Upload dialog: several files, one category ----- */}
      {uploadOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4" data-testid="files-upload-dialog">
          <div className="w-full max-w-lg bg-white border border-stone-300 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
              <div>
                <div className="label-uppercase">Add Files</div>
                <div className="font-display text-lg tracking-tight text-stone-900 mt-0.5">What are you uploading?</div>
              </div>
              <button type="button" onClick={closeUpload} disabled={!!uploading} className="p-1.5 text-stone-500 hover:text-stone-900 disabled:opacity-40" aria-label="Close"><X className="w-4 h-4" /></button>
            </div>

            <div className="p-5 space-y-5">
              <div>
                <div className="label-uppercase mb-2">File Category * <span className="normal-case tracking-normal text-stone-400 font-normal">(applies to all selected files)</span></div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {LEAD_FILE_CATEGORIES.filter((item) => item.key !== "all").map((category) => (
                    <button key={category.key} type="button" disabled={!!uploading} onClick={() => setUploadCategory(category.key)}
                      className={cn("flex items-center gap-2 px-3 py-2.5 border text-left text-xs font-semibold",
                        uploadCategory === category.key ? "border-blue-400 bg-blue-50 text-blue-700" : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50")}>
                      <category.Icon className="w-3.5 h-3.5 shrink-0" />{category.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="label-uppercase mb-2">Select Files</div>
                <label
                  className={cn("block border border-dashed cursor-pointer p-7 text-center transition-colors", dragOver ? "border-blue-400 bg-blue-50" : "border-stone-300 bg-stone-50 hover:bg-stone-100")}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => { e.preventDefault(); setDragOver(false); if (!uploading) addFiles(e.dataTransfer.files); }}
                >
                  <input type="file" multiple className="sr-only" disabled={!!uploading} onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} data-testid="files-input" />
                  <FileText className="w-7 h-7 text-stone-400 mx-auto mb-2" />
                  <div className="text-sm font-semibold text-stone-800">Choose files or drop them here</div>
                  <div className="text-xs text-stone-500 mt-1">You can select many at once — images, PDF, drawings, quotations and documents</div>
                </label>
                {selectedFiles.length > 0 && (
                  <div className="mt-3 border border-stone-200 divide-y divide-stone-100 max-h-48 overflow-y-auto">
                    {selectedFiles.map((f, i) => (
                      <div key={`${f.name}-${f.size}-${i}`} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs">
                        <span className="truncate text-stone-800" title={f.name}>{f.name}</span>
                        <span className="flex items-center gap-2 shrink-0 text-stone-500">{(f.size / 1024 / 1024).toFixed(2)} MB
                          {!uploading && <button type="button" onClick={() => removeSelected(i)} className="text-stone-400 hover:text-rose-600" aria-label="Remove"><X className="w-3.5 h-3.5" /></button>}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-1 gap-3">
                <div className="text-xs text-stone-500 min-w-0">
                  {uploading
                    ? <span className="flex items-center gap-1.5 text-blue-700"><Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /><span className="truncate">Uploading {uploading.done + 1} of {uploading.total}: {uploading.current}</span></span>
                    : <>{selectedFiles.length} file(s) · Category: <span className="font-semibold text-stone-800">{LEAD_FILE_CATEGORIES.find((item) => item.key === uploadCategory)?.label}</span></>}
                </div>
                <Button type="button" disabled={!selectedFiles.length || !!uploading} onClick={handleUpload}
                  className="rounded-none h-9 bg-blue-700 hover:bg-blue-800 text-white disabled:bg-stone-300 disabled:text-stone-600 shrink-0" data-testid="files-upload-submit">
                  <Upload className="w-3.5 h-3.5 mr-1.5" /> {uploading ? "Uploading…" : selectedFiles.length > 1 ? `Upload ${selectedFiles.length} files` : "Upload"}
                </Button>
              </div>
              <p className="text-[11px] text-stone-400 border-t border-stone-100 pt-3">{uploadNote}</p>
            </div>
          </div>
        </div>
      )}

      {/* ----- In-app preview (large) ----- */}
      {previewFile && (
        <div className="fixed inset-0 z-[110] bg-black/85 flex flex-col" onClick={() => setPreviewIndex(null)} data-testid="files-preview">
          <div className="flex items-center justify-between gap-3 px-4 py-3 text-white" onClick={(e) => e.stopPropagation()}>
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">{previewFile.file_name}</div>
              <div className="text-[11px] text-white/60">{LEAD_FILE_CATEGORIES.find((c) => c.key === previewFile.category)?.label || "Other"} · {previewFile.uploader?.full_name || "—"} · {formatDateTime(previewFile.uploaded_at)} · {previewIndex + 1} / {visibleFiles.length}</div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button type="button" onClick={() => download(previewFile)} className="h-9 px-3 inline-flex items-center gap-1.5 text-xs border border-white/30 hover:bg-white/10"><Download className="w-4 h-4" />Download</button>
              {isAdmin && <button type="button" onClick={() => handleLeadFileDelete(previewFile)} className="h-9 w-9 inline-flex items-center justify-center border border-white/30 hover:bg-rose-600/60" title="Delete"><Trash2 className="w-4 h-4" /></button>}
              <button type="button" onClick={() => setPreviewIndex(null)} className="h-9 w-9 inline-flex items-center justify-center hover:bg-white/10" aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
          </div>
          <div className="relative flex-1 min-h-0 flex items-center justify-center px-14 pb-6" onClick={(e) => e.stopPropagation()}>
            {visibleFiles.length > 1 && <button type="button" onClick={() => step(-1)} className="absolute left-3 top-1/2 -translate-y-1/2 h-11 w-11 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center" aria-label="Previous"><ChevronLeft className="w-6 h-6" /></button>}
            {previewLoading && !previewUrl ? (
              <div className="text-white/70 text-sm flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Loading preview…</div>
            ) : previewUrl && String(previewFile.file_type || "").startsWith("image/") ? (
              <img src={previewUrl} alt={previewFile.file_name} className="max-w-full max-h-full object-contain shadow-2xl" />
            ) : previewUrl ? (
              <iframe src={previewUrl} title={previewFile.file_name} className="w-full h-full bg-white" />
            ) : (
              <div className="text-center text-white/80 space-y-3">
                <FileDocument className="w-14 h-14 mx-auto text-white/50" />
                <div className="text-sm">No preview for this type of file.</div>
                <button type="button" onClick={() => download(previewFile)} className="h-9 px-4 inline-flex items-center gap-1.5 text-xs bg-white text-stone-900 hover:bg-stone-100"><Download className="w-4 h-4" />Download</button>
              </div>
            )}
            {visibleFiles.length > 1 && <button type="button" onClick={() => step(1)} className="absolute right-3 top-1/2 -translate-y-1/2 h-11 w-11 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center" aria-label="Next"><ChevronRight className="w-6 h-6" /></button>}
          </div>
        </div>
      )}
    </>
  );
}

const fileExt = (name = "") => (String(name).split(".").pop() || "file").slice(0, 5);

const categoryClass = (category) => (
  category === "room_photo" ? "bg-orange-50 text-orange-700 border-orange-200"
    : category === "floor_plan" ? "bg-violet-50 text-violet-700 border-violet-200"
    : category === "drawing" ? "bg-emerald-50 text-emerald-700 border-emerald-200"
    : category === "reference_image" ? "bg-rose-50 text-rose-700 border-rose-200"
    : category === "quotation" || category === "pdf_document" ? "bg-blue-50 text-blue-700 border-blue-200"
    : "bg-sky-50 text-sky-700 border-sky-200"
);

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
