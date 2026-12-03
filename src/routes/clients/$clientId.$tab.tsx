import { createFileRoute, useParams, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAppStore, uid } from "@/store/useAppStore";
import { clientsApi, tasksApi, metaApi, generalDocsAdminApi, profilesAdminApi, onboardingAdminApi, clientTakeOnAdminApi, notesAdminApi, taskDetailApi, taskDocsApi, assignableAdminsApi, adminStatusesFor, type ApiTask, type AdminStatus, type TaskTypeInfo, type GeneralDocField, type GeneralDocStatus, type UserProfile, type OnboardingSection, type OnboardingField, type ConfigFieldDef, type ClientNote, type TaskComment, type TaskAttachment, type DueRule, type ChaserSchedule, type TaskDocRequest, type MissingDataRequest, type DataRequest } from "@/lib/api";
import { GeneralDocsConfig } from "@/components/app/GeneralDocsConfig";
import { DueRuleField } from "@/components/app/DueRuleField";
import { ChaserScheduleField } from "@/components/app/ChaserScheduleField";
import { ClientAttachments } from "@/components/app/ClientAttachments";
import { OnboardingDocuments } from "@/components/app/OnboardingDocuments";
import { useTaskFilterSort } from "@/components/app/useTaskFilterSort";
import { TaskDocRequestsConfig, toRequestDraft, type RequestDraft } from "@/components/app/TaskDocRequestsConfig";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/app/EmptyState";
import { fmtDate, fmtMoney, taskFrequency } from "@/components/app/utils";
import { Upload, FileText, StickyNote, FileQuestion, FilePlus, Clock, Send, Plus, Loader2, WifiOff, Copy, Check, ImagePlus, ImageIcon, X, Paperclip, Download, Trash2, MessageSquare, History, CheckCircle2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";

export const Route = createFileRoute("/clients/$clientId/$tab")({ component: ClientTab });

function CopyableValue({ value, className }: { value: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  if (!value || value === "—") return <span className="text-muted-foreground">—</span>;
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(`Copied: ${value}`);
      setTimeout(() => setCopied(false), 2000);
    } catch { toast.error("Could not copy"); }
  };
  return (
    <span className={`group/cv inline-flex items-center gap-1 ${className ?? ""}`}>
      <span>{value}</span>
      <button type="button" onClick={handleCopy} className="opacity-0 group-hover/cv:opacity-100 transition-opacity shrink-0" title="Copy">
        {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3 text-muted-foreground hover:text-foreground" />}
      </button>
    </span>
  );
}

function ClientTab() {
  const { clientId, tab } = useParams({ from: "/clients/$clientId/$tab" });
  const { data: clientRes, isLoading, isError } = useQuery({
    queryKey: ["client", clientId],
    queryFn: () => clientsApi.get(clientId),
  });

  if (isLoading) return (
    <div className="flex items-center justify-center py-20 text-muted-foreground">
      <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading client…
    </div>
  );

  if (isError || !clientRes?.data) return (
    <div className="py-10 text-center text-muted-foreground">
      Client not found. <Link to="/clients" className="text-primary underline">Back</Link>
    </div>
  );

  switch (tab) {
    case "home": return <Home clientId={clientId} />;
    case "communication": return <Communication clientId={clientId} />;
    case "notes": return <Notes clientId={clientId} />;
    case "files": return <Files clientId={clientId} />;
    case "tasks": return <Tasks clientId={clientId} />;
    case "time-entries": return <TimeEntries clientId={clientId} />;
    case "general-docs": return <GeneralDocs clientId={clientId} />;
    case "onboarding":   return <OnboardingTab clientId={clientId} />;
    case "client-take-on": return <ClientTakeOnTab clientId={clientId} />;
    case "bookkeeping":  return <ServiceDetailTab clientId={clientId} tab="bookkeeping" />;
    case "hst":          return <ServiceDetailTab clientId={clientId} tab="hst" />;
    case "profiles":     return <ProfilesTab clientId={clientId} />;
    default: return <Home clientId={clientId} />;
  }
}

function Home({ clientId }: { clientId: string }) {
  const allTasks = useAppStore((s) => s.tasks);
  const tasks = useMemo(() => allTasks.filter((t) => t.clientId === clientId && t.status !== "Completed"), [allTasks, clientId]);
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <Card className="p-5">
        <div className="flex justify-between items-center mb-3"><h3 className="font-semibold">Tasks</h3><a href={`/clients/${clientId}/tasks`} className="text-primary text-sm">View all tasks</a></div>
        {tasks.length === 0 ? <EmptyState icon={FilePlus} title="No open tasks" /> : (
          <ul className="space-y-2">{tasks.map((t) => (
            <li key={t.id} className="flex justify-between text-sm py-2 border-b border-border last:border-0">
              <span>{t.name}</span><span className="text-muted-foreground">{fmtDate(t.dueDate)}</span>
            </li>))}
          </ul>
        )}
      </Card>
      <Card className="p-5">
        <div className="flex justify-between items-center mb-3"><h3 className="font-semibold">Recent Files</h3><a href={`/clients/${clientId}/files`} className="text-primary text-sm">View all files</a></div>
        <EmptyState icon={Upload} title="Add files" description="Drag and drop files here" actionLabel="Upload file" onAction={() => toast.info("Open Files tab to upload")} />
      </Card>
      <Card className="p-5">
        <div className="flex justify-between items-center mb-3"><h3 className="font-semibold">Notes</h3><a href={`/clients/${clientId}/notes`} className="text-primary text-sm">Add a note</a></div>
        <EmptyState icon={StickyNote} title="No notes" description="There are no notes for this client." actionLabel="Add note" onAction={() => toast.info("Open Notes tab")} />
      </Card>
    </div>
  );
}

function Communication({ clientId }: { clientId: string }) {
  const allMessages = useAppStore((s) => s.messages);
  const addMessage = useAppStore((s) => s.addMessage);
  const msgs = useMemo(() => allMessages.filter((m) => m.clientId === clientId), [allMessages, clientId]);
  const [text, setText] = useState("");
  const send = () => {
    if (!text.trim()) return;
    addMessage({ id: uid(), clientId, from: "Staff", to: "Client", channel: "Portal", body: text, sentAt: new Date().toLocaleString() });
    setText(""); toast.success("Message sent");
  };
  return (
    <Card className="p-5">
      <div className="flex gap-2 text-xs mb-4">{["All","Email","SMS","Portal messages"].map((f) => <button key={f} className="px-2 py-1 rounded bg-muted">{f}</button>)}</div>
      <div className="space-y-3 mb-4 max-h-96 overflow-y-auto">
        {msgs.map((m) => (
          <div key={m.id} className={`p-3 rounded-lg ${m.from === "Staff" ? "bg-primary/10 ml-12" : "bg-muted mr-12"}`}>
            <div className="text-xs text-muted-foreground mb-1">{m.from} • {m.channel} • {m.sentAt}</div>
            <div className="text-sm">{m.body}</div>
          </div>
        ))}
      </div>
      <div className="flex gap-2"><Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a message…" rows={2} /><Button onClick={send}><Send className="w-4 h-4" /></Button></div>
    </Card>
  );
}

// Internal-only: notes and their images are never exposed to the client app.
function Notes({ clientId }: { clientId: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [pendingImages, setPendingImages] = useState<File[]>([]);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["client-notes", clientId],
    queryFn: () => notesAdminApi.list(clientId),
  });
  const notes = data?.data.notes ?? [];

  const createMutation = useMutation({
    mutationFn: () => notesAdminApi.create(clientId, text.trim(), pendingImages),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["client-notes", clientId] });
      setText(""); setPendingImages([]); setOpen(false);
      toast.success("Note added");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const addImagesMutation = useMutation({
    mutationFn: ({ noteId, files }: { noteId: string; files: File[] }) => notesAdminApi.addImages(noteId, files),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["client-notes", clientId] });
      toast.success("Image(s) added");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteImageMutation = useMutation({
    mutationFn: (imageId: string) => notesAdminApi.deleteImage(imageId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["client-notes", clientId] }),
    onError: (err: Error) => toast.error(err.message),
  });

  const viewImage = async (imageId: string) => {
    try {
      const res = await notesAdminApi.getImageDownloadUrl(imageId);
      window.open(res.data.downloadUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not open image");
    }
  };

  if (isLoading) return (
    <Card className="p-5"><div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div></Card>
  );
  if (isError) return (
    <Card className="p-5"><div className="flex flex-col items-center gap-3 py-8 text-muted-foreground"><WifiOff className="h-8 w-8" /><p>Could not load notes.</p><Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button></div></Card>
  );

  return (
    <Card className="p-5">
      <div className="flex justify-between mb-4">
        <h3 className="font-semibold">Notes</h3>
        <Button size="sm" onClick={() => setOpen(true)}><Plus className="w-4 h-4 mr-1" />Add note</Button>
      </div>
      <p className="text-xs text-muted-foreground -mt-3 mb-4">Internal — visible to admin staff only, never shown to the client.</p>
      {notes.length === 0 ? (
        <EmptyState icon={StickyNote} title="No notes" description="There are no notes for this client." actionLabel="Add note" onAction={() => setOpen(true)} />
      ) : (
        <div className="space-y-3">
          {notes.map((n: ClientNote) => (
            <div key={n.id} className="p-3 border border-border rounded">
              <div className="flex items-center justify-between mb-1">
                <div className="text-xs text-muted-foreground">{n.authorName ?? "Admin"} • {fmtDate(n.createdAt)}</div>
                <label className="inline-flex cursor-pointer text-xs text-primary hover:underline items-center gap-1">
                  <ImagePlus className="w-3.5 h-3.5" /> Add image
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? []);
                      if (files.length) addImagesMutation.mutate({ noteId: n.id, files });
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
              {n.text && <div className="text-sm whitespace-pre-wrap">{n.text}</div>}
              {n.images.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {n.images.map((img) => (
                    <div key={img.id} className="group/img relative">
                      <button
                        type="button"
                        onClick={() => viewImage(img.id)}
                        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-muted text-xs hover:bg-muted/70"
                        title={img.originalFilename}
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-muted-foreground" />
                        <span className="max-w-[140px] truncate">{img.originalFilename}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteImageMutation.mutate(img.id)}
                        className="absolute -top-1.5 -right-1.5 hidden group-hover/img:flex items-center justify-center w-4 h-4 rounded-full bg-destructive text-destructive-foreground"
                        title="Remove image"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add note</DialogTitle></DialogHeader>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder="Note text…" />
          <label className="inline-flex cursor-pointer text-sm text-primary hover:underline items-center gap-1.5 w-fit">
            <ImagePlus className="w-4 h-4" /> Attach image(s)
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => setPendingImages((prev) => [...prev, ...Array.from(e.target.files ?? [])])}
            />
          </label>
          {pendingImages.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {pendingImages.map((f, i) => (
                <div key={i} className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-muted text-xs">
                  <ImageIcon className="w-3.5 h-3.5 text-muted-foreground" />
                  <span className="max-w-[140px] truncate">{f.name}</span>
                  <button type="button" onClick={() => setPendingImages((prev) => prev.filter((_, idx) => idx !== i))}>
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => { setOpen(false); setText(""); setPendingImages([]); }}>Cancel</Button>
            <Button
              onClick={() => { if (!text.trim() && pendingImages.length === 0) return; createMutation.mutate(); }}
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? <><Loader2 className="h-4 w-4 animate-spin mr-1" />Saving…</> : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function Files({ clientId }: { clientId: string }) {
  const allFiles = useAppStore((s) => s.files);
  const addFile = useAppStore((s) => s.addFile);
  const files = useMemo(() => allFiles.filter((f) => f.clientId === clientId), [allFiles, clientId]);
  const onUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files; if (!list) return;
    Array.from(list).forEach((f) => addFile({ id: uid(), clientId, name: f.name, type: f.type || "file", size: f.size, uploadedAt: new Date().toLocaleString(), uploadedBy: "Staff" }));
    toast.success(`${list.length} file(s) uploaded`);
  };
  return (
    <Card className="p-5">
      <div className="flex justify-between mb-4"><h3 className="font-semibold">Files</h3>
        <label className="inline-flex"><input type="file" multiple className="hidden" onChange={onUpload} /><span className="cursor-pointer inline-flex items-center px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-sm"><Upload className="w-4 h-4 mr-1.5" />Upload</span></label></div>
      {files.length === 0 ? (
        <label className="block border-2 border-dashed border-border rounded-lg p-12 text-center cursor-pointer hover:bg-muted/30">
          <input type="file" multiple className="hidden" onChange={onUpload} />
          <Upload className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
          <div className="font-medium">Add files</div><div className="text-sm text-muted-foreground">Drag and drop files here</div>
        </label>
      ) : (
        <table className="w-full text-sm"><thead className="text-xs uppercase text-muted-foreground border-b border-border"><tr><th className="text-left py-2">Name</th><th className="text-left py-2">Type</th><th className="text-right py-2">Size</th><th className="text-left py-2 pl-4">Uploaded</th><th className="text-left py-2">By</th></tr></thead>
          <tbody>{files.map((f) => <tr key={f.id} className="border-b border-border last:border-0"><td className="py-2"><FileText className="w-4 h-4 inline mr-2 text-muted-foreground" />{f.name}</td><td>{f.type}</td><td className="text-right">{(f.size/1024).toFixed(1)} KB</td><td className="pl-4">{f.uploadedAt}</td><td>{f.uploadedBy}</td></tr>)}</tbody></table>
      )}
    </Card>
  );
}

function fmtFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Renders one task-type config field with the correct input for its declared type. */
function ConfigFieldInput({
  field, value, onChange,
}: {
  field: ConfigFieldDef;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const label = (
    <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
      {field.label}{field.required && <span className="text-rose-500"> *</span>}
    </label>
  );

  if (field.type === "boolean") {
    // Yes/No — matches the spec's Yes/No columns (T5, T4A, T5018)
    return (
      <div className="flex items-center justify-between gap-2">
        {label}
        <select
          className="border border-border rounded-md h-8 px-2 text-sm bg-background"
          value={value === true ? "yes" : value === false ? "no" : ""}
          onChange={(e) => onChange(e.target.value === "" ? null : e.target.value === "yes")}
        >
          <option value="">—</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      </div>
    );
  }

  if (field.type === "select") {
    return (
      <div>
        {label}
        <select
          className="mt-1 w-full border border-border rounded-md h-9 px-2 text-sm bg-background"
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value || null)}
        >
          <option value="">Select…</option>
          {(field.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </div>
    );
  }

  if (field.type === "textarea") {
    return (
      <div>
        {label}
        <Textarea
          className="mt-1"
          rows={2}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    );
  }

  // text | number | date | password
  return (
    <div>
      {label}
      <Input
        className="mt-1"
        type={field.type === "number" ? "number" : field.type === "date" ? "date" : field.type === "password" ? "password" : "text"}
        value={(value as string) ?? ""}
        onChange={(e) => onChange(field.type === "number" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value)}
      />
    </div>
  );
}

const isOfferedStatus = (s: string, taskType?: string | null) => adminStatusesFor(taskType).includes(s);
// A task can sit on a status its dropdown doesn't offer (e.g. a generated task's
// "Request Tax return information"). List it too, or the select shows "On Hold".
const statusOptions = (current: string, taskType?: string | null): string[] =>
  isOfferedStatus(current, taskType) ? adminStatusesFor(taskType) : [current, ...adminStatusesFor(taskType)];

function Tasks({ clientId }: { clientId: string }) {
  const queryClient = useQueryClient();
  const HST_QUARTERLY_SUBTASK = "Email client for quarterly tax payment";
  const HST_MAIN_TASK_OPTIONS = [
    { key: "sales_tax_hst", label: "Sales tax HST" },
    { key: "hst_quarterly_payment", label: "HST quarterly payment" },
  ] as const;
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    title: "",
    taskType: "CORPORATE_TAX_RETURN" as string,
    adminStatus: "Data not received" as AdminStatus,
    description: "",
    openDate: "",
    dueDate: "",
    assignedTo: "",
  });
  const [newDocRequests, setNewDocRequests] = useState<RequestDraft[]>([]);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // ── Edit-task dialog ──
  // Holds the task being edited; null when the dialog is closed.
  const [editing, setEditing] = useState<ApiTask | null>(null);
  const [editForm, setEditForm] = useState({
    title: "", adminStatus: "Data not received" as AdminStatus,
    description: "", openDate: "", dueDate: "", assignedTo: "", supportAssignedTo: "",
  });
  const [editConfig, setEditConfig] = useState<Record<string, unknown>>({});
  const [editDocRequests, setEditDocRequests] = useState<RequestDraft[]>([]);
  // ── Missing-data request (shown once the task is "Partial Data received") ──
  const [missing, setMissing] = useState<{ period: string; note: string; outstandingKeys: string[] }>(
    { period: "", note: "", outstandingKeys: [] }
  );
  const [missingBusy, setMissingBusy] = useState(false);
  // The admin's own wording for each outstanding field (copies; the document requests themselves are untouched).
  const [missingNames, setMissingNames] = useState<Record<string, string>>({});
  // The first "Request Data" (before any data has arrived): period + note to the client.
  const [requestData, setRequestData] = useState<{ period: string; note: string }>({ period: "", note: "" });
  const [requestBusy, setRequestBusy] = useState(false);
  // The outstanding list follows the task's document requests (all ticked) until
  // the admin ticks/unticks it by hand or a missing-data request was already
  // saved for this task.
  const [outstandingTouched, setOutstandingTouched] = useState(false);
  const [hadSavedMissingRequest, setHadSavedMissingRequest] = useState(false);
  const requestKeys = editDocRequests.filter((r) => r.key).map((r) => r.key as string).join("|");
  useEffect(() => {
    if (outstandingTouched || hadSavedMissingRequest) return;
    setMissing((m) => {
      const next = requestKeys ? requestKeys.split("|") : [];
      return JSON.stringify(m.outstandingKeys) === JSON.stringify(next) ? m : { ...m, outstandingKeys: next };
    });
  }, [requestKeys, outstandingTouched, hadSavedMissingRequest]);
  useEffect(() => {
    if (editForm.adminStatus === "Partial Data received") {
      setMissing((m) => (m.note.trim() ? m : { ...m, note: DEFAULT_MISSING_NOTE }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editForm.adminStatus]);
  const [savingEdit, setSavingEdit] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);

  // Staff a task can be assigned to. Cheap and shared across every dialog.
  const { data: adminsRes } = useQuery({
    queryKey: ["assignable-admins"],
    queryFn: () => assignableAdminsApi.list(),
    staleTime: 300_000,
  });
  const assignableAdmins = adminsRes?.data ?? [];

  // ── Task-detail panel: Comments / Activity sub-tab, new-comment draft ──
  const [detailTab, setDetailTab] = useState<"comments" | "activity">("comments");
  const [newComment, setNewComment] = useState("");

  // Task-type config values (e.g. Payroll: nextPayDate, payrollFrequency, WCB…)
  const [config, setConfig] = useState<Record<string, unknown>>({});
  const setConfigValue = (key: string, value: unknown) =>
    setConfig((prev) => ({ ...prev, [key]: value }));

  const [selectedSubtasks, setSelectedSubtasks] = useState<string[]>([]);
  const [hstMainTasks, setHstMainTasks] = useState<string[]>(HST_MAIN_TASK_OPTIONS.map((o) => o.key));

  const { data: taskTypesRes } = useQuery({
    queryKey: ["task-types"],
    queryFn: () => metaApi.getTaskTypes(),
    staleTime: 60_000,
  });
  const workflowTypes: TaskTypeInfo[] = taskTypesRes?.data ?? [];

  const ALLOWED_TASK_KEYS = ["CORPORATE_TAX_RETURN", "HST", "BOOKKEEPING", "PAYROLL"];
  const allowedWorkflowTypes = workflowTypes.filter((t) => ALLOWED_TASK_KEYS.includes(t.key));
  const activeSubtasks = allowedWorkflowTypes.find((t) => t.key === form.taskType)?.subtasks ?? [];
  const availableSubtasks = useMemo(() => {
    if (form.taskType !== "HST") return activeSubtasks;
    const hstSalesSubtasks = activeSubtasks.filter((s) => s !== HST_QUARTERLY_SUBTASK);
    const out: string[] = [];
    if (hstMainTasks.includes("sales_tax_hst")) out.push(...hstSalesSubtasks);
    if (hstMainTasks.includes("hst_quarterly_payment") && activeSubtasks.includes(HST_QUARTERLY_SUBTASK)) {
      out.push(HST_QUARTERLY_SUBTASK);
    }
    return out;
  }, [form.taskType, activeSubtasks, hstMainTasks]);

  // Active and Closed are fetched separately. Closed is paged — a long-lived
  // client accumulates years of them and the tab must stay cheap to open,
  // while "Load more" keeps the old rows reachable rather than dropping them.
  const CLOSED_PAGE_SIZE = 10;
  const [closedPage, setClosedPage] = useState(1);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["client-tasks", clientId, "active"],
    queryFn: () => tasksApi.listForClientByState(clientId, false, 1, 500),
    staleTime: 15_000,
  });

  const { data: closedData, isFetching: closedFetching } = useQuery({
    queryKey: ["client-tasks", clientId, "closed", closedPage],
    queryFn: () => tasksApi.listForClientByState(clientId, true, closedPage, CLOSED_PAGE_SIZE),
    staleTime: 15_000,
    // Keeps the rows already on screen visible while the next page loads,
    // so "Load more" appends instead of blanking the table.
    placeholderData: (prev) => prev,
  });

  const active: ApiTask[] = data?.data ?? [];
  // Pages accumulate: every page up to `closedPage` stays rendered.
  const [closedAcc, setClosedAcc] = useState<ApiTask[]>([]);
  useEffect(() => {
    const rows = closedData?.data;
    if (!rows) return;
    setClosedAcc((prev) => {
      const merged = closedPage === 1 ? rows : [...prev, ...rows];
      // Dedup by id — a task closed between two page fetches can otherwise
      // shift rows across the page boundary and appear twice.
      return Array.from(new Map(merged.map((t) => [t.id, t])).values());
    });
  }, [closedData, closedPage]);

  const table = useTaskFilterSort(active, (adminsRes?.data ?? []).map((a) => a.name).sort());
  const closedTotal = closedData?.pagination?.total_items ?? 0;
  const hasMoreClosed = closedAcc.length < closedTotal;

  // Any mutation that can move a task between the two tables resets the
  // Closed list to page 1, so the accumulator can't hold stale rows.
  const invalidateTasks = () => {
    setClosedPage(1);
    setClosedAcc([]);
    queryClient.invalidateQueries({ queryKey: ["client-tasks", clientId] });
    queryClient.invalidateQueries({ queryKey: ["admin-tasks"] });
  };

  // The config schema for the currently selected workflow task type (empty for non-workflow types)
  const activeSchema = workflowTypes.find((t) => t.key === form.taskType)?.configSchema ?? [];

  useEffect(() => {
    if (!open) return;
    if (selectedSubtasks.length > 0) return;
    if (availableSubtasks.length > 0) setSelectedSubtasks(availableSubtasks);
  }, [open, selectedSubtasks.length, availableSubtasks]);

  useEffect(() => {
    setSelectedSubtasks((prev) => {
      const filtered = prev.filter((s) => availableSubtasks.includes(s));
      if (filtered.length === prev.length && filtered.every((v, i) => v === prev[i])) return prev;
      return filtered;
    });
  }, [availableSubtasks.join("||")]);

  // Whether a config field should render given its dependsOn rule.
  // Takes the config record explicitly so the create and edit dialogs can each
  // evaluate visibility against their own values.
  const configFieldVisible = (f: ConfigFieldDef, values: Record<string, unknown>): boolean => {
    // Shared installment fields must work for both T2 and HST flows.
    if (f.key === "taxYearEnd" || f.key === "taxAmount") {
      return values.craInstallmentInT2 === true || values.craInstallmentInHST === true;
    }
    if (!f.dependsOn) return true;
    return values[f.dependsOn.field] === f.dependsOn.value;
  };

  const handleCreate = async () => {
    if (!form.title.trim()) { toast.error("Task title is required"); return; }

    // Validate required config fields (that are currently visible)
    const missing = activeSchema
      .filter((f) => f.required && configFieldVisible(f, config))
      .filter((f) => { const v = config[f.key]; return v === undefined || v === null || v === ""; });
    if (missing.length) {
      toast.error(`Please fill: ${missing.map((f) => f.label).join(", ")}`);
      return;
    }
    if (availableSubtasks.length > 0 && selectedSubtasks.length === 0) {
      toast.error("Select at least one subtask");
      return;
    }

    try {
      // Only send config values for fields that belong to (and are visible for) this task type
      const configPayload: Record<string, unknown> = {};
      for (const f of activeSchema) {
        if (configFieldVisible(f, config) && config[f.key] !== undefined && config[f.key] !== "") {
          configPayload[f.key] = config[f.key];
        }
      }

      await tasksApi.create(clientId, {
        title: form.title,
        description: form.description || undefined,
        taskType: form.taskType,
        selectedSubtasks,
        adminStatus: form.adminStatus,
        assignedTo: form.assignedTo || null,
        openDate: form.openDate || undefined,
        dueDate: form.dueDate || undefined,
        documentRequests: newDocRequests.length ? newDocRequests : undefined,
        config: Object.keys(configPayload).length ? configPayload : undefined,
      });
      toast.success(
        form.openDate && form.openDate > new Date().toISOString().slice(0, 10)
          ? `Task scheduled — will appear for the client automatically on ${form.openDate}`
          : "Task assigned to client"
      );
      setOpen(false);
      setForm({ title: "", taskType: "CORPORATE_TAX_RETURN", adminStatus: "Data not received", description: "", openDate: "", dueDate: "", assignedTo: "" });
      setConfig({});
      setNewDocRequests([]);
      setHstMainTasks(HST_MAIN_TASK_OPTIONS.map((o) => o.key));
      setSelectedSubtasks([]);
      invalidateTasks();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to create task");
    }
  };

  const handleStatusChange = async (taskId: string, newStatus: AdminStatus) => {
    setUpdatingId(taskId);
    try {
      await tasksApi.update(taskId, { adminStatus: newStatus });
      toast.success(`Status → ${newStatus}`);
      invalidateTasks();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setUpdatingId(null);
    }
  };

  // A DATE column round-trips as a full ISO timestamp; <input type="date"> wants YYYY-MM-DD.
  const toDateInput = (v: string | null) => (v ? String(v).slice(0, 10) : "");

  const startEdit = (t: ApiTask) => {
    setEditForm({
      title: t.title ?? "",
      adminStatus: t.adminStatus as AdminStatus,
      description: t.description ?? "",
      openDate: toDateInput(t.openDate),
      dueDate: toDateInput(t.dueDate),
      assignedTo: t.assignedTo ?? "",
      supportAssignedTo: t.supportAssignedTo ?? "",
    });
    setEditConfig({ ...(t.config ?? {}) });
    const requests = (t.metadata?.documentRequests as Partial<TaskDocRequest>[] | undefined) ?? [];
    setEditDocRequests(requests.map(toRequestDraft));
    const mdr = t.metadata?.missingDataRequest as MissingDataRequest | undefined;
    setOutstandingTouched(false);
    setHadSavedMissingRequest(!!mdr);
    setMissingNames(Object.fromEntries((mdr?.items ?? []).map((it) => [it.key, it.name])));
    const bp = (t.metadata as { bookkeepingPeriod?: { start?: string; end?: string } } | undefined)?.bookkeepingPeriod;
    const dr = t.metadata?.dataRequest as DataRequest | undefined;
    const periodText = dr?.period ?? (bp?.start && bp?.end ? `${fmtDate(bp.start)} – ${fmtDate(bp.end)}` : "");
    setRequestData({ period: periodText, note: dr?.note ?? defaultRequestNote(periodText) });
    setMissing({
      period: mdr?.period ?? "",
      note: mdr?.note ?? "",
      // No saved request yet: carry every request into the missing-data
      // section by default.
      outstandingKeys: mdr?.outstandingKeys ??
        requests.filter((r) => r.key).map((r) => r.key as string),
    });
    setDetailTab("comments");
    setNewComment("");
    setEditing(t);
  };

  // A non-modal dialog does not lock page scroll; without this the page's scrollbar
  // stays and covers the editor's right edge.
  const editorOpen = editing !== null;
  useEffect(() => {
    if (!editorOpen) return;
    const previous = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => { document.documentElement.style.overflow = previous; };
  }, [editorOpen]);

  // The Tasks page and Dashboard link here with the task id in the hash.
  useEffect(() => {
    const wanted = window.location.hash.slice(1);
    if (!wanted) return;
    const task = [...(data?.data ?? []), ...closedAcc].find((t) => t.id === wanted);
    if (!task) return;
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    startEdit(task);
  }, [data, closedAcc]);

  const handleSaveEdit = async () => {
    if (!editing) return;
    if (!editForm.title.trim()) { toast.error("Task title is required"); return; }

    // Only send config keys this task type actually declares and shows, so an
    // edit can't smuggle in stale fields from a previously selected type.
    const schema = workflowTypes.find((t) => t.key === editing.taskType)?.configSchema ?? [];
    const configPayload: Record<string, unknown> = {};
    for (const f of schema) {
      if (!configFieldVisible(f, editConfig)) continue;
      if (editConfig[f.key] !== undefined) configPayload[f.key] = editConfig[f.key];
    }

    // A request with no name has no key either, so the server would drop it
    // silently — say so instead of appearing to save it.
    const unnamed = editDocRequests.filter((r) => !(r.name ?? "").trim() && !(r.key ?? "").trim());
    if (unnamed.length) { toast.error("Every document request needs a field name"); return; }

    setSavingEdit(true);
    try {
      await tasksApi.update(editing.id, {
        title: editForm.title.trim(),
        // The server rejects a status it doesn't know, so leave an unlisted one untouched.
        ...(isOfferedStatus(editForm.adminStatus, editing.taskType) ? { adminStatus: editForm.adminStatus } : {}),
        // null, not undefined — an omitted key would leave a cleared description in place.
        description: editForm.description.trim() || null,
        openDate: editForm.openDate || null,
        dueDate: editForm.dueDate || null,
        assignedTo: editForm.assignedTo || null,
        supportAssignedTo: editForm.supportAssignedTo || null,
        documentRequests: editDocRequests,
        ...(Object.keys(configPayload).length > 0 ? { config: configPayload } : {}),
      });
      toast.success("Task updated");
      setEditing(null);
      invalidateTasks();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to update task");
    } finally {
      setSavingEdit(false);
    }
  };

  // ── Task-detail panel data: comments, attachments, activity ──
  const { data: detailData, isLoading: detailLoading } = useQuery({
    queryKey: ["task-detail", editing?.id],
    queryFn: () => taskDetailApi.get(editing!.id),
    enabled: editing !== null,
  });
  const detail = detailData?.data;

  // What the client has actually uploaded against this task's document requests.
  const { data: docsData } = useQuery({
    queryKey: ["task-docs", editing?.id],
    queryFn: () => taskDocsApi.get(editing!.id),
    enabled: editing !== null,
  });

  const handleDownloadTaskDoc = async (documentId: string) => {
    try {
      const res = await taskDocsApi.getDownloadUrl(documentId, true);
      window.open(res.data.downloadUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not open that file");
    }
  };

  const handleDownloadAllDocs = async () => {
    if (!editing) return;
    setDownloadingZip(true);
    try {
      const safe = (editing.title || "task").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 60);
      await taskDocsApi.downloadArchive(editing.id, `${safe}_documents.zip`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not build the archive");
    } finally {
      setDownloadingZip(false);
    }
  };

  const handleDownloadDocZip = async (key: string, name: string) => {
    if (!editing) return;
    try {
      const safe = `${editing.title || "task"}_${name}`.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 90);
      await taskDocsApi.downloadArchive(editing.id, `${safe}.zip`, key);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not build the archive");
    }
  };

  const sendRequestData = async (sendEmail: boolean) => {
    if (!editing) return;
    setRequestBusy(true);
    try {
      const res = await taskDocsApi.requestData(editing.id, {
        period: requestData.period.trim() || undefined,
        note: requestData.note.trim() || undefined,
        sendEmail,
      });
      if (res.data.emailError) toast.warning(res.message);
      else toast.success(sendEmail ? "Data requested and emailed to the client" : "Data request saved");
      queryClient.invalidateQueries({ queryKey: ["task-docs", editing.id] });
      invalidateTasks();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not request the data");
    } finally {
      setRequestBusy(false);
    }
  };

  const saveMissingData = async (sendEmail: boolean) => {
    if (!editing) return;
    if (!missing.period.trim() && !missing.note.trim() && missing.outstandingKeys.length === 0) {
      toast.error("Add a period, a note, or tick the documents still outstanding");
      return;
    }
    setMissingBusy(true);
    try {
      const res = await taskDocsApi.saveMissingDataRequest(editing.id, {
        period: missing.period.trim() || undefined,
        note: missing.note.trim() || undefined,
        outstandingKeys: missing.outstandingKeys,
        items: missing.outstandingKeys
          .map((key) => ({ key, name: (missingNames[key] ?? "").trim() }))
          .filter((it) => it.name && it.name !== (editDocRequests.find((r) => r.key === it.key)?.name ?? "")),
        sendEmail,
      });
      // The request saves even when the email fails — the server says which.
      if (res.data.emailError) toast.warning(res.message);
      else toast.success(sendEmail ? "Saved and emailed to the client" : "Missing-data request saved");
      setEditForm((f) => ({ ...f, adminStatus: "Partial Data received" as AdminStatus }));
      queryClient.invalidateQueries({ queryKey: ["task-docs", editing.id] });
      invalidateTasks();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the request");
    } finally {
      setMissingBusy(false);
    }
  };

  const clearMissingData = async () => {
    if (!editing) return;
    setMissingBusy(true);
    try {
      await taskDocsApi.clearMissingDataRequest(editing.id);
      setMissing({ period: "", note: "", outstandingKeys: [] });
      setMissingNames({});
      toast.success("Missing-data request cleared");
      queryClient.invalidateQueries({ queryKey: ["task-docs", editing.id] });
      invalidateTasks();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear the request");
    } finally {
      setMissingBusy(false);
    }
  };

  const addCommentMutation = useMutation({
    mutationFn: (text: string) => taskDetailApi.addComment(editing!.id, text),
    onSuccess: () => {
      setNewComment("");
      queryClient.invalidateQueries({ queryKey: ["task-detail", editing?.id] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const uploadAttachmentsMutation = useMutation({
    mutationFn: (files: File[]) => taskDetailApi.uploadAttachments(editing!.id, files),
    onSuccess: () => {
      toast.success("Attachment(s) added");
      queryClient.invalidateQueries({ queryKey: ["task-detail", editing?.id] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteAttachmentMutation = useMutation({
    mutationFn: (attachmentId: string) => taskDetailApi.deleteAttachment(attachmentId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["task-detail", editing?.id] }),
    onError: (err: Error) => toast.error(err.message),
  });

  const handleDownloadAttachment = async (attachmentId: string) => {
    try {
      const res = await taskDetailApi.getAttachmentDownloadUrl(attachmentId);
      window.open(res.data.downloadUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not open attachment");
    }
  };

  const handleDelete = async (taskId: string) => {
    if (!confirm("Delete this task?")) return;
    try {
      await tasksApi.delete(taskId);
      toast.success("Task deleted");
      invalidateTasks();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  };

  // ── Mark as done / reopen ──
  // Admin-side only: the client's own pending/complete state is untouched,
  // so closing a task they never submitted doesn't read back to them as done.
  const [closingTask, setClosingTask] = useState<ApiTask | null>(null);
  const [closeBusy, setCloseBusy] = useState(false);

  const confirmClose = async () => {
    if (!closingTask) return;
    setCloseBusy(true);
    try {
      await tasksApi.close(closingTask.id);
      toast.success(`"${closingTask.title}" moved to Closed tasks`);
      setClosingTask(null);
      if (editing?.id === closingTask.id) setEditing(null);
      invalidateTasks();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not close the task");
    } finally {
      setCloseBusy(false);
    }
  };

  const handleReopen = async (task: ApiTask) => {
    try {
      await tasksApi.reopen(task.id);
      toast.success(`"${task.title}" reopened`);
      invalidateTasks();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not reopen the task");
    }
  };

  if (isLoading) return <div className="flex items-center gap-2 text-muted-foreground py-8 justify-center"><Loader2 className="w-4 h-4 animate-spin" /> Loading tasks…</div>;
  if (isError) return (
    <div className="flex flex-col items-center gap-3 py-12 text-center">
      <WifiOff className="w-8 h-8 text-destructive" />
      <div className="text-destructive font-medium">Backend not reachable</div>
      <div className="text-muted-foreground text-sm">Run: <code className="bg-muted px-1.5 py-0.5 rounded text-xs">cd backend && node src/index.js</code></div>
      <Button size="sm" onClick={() => refetch()}>Retry</Button>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button onClick={() => {
          if (form.taskType === "HST") {
            setHstMainTasks(HST_MAIN_TASK_OPTIONS.map((o) => o.key));
          }
          setSelectedSubtasks(availableSubtasks);
          setOpen(true);
        }}><Plus className="w-4 h-4 mr-1" />Assign task</Button>
      </div>

      {/* ── Active tasks ── */}
      <Card className="p-0 overflow-hidden">
        <div className="px-4 py-3 border-b border-border font-semibold text-sm">Active tasks ({table.filtered ? `${table.rows.length} of ${active.length}` : active.length})</div>
        {active.length > 0 && table.controls}
        {active.length === 0 ? (
          <div className="px-4 py-6 text-sm text-muted-foreground text-center">No active tasks</div>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase text-muted-foreground bg-muted/40">
              <tr>
                {table.header("title", "Task", "px-4")}
                {table.header("taskType", "Type")}
                {table.header("frequency", "Frequency")}
                {table.header("assignee", "Processing Team")}
                {table.header("support", "Support Team")}
                {table.header("clientStatus", "Client Status")}
                {table.header("adminStatus", "Admin Status")}
                {table.header("periodEnd", "Period End")}
                {table.header("dueDate", "Due")}
                <th className="px-2 py-2 sticky right-0 bg-muted" />
              </tr>
            </thead>
            <tbody>
              {table.rows.length === 0 && (
                <tr><td colSpan={10} className="px-4 py-6 text-center text-muted-foreground">No tasks match these filters</td></tr>
              )}
              {table.rows.map((t) => (
                <tr key={t.id} onClick={() => startEdit(t)}
                  className="border-b border-border last:border-0 hover:bg-muted/40 cursor-pointer">
                  <td className="px-4 py-2.5 font-medium min-w-[180px]">{t.title}</td>
                  <td className="px-2 py-2.5 text-muted-foreground text-xs">{t.taskType ?? "—"}</td>
                  <td className="px-2 py-2.5 text-muted-foreground text-xs">{taskFrequency(t)}</td>
                  <td className="px-2 py-2.5 text-xs">
                    {t.assignedToName ?? <span className="text-muted-foreground">Unassigned</span>}
                  </td>
                  <td className="px-2 py-2.5 text-xs">
                    {t.supportAssignedToName ?? <span className="text-muted-foreground">Unassigned</span>}
                  </td>
                  <td className="px-2 py-2.5">
                    {t.status === "complete"
                      ? <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-medium">Submitted</span>
                      : <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-medium">Pending</span>}
                  </td>
                  <td className="px-2 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <select
                      value={t.adminStatus}
                      disabled={updatingId === t.id}
                      onChange={(e) => handleStatusChange(t.id, e.target.value as AdminStatus)}
                      className="text-xs border border-border rounded px-1.5 py-1 bg-background w-[150px] disabled:opacity-50"
                    >
                      {statusOptions(t.adminStatus, t.taskType).map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                    {updatingId === t.id && <Loader2 className="inline w-3 h-3 animate-spin ml-1 text-muted-foreground" />}
                  </td>
                  <td className="px-2 py-2.5 text-muted-foreground text-xs whitespace-nowrap">{t.periodEnd ? fmtDate(t.periodEnd) : "—"}</td>
                  <td className="px-2 py-2.5 text-muted-foreground text-xs whitespace-nowrap">{t.dueDate ? fmtDate(t.dueDate) : "—"}</td>
                  <td className="px-2 py-2.5 sticky right-0 bg-card border-l border-border" onClick={(e) => e.stopPropagation()}>
                    <div className="flex flex-col items-end gap-1 whitespace-nowrap">
                      <button onClick={() => startEdit(t)} className="text-xs text-primary hover:underline">Edit</button>
                      <button onClick={() => setClosingTask(t)} className="text-xs text-emerald-600 hover:underline inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />Mark as done
                      </button>
                      <button onClick={() => handleDelete(t.id)} className="text-xs text-destructive hover:underline">Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </Card>

      {/* ── Closed tasks ── */}
      {closedAcc.length > 0 && (
        <Card className="p-0 overflow-hidden">
          <div className="px-4 py-3 border-b border-border font-semibold text-sm">
            Closed tasks ({closedTotal})
          </div>
          <table className="w-full text-sm">
            <thead className="text-xs uppercase text-muted-foreground bg-muted/40">
              <tr>
                <th className="text-left px-4 py-2">Task</th>
                <th className="text-left px-4 py-2">Type</th>
                <th className="text-left px-4 py-2">Assignee</th>
                <th className="text-left px-4 py-2">Admin Status</th>
                <th className="text-left px-4 py-2">Closing date</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {closedAcc.map((t) => (
                <tr key={t.id} onClick={() => startEdit(t)}
                  className="border-b border-border last:border-0 hover:bg-muted/40 cursor-pointer">
                  <td className="px-4 py-2.5">{t.title}</td>
                  <td className="px-4 py-2.5 text-muted-foreground text-xs">{t.taskType ?? "—"}</td>
                  <td className="px-4 py-2.5 text-xs">
                    {t.assignedToName ?? <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-muted-foreground">{t.adminStatus}</td>
                  <td className="px-4 py-2.5 text-muted-foreground text-xs">
                    {fmtDate(t.closedAt ?? undefined)}
                    {t.closedByName && <span className="block text-[11px]">by {t.closedByName}</span>}
                  </td>
                  <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end">
                      <button onClick={() => handleReopen(t)} className="text-xs text-primary hover:underline">Reopen</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {hasMoreClosed && (
            <div className="px-4 py-3 border-t border-border flex justify-center">
              <Button variant="outline" size="sm" disabled={closedFetching}
                onClick={() => setClosedPage((p) => p + 1)}>
                {closedFetching && <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />}
                Load more ({closedTotal - closedAcc.length} older)
              </Button>
            </div>
          )}
        </Card>
      )}

      {/* ── Mark-as-done confirmation ── */}
      <Dialog open={closingTask !== null} onOpenChange={(o) => { if (!o && !closeBusy) setClosingTask(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Mark this task as done?</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            <span className="text-foreground font-medium">{closingTask?.title}</span> moves to Closed tasks.
            The client's own view of the task is unchanged, and you can reopen it at any time.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setClosingTask(null)} disabled={closeBusy}>Cancel</Button>
            <Button onClick={confirmClose} disabled={closeBusy}>
              {closeBusy && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}Yes, mark as done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Create task dialog ── */}
      <Dialog open={open} onOpenChange={setOpen}>
        {/* Capped at the screen height: the form scrolls, title and buttons stay put. */}
        <DialogContent className="max-w-md max-h-[90vh] flex flex-col gap-0 p-0">
          <DialogHeader className="px-6 pt-6 pb-3 shrink-0"><DialogTitle>Assign task to client</DialogTitle></DialogHeader>
          <div className="space-y-3 py-1 px-6 flex-1 min-h-0 overflow-y-auto">
            <div>
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Task title *</label>
              <Input placeholder="e.g. Upload T4 slips" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="mt-1" />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Task type</label>
              <select
                className="mt-1 w-full border border-border rounded-md h-9 px-2 text-sm bg-background"
                value={form.taskType}
                onChange={(e) => {
                  const taskType = e.target.value;
                  const wf = allowedWorkflowTypes.find((t) => t.key === taskType);
                  setConfig({}); // reset config values when task type changes
                  if (taskType === "HST") {
                    setHstMainTasks(HST_MAIN_TASK_OPTIONS.map((o) => o.key));
                  }
                  setSelectedSubtasks(wf?.subtasks ?? []);
                  setForm((f) => ({
                    ...f,
                    taskType,
                    // The new type may not offer the status already picked.
                    adminStatus: isOfferedStatus(f.adminStatus, taskType) ? f.adminStatus : "Data not received",
                    title: wf && (!f.title.trim() || allowedWorkflowTypes.some((t) => t.displayName === f.title))
                      ? wf.displayName
                      : f.title,
                  }));
                }}
              >
                {allowedWorkflowTypes.map((t) => (
                  <option key={t.key} value={t.key}>{t.displayName}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Assignee</label>
              <select className="mt-1 w-full border border-border rounded-md h-9 px-2 text-sm bg-background"
                value={form.assignedTo} onChange={(e) => setForm({ ...form, assignedTo: e.target.value })}>
                <option value="">Unassigned</option>
                {assignableAdmins.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Admin Status</label>
              <select className="mt-1 w-full border border-border rounded-md h-9 px-2 text-sm bg-background"
                value={form.adminStatus} onChange={(e) => setForm({ ...form, adminStatus: e.target.value as AdminStatus })}>
                {adminStatusesFor(form.taskType).map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Description (optional)</label>
              <Textarea placeholder="Instructions shown to the client…" value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })} rows={3} className="mt-1" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Open date (optional)</label>
                <Input type="date" value={form.openDate}
                  onChange={(e) => setForm({ ...form, openDate: e.target.value })} className="mt-1" />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Due date (optional)</label>
                <Input type="date" value={form.dueDate}
                  onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className="mt-1" />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground -mt-2">
              Leave open date blank to assign immediately. Set a future date to schedule it — the task appears for the client on its own that day, no approval step needed.
            </p>

            {/* ── Task-type config fields (e.g. Payroll: pay date, frequency, WCB…) ── */}
            {activeSchema.length > 0 && (
              <div className="rounded-md border border-border p-3 space-y-3 bg-muted/30">
                <div className="text-xs font-semibold text-foreground uppercase tracking-wide">
                  {workflowTypes.find((t) => t.key === form.taskType)?.displayName} details
                </div>
                {activeSchema.filter((f) => configFieldVisible(f, config)).map((f) => (
                  <ConfigFieldInput
                    key={f.key}
                    field={f}
                    value={config[f.key]}
                    onChange={(v) => setConfigValue(f.key, v)}
                  />
                ))}
              </div>
            )}

            {/* ── Documents requested from the client ── */}
            <div className="rounded-md border border-border p-3 bg-muted/30">
              <TaskDocRequestsConfig value={newDocRequests} onChange={setNewDocRequests} />
            </div>

            {/* ── HST main task list ── */}
            {form.taskType === "HST" && (
              <div>
                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  Main task list
                </label>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Select one or both main tasks.
                </p>
                <div className="mt-2 border border-border rounded-md divide-y divide-border">
                  {HST_MAIN_TASK_OPTIONS.map((opt) => (
                    <label key={opt.key} className="flex items-center gap-2 px-2.5 py-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-primary"
                        checked={hstMainTasks.includes(opt.key)}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? Array.from(new Set([...hstMainTasks, opt.key]))
                            : hstMainTasks.filter((k) => k !== opt.key);
                          setHstMainTasks(next);
                        }}
                      />
                      <span className="text-sm">{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* ── Subtask picker ── */}
            {availableSubtasks.length > 0 && (
              <div>
                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  Subtasks ({selectedSubtasks.length} selected)
                </label>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Select one or more subtasks to add under this task.
                </p>
                <div className="mt-2 max-h-48 overflow-y-auto border border-border rounded-md divide-y divide-border">
                  {availableSubtasks.map((subtask) => {
                    const selected = selectedSubtasks.includes(subtask);
                    return (
                      <label key={subtask} className="flex items-center gap-2 px-2.5 py-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={(e) =>
                            setSelectedSubtasks((prev) =>
                              e.target.checked
                                ? Array.from(new Set([...prev, subtask]))
                                : prev.filter((s) => s !== subtask)
                            )
                          }
                          className="h-4 w-4 accent-primary"
                        />
                        <div className="text-sm">{subtask}</div>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          <DialogFooter className="px-6 py-4 border-t border-border shrink-0">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate}>Assign task</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Task detail panel: edit fields, attachments, internal comments/activity ── */}
      {/* Not modal, so the app menu on the left stays usable while a task is open. */}
      <Dialog open={editing !== null} modal={false} onOpenChange={(o) => { if (!o) setEditing(null); }}>
        {/* Task editor: fills the viewport right of the 60px menu (cn/tailwind-merge lets
            these override the dialog's default centring, max-w-lg and rounded corners).
            z-[25] keeps it above the page and top bar but under the menu when that expands. */}
        <DialogContent
          onInteractOutside={(e) => e.preventDefault()}
          className="left-[60px] top-0 translate-x-0 translate-y-0 w-[calc(100vw-60px)] h-screen max-w-none max-h-none rounded-none sm:rounded-none flex flex-col p-0 gap-0 z-[25] data-[state=open]:slide-in-from-left-0 data-[state=open]:slide-in-from-top-0 data-[state=closed]:slide-out-to-left-0 data-[state=closed]:slide-out-to-top-0"
        >
          <DialogHeader className="px-5 pt-5 pb-3 border-b border-border shrink-0">
            <DialogTitle>{editing?.title ?? "Task"}</DialogTitle>
          </DialogHeader>
          {editing && (() => {
            const editSchema = workflowTypes.find((t) => t.key === editing.taskType)?.configSchema ?? [];
            return (
              <div className="grid grid-cols-1 lg:grid-cols-[1fr_440px] overflow-hidden flex-1 min-h-0">
                {/* ── Details (editable) ── */}
                <div className="space-y-3 p-5 overflow-y-auto border-b lg:border-b-0 lg:border-r border-border [&>*]:max-w-4xl">
                  <div>
                    <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Task title *</label>
                    <Input value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} className="mt-1" />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Task type</label>
                    {/* Read-only: changing the type would orphan the subtasks already created for this task. */}
                    <Input value={editing.taskType ?? "—"} disabled className="mt-1" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Processing team</label>
                      <select className="mt-1 w-full border border-border rounded-md h-9 px-2 text-sm bg-background"
                        value={editForm.assignedTo} onChange={(e) => setEditForm({ ...editForm, assignedTo: e.target.value })}>
                        <option value="">Unassigned</option>
                        {assignableAdmins.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Support team</label>
                      <select className="mt-1 w-full border border-border rounded-md h-9 px-2 text-sm bg-background"
                        value={editForm.supportAssignedTo} onChange={(e) => setEditForm({ ...editForm, supportAssignedTo: e.target.value })}>
                        <option value="">Unassigned</option>
                        {assignableAdmins.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Status of the task</label>
                    <select className="mt-1 w-full border border-border rounded-md h-9 px-2 text-sm bg-background"
                      value={editForm.adminStatus} onChange={(e) => setEditForm({ ...editForm, adminStatus: e.target.value as AdminStatus })}>
                      {statusOptions(editing.adminStatus, editing.taskType).map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                    {editing.closedAt && (
                      <p className="text-[11px] text-muted-foreground mt-1">
                        Closed {fmtDate(editing.closedAt)}{editing.closedByName ? ` by ${editing.closedByName}` : ""}.
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Description (optional)</label>
                    <Textarea placeholder="Instructions shown to the client…" value={editForm.description}
                      onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} rows={3} className="mt-1" />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Open date</label>
                      <Input type="date" value={editForm.openDate}
                        onChange={(e) => setEditForm({ ...editForm, openDate: e.target.value })} className="mt-1" />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Due date</label>
                      <Input type="date" value={editForm.dueDate}
                        onChange={(e) => setEditForm({ ...editForm, dueDate: e.target.value })} className="mt-1" />
                    </div>
                  </div>

                  {/* Bookkeeping period: set automatically when the task is generated (not editable). */}
                  {(() => {
                    const bp = (editing.metadata as { bookkeepingPeriod?: { start?: string; end?: string } } | undefined)?.bookkeepingPeriod;
                    return bp?.start && bp?.end ? (
                      <div>
                        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Bookkeeping period</label>
                        <p className="mt-1 text-sm">
                          {fmtDate(bp.start)} – {fmtDate(bp.end)}
                          <span className="ml-2 text-xs text-muted-foreground">auto-calculated; the client sees this period</span>
                        </p>
                      </div>
                    ) : null;
                  })()}

                  {/* Bookkeeping's config fields (frequency/quarter option) are deliberately
                      not shown here - they duplicate the auto-calculated, read-only
                      "Bookkeeping period" above, and editing them per-task doesn't make
                      sense (frequency is a client-level setting, set on the Bookkeeping
                      tab / Client Take-On, not per generated task). */}
                  {editSchema.length > 0 && editing.taskType !== "BOOKKEEPING" && (
                    <div className="rounded-md border border-border p-3 space-y-3 bg-muted/30">
                      <div className="text-xs font-semibold text-foreground uppercase tracking-wide">
                        {workflowTypes.find((t) => t.key === editing.taskType)?.displayName} details
                      </div>
                      {editSchema.filter((f) => configFieldVisible(f, editConfig)).map((f) => (
                        <ConfigFieldInput
                          key={f.key}
                          field={f}
                          value={editConfig[f.key]}
                          onChange={(v) => setEditConfig((prev) => ({ ...prev, [f.key]: v }))}
                        />
                      ))}
                    </div>
                  )}

                  {/* ── Documents requested from the client ──
                      Editable per task for every task type (Bookkeeping included): the
                      client's Bookkeeping-tab list only seeds new tasks. */}
                    <div className="rounded-md border border-border p-3 bg-muted/30">
                      <TaskDocRequestsConfig
                        value={editDocRequests}
                        onChange={setEditDocRequests}
                        requirements={docsData?.data.requirements}
                        onDownload={handleDownloadTaskDoc}
                        onDownloadAll={handleDownloadAllDocs}
                        downloadingAll={downloadingZip}
                        onDownloadZip={handleDownloadDocZip}
                      />
                    </div>

                  {/* ── Request data (first request, before any data has arrived) ──
                      Sends the document fields above to the client with a note and the
                      bookkeeping period. Reminders then repeat the same note. */}
                  {editForm.adminStatus !== "Partial Data received" && !editing.closedAt && (
                    <div className="rounded-md border border-primary/30 bg-primary/5 p-3 space-y-3">
                      <div>
                        <p className="text-sm font-medium">Request data from the client</p>
                        <p className="text-xs text-muted-foreground">
                          Emails the client the document fields listed above. Uses the requests saved
                          on this task — press Save changes first if you have just edited them.
                          {!editDocRequests.some((r) => r.key) && " (Add and save at least one document request above to enable this.)"}
                        </p>
                      </div>
                      <div>
                        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Period requested</label>
                        <Input className="mt-1" value={requestData.period} placeholder="e.g. Oct 1 – Oct 31"
                          onChange={(e) => setRequestData((r) => ({ ...r, period: e.target.value }))} />
                      </div>
                      <div>
                        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Note to the client</label>
                        <Textarea className="mt-1" rows={3} value={requestData.note}
                          onChange={(e) => setRequestData((r) => ({ ...r, note: e.target.value }))} />
                      </div>
                      {(editing.metadata?.dataRequest as DataRequest | undefined)?.requestedAt && (
                        <p className="text-[11px] text-muted-foreground">
                          Last requested {fmtDate((editing.metadata?.dataRequest as DataRequest).requestedAt!)}.
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" disabled={requestBusy || !editDocRequests.some((r) => r.key)} onClick={() => sendRequestData(true)}>
                          {requestBusy && <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />}
                          <Send className="w-3.5 h-3.5 mr-1" />Request Data
                        </Button>
                        <Button size="sm" variant="outline" disabled={requestBusy || !editDocRequests.some((r) => r.key)} onClick={() => sendRequestData(false)}>
                          Save without emailing
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* ── Missing data (opens on "Partial Data received") ──
                      Narrows the ask to what is still outstanding and switches
                      the chaser emails from "send your documents" to "we are
                      still missing these". */}
                  {editForm.adminStatus === "Partial Data received" && (
                    <div className="rounded-md border border-amber-300/60 bg-amber-50/60 dark:bg-amber-950/20 p-3 space-y-3">
                      <div>
                        <p className="text-sm font-medium">Request the missing data</p>
                        <p className="text-xs text-muted-foreground">
                          Tick what is still outstanding and name the period. From now on the
                          client's reminders ask for these items instead of the full set.
                        </p>
                      </div>

                      <div>
                        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Period requested</label>
                        <Input
                          className="mt-1" placeholder="e.g. Jan 2026 – Mar 2026"
                          value={missing.period}
                          onChange={(e) => setMissing((m) => ({ ...m, period: e.target.value }))}
                        />
                      </div>

                      {editDocRequests.filter((r) => r.key).length > 0 && (
                        <div>
                          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Still outstanding</label>
                          <div className="mt-1 border border-border rounded-md divide-y divide-border bg-background">
                            {editDocRequests.filter((r) => r.key).map((r) => (
                              <label key={r.key} className="flex items-center gap-2 px-2.5 py-1.5 cursor-pointer text-sm">
                                <input
                                  type="checkbox"
                                  className="h-4 w-4 accent-primary"
                                  checked={missing.outstandingKeys.includes(r.key!)}
                                  onChange={(e) => { setOutstandingTouched(true); setMissing((m) => ({
                                    ...m,
                                    outstandingKeys: e.target.checked
                                      ? [...new Set([...m.outstandingKeys, r.key!])]
                                      : m.outstandingKeys.filter((k) => k !== r.key),
                                  })); }}
                                />
                                <span>{r.name || r.key}</span>
                              </label>
                            ))}
                          </div>
                          {missing.outstandingKeys.length > 0 && (
                            <div className="mt-2 space-y-1.5">
                              <p className="text-[11px] text-muted-foreground">
                                What the client is asked for (edit the wording, e.g. "Bank - 0049 - Oct 1 to 15 Data missing"). The original requests above are not changed.
                              </p>
                              {editDocRequests.filter((r) => r.key && missing.outstandingKeys.includes(r.key)).map((r) => (
                                <Input
                                  key={r.key} className="h-8 text-sm"
                                  value={missingNames[r.key!] ?? r.name ?? ""}
                                  onChange={(e) => setMissingNames((n) => ({ ...n, [r.key!]: e.target.value }))}
                                  aria-label={`Wording for ${r.name || r.key}`}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      <div>
                        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Note to the client</label>
                        <Textarea
                          className="mt-1" rows={3}
                          placeholder="What exactly is missing, and anything they need to know…"
                          value={missing.note}
                          onChange={(e) => setMissing((m) => ({ ...m, note: e.target.value }))}
                        />
                      </div>

                      {docsData?.data.missingDataRequest?.requestedAt && (
                        <p className="text-[11px] text-muted-foreground">
                          Last requested {fmtDate(docsData.data.missingDataRequest.requestedAt)}
                          {docsData.data.missingDataRequest.requestedByName
                            ? ` by ${docsData.data.missingDataRequest.requestedByName}` : ""}.
                        </p>
                      )}

                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" disabled={missingBusy} onClick={() => saveMissingData(true)}>
                          {missingBusy && <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />}
                          <Send className="w-3.5 h-3.5 mr-1" />Request Documents
                        </Button>
                        <Button size="sm" variant="outline" disabled={missingBusy} onClick={() => saveMissingData(false)}>
                          Save without emailing
                        </Button>
                        {docsData?.data.missingDataRequest && (
                          <Button size="sm" variant="ghost" className="text-destructive" disabled={missingBusy} onClick={clearMissingData}>
                            Clear
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* ── Attachments + Comments/Activity ── */}
                <div className="flex flex-col overflow-hidden min-h-0">
                  <div className="p-4 border-b border-border shrink-0">
                    <div className="flex items-center justify-between mb-2">
                      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Attachments</div>
                      <label className="inline-flex items-center gap-1 text-xs text-primary hover:underline cursor-pointer">
                        <Paperclip className="w-3.5 h-3.5" /> Add
                        <input
                          type="file"
                          multiple
                          className="hidden"
                          disabled={uploadAttachmentsMutation.isPending}
                          onChange={(e) => {
                            const files = Array.from(e.target.files ?? []);
                            if (files.length) uploadAttachmentsMutation.mutate(files);
                            e.target.value = "";
                          }}
                        />
                      </label>
                    </div>
                    {uploadAttachmentsMutation.isPending && (
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="w-3 h-3 animate-spin" /> Uploading…</div>
                    )}
                    {detailLoading && <div className="text-xs text-muted-foreground">Loading…</div>}
                    {!detailLoading && (detail?.attachments.length ?? 0) === 0 && (
                      <div className="text-xs text-muted-foreground">No attachments yet</div>
                    )}
                    <div className="space-y-1.5 max-h-28 overflow-y-auto">
                      {detail?.attachments.map((a: TaskAttachment) => (
                        <div key={a.id} className="flex items-center justify-between gap-2 text-xs bg-muted/40 rounded px-2 py-1.5">
                          <button onClick={() => handleDownloadAttachment(a.id)} className="flex items-center gap-1.5 min-w-0 text-left hover:underline">
                            <FileText className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
                            <span className="truncate">{a.originalFilename}</span>
                          </button>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-muted-foreground">{fmtFileSize(a.fileSize)}</span>
                            <button onClick={() => deleteAttachmentMutation.mutate(a.id)} className="text-muted-foreground hover:text-destructive">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex border-b border-border shrink-0">
                    <button
                      onClick={() => setDetailTab("comments")}
                      className={`flex-1 flex items-center justify-center gap-1.5 text-xs font-medium py-2 border-b-2 ${detailTab === "comments" ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
                    >
                      <MessageSquare className="w-3.5 h-3.5" /> Comments
                    </button>
                    <button
                      onClick={() => setDetailTab("activity")}
                      className={`flex-1 flex items-center justify-center gap-1.5 text-xs font-medium py-2 border-b-2 ${detailTab === "activity" ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
                    >
                      <History className="w-3.5 h-3.5" /> All activity
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0">
                    {detailLoading && <div className="text-xs text-muted-foreground">Loading…</div>}

                    {!detailLoading && detailTab === "comments" && (
                      (detail?.comments.length ?? 0) === 0
                        ? <div className="text-xs text-muted-foreground">No comments yet — internal only, never shown to the client.</div>
                        : detail!.comments.map((c: TaskComment) => (
                          <div key={c.id} className="text-sm">
                            <div className="flex items-baseline gap-2 mb-0.5">
                              <span className="font-medium text-xs">{c.authorName ?? "Admin"}</span>
                              <span className="text-[11px] text-muted-foreground">{fmtDate(c.createdAt)}</span>
                            </div>
                            <div className="whitespace-pre-wrap text-muted-foreground">{c.text}</div>
                          </div>
                        ))
                    )}

                    {!detailLoading && detailTab === "activity" && (
                      (detail?.activity.length ?? 0) === 0
                        ? <div className="text-xs text-muted-foreground">No activity recorded yet.</div>
                        : detail!.activity.map((a) => (
                          <div key={a.id} className="text-xs">
                            <div className="flex items-baseline gap-2">
                              <span className="font-medium">{a.performedByName ?? "System"}</span>
                              <span className="text-muted-foreground">{fmtDate(a.createdAt)}</span>
                            </div>
                            <div className="text-muted-foreground mt-0.5">{a.notes || a.action}</div>
                          </div>
                        ))
                    )}
                  </div>

                  {detailTab === "comments" && (
                    <div className="p-3 border-t border-border shrink-0">
                      <Textarea
                        placeholder="Add a comment — internal, never shown to the client…"
                        value={newComment}
                        onChange={(e) => setNewComment(e.target.value)}
                        rows={2}
                        className="text-sm mb-2"
                      />
                      <div className="flex justify-end">
                        <Button
                          size="sm"
                          disabled={!newComment.trim() || addCommentMutation.isPending}
                          onClick={() => addCommentMutation.mutate(newComment.trim())}
                        >
                          {addCommentMutation.isPending ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Send className="w-3.5 h-3.5 mr-1" />}
                          Comment
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
          <DialogFooter className="px-5 py-3 border-t border-border shrink-0 sm:justify-between">
            <div>
              {editing && (editing.closedAt
                ? <Button variant="outline" size="sm" onClick={() => handleReopen(editing)} disabled={savingEdit}>Reopen task</Button>
                : <Button variant="outline" size="sm" onClick={() => setClosingTask(editing)} disabled={savingEdit}>
                    <CheckCircle2 className="w-4 h-4 mr-1 text-emerald-600" />Mark as done
                  </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setEditing(null)} disabled={savingEdit}>Cancel</Button>
              <Button onClick={handleSaveEdit} disabled={savingEdit}>
                {savingEdit && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}Save changes
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── On-Boarding Details tab (read-only view of client's submission) ─────────────
function OnboardingTab({ clientId }: { clientId: string }) {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["client-onboarding", clientId],
    queryFn:  () => onboardingAdminApi.get(clientId),
  });

  if (isLoading) return (
    <Card className="p-5"><div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div></Card>
  );
  if (isError) return (
    <Card className="p-5"><div className="flex flex-col items-center gap-3 py-8 text-muted-foreground"><WifiOff className="h-8 w-8" /><p>Could not load onboarding details.</p><Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button></div></Card>
  );

  const schema = data?.data.schema;
  const sub = data?.data.submission;
  const answers = (sub?.answers ?? {}) as Record<string, unknown>;
  const status = sub?.status ?? "not_started";

  const renderValue = (f: OnboardingField) => {
    const v = answers[f.key];
    if (f.type === "ack") {
      const m = (v ?? {}) as { confirmed?: boolean; remark?: string };
      const ackText = m.confirmed ? "Confirmed" : "Not confirmed";
      const fullText = m.remark ? `${ackText} — ${m.remark}` : ackText;
      return <CopyableValue value={fullText} />;
    }
    if (f.type === "group") {
      const items = Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
      if (!items.length) return <span className="text-muted-foreground">—</span>;
      return (
        <div className="space-y-2 mt-1">
          {items.map((item, i) => (
            <div key={i} className="rounded-md border border-border p-2 bg-muted/30">
              <div className="text-[10px] uppercase font-semibold text-muted-foreground mb-1">{f.itemLabel ?? "Item"} {i + 1}</div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                {(f.fields ?? []).map((sub2) => (
                  <div key={sub2.key}><span className="text-muted-foreground">{sub2.label}: </span><CopyableValue value={String(item[sub2.key] ?? "")} /></div>
                ))}
              </div>
            </div>
          ))}
        </div>
      );
    }
    const s = v === undefined || v === null ? "" : String(v);
    return <CopyableValue value={s} />;
  };

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-semibold">On-Boarding Details</h3>
            <p className="text-xs text-muted-foreground mt-0.5">Submitted by the client from the app.</p>
          </div>
          <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${status === "submitted" ? "bg-emerald-50 text-emerald-700" : status === "draft" ? "bg-amber-50 text-amber-700" : "bg-muted text-muted-foreground"}`}>
            {status === "submitted" ? "Submitted" : status === "draft" ? "Draft (in progress)" : "Not started"}
          </span>
        </div>
      </Card>

      {status === "not_started" ? (
        <Card className="p-5"><EmptyState icon={FileQuestion} title="Nothing submitted yet" description="The client has not filled in their on-boarding details." /></Card>
      ) : (
        (schema?.sections ?? []).map((section: OnboardingSection) => (
          <Card key={section.key} className="p-5">
            <h4 className="font-semibold mb-3">{section.title}</h4>
            <div className="space-y-3">
              {section.fields.map((f) => (
                <div key={f.key} className="grid grid-cols-1 sm:grid-cols-[240px_1fr] gap-1 sm:gap-4 text-sm border-b border-border last:border-0 pb-3 last:pb-0">
                  <div className="text-muted-foreground">{f.label}</div>
                  <div className="text-foreground">{renderValue(f)}</div>
                </div>
              ))}
            </div>
          </Card>
        ))
      )}

      <OnboardingDocuments clientId={clientId} />
    </div>
  );
}

function ClientTakeOnTab({ clientId }: { clientId: string }) {
  const qc = useQueryClient();
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [editMode, setEditMode] = useState(false);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["client-take-on", clientId],
    queryFn: () => clientTakeOnAdminApi.get(clientId),
  });

  const saveMutation = useMutation({
    mutationFn: (submit: boolean) => clientTakeOnAdminApi.save(clientId, { answers, submit }),
    onSuccess: (_res, submit) => {
      toast.success(submit ? "Client take-on completed. Email notification sent." : "Client take-on draft saved.");
      setEditMode(false);
      qc.invalidateQueries({ queryKey: ["client-take-on", clientId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (isLoading) {
    return <Card className="p-5"><div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div></Card>;
  }
  if (isError || !data?.data) {
    return (
      <Card className="p-5">
        <div className="flex flex-col items-center gap-3 py-8 text-muted-foreground">
          <WifiOff className="h-8 w-8" />
          <p>Could not load client take-on data.</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button>
        </div>
      </Card>
    );
  }

  const schema = data.data.schema;
  const submission = data.data.submission;
  const currentAnswers = editMode ? answers : (submission.answers ?? {});
  const status = submission.status ?? "not_started";

  const startEdit = () => {
    setAnswers({ ...(submission.answers ?? {}) });
    setEditMode(true);
  };

  const updateAnswer = (key: string, value: unknown) => {
    setAnswers((prev) => ({ ...prev, [key]: value }));
  };

  const updateGroup = (key: string, idx: number, subKey: string, value: unknown) => {
    const items = Array.isArray(answers[key]) ? [...(answers[key] as Record<string, unknown>[])] : [];
    while (items.length <= idx) items.push({});
    items[idx] = { ...items[idx], [subKey]: value };
    updateAnswer(key, items);
  };

  const addGroupItem = (key: string) => {
    const items = Array.isArray(answers[key]) ? [...(answers[key] as Record<string, unknown>[])] : [];
    items.push({});
    updateAnswer(key, items);
  };

  const removeGroupItem = (key: string, idx: number) => {
    const items = Array.isArray(answers[key]) ? [...(answers[key] as Record<string, unknown>[])] : [];
    items.splice(idx, 1);
    updateAnswer(key, items);
  };

  const renderReadOnly = (f: OnboardingField) => {
    const v = currentAnswers[f.key];
    if (f.type === "group") {
      const items = Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
      if (!items.length) return <span className="text-muted-foreground">—</span>;
      return (
        <div className="space-y-2">
          {items.map((item, i) => (
            <div key={i} className="rounded-md border border-border p-2 bg-muted/30 text-sm">
              <div className="text-[10px] uppercase text-muted-foreground mb-1">{f.itemLabel ?? "Item"} {i + 1}</div>
              {(f.fields ?? []).map((sf) => (
                <div key={sf.key}><span className="text-muted-foreground">{sf.label}: </span><CopyableValue value={String(item[sf.key] ?? "")} /></div>
              ))}
            </div>
          ))}
        </div>
      );
    }
    const s = v === undefined || v === null || String(v).trim() === "" ? "" : String(v);
    return <span className="text-sm"><CopyableValue value={s} /></span>;
  };

  const renderEditor = (f: OnboardingField) => {
    const v = answers[f.key];
    if (f.type === "textarea") {
      return <Textarea value={String(v ?? "")} onChange={(e) => updateAnswer(f.key, e.target.value)} rows={3} />;
    }
    if (f.type === "select") {
      return (
        <select className="w-full border border-border rounded-md h-9 px-2 text-sm bg-background" value={String(v ?? "")} onChange={(e) => updateAnswer(f.key, e.target.value)}>
          <option value="">Select…</option>
          {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      );
    }
    if (f.type === "date") {
      return <Input type="date" value={String(v ?? "")} onChange={(e) => updateAnswer(f.key, e.target.value)} />;
    }
    if (f.type === "number") {
      return <Input type="number" value={String(v ?? "")} onChange={(e) => updateAnswer(f.key, e.target.value === "" ? null : Number(e.target.value))} />;
    }
    if (f.type === "group") {
      const items = Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
      return (
        <div className="space-y-2">
          {items.map((item, i) => (
            <div key={i} className="rounded-md border border-border p-3 space-y-2">
              <div className="flex justify-between items-center">
                <div className="text-xs font-semibold text-muted-foreground uppercase">{f.itemLabel ?? "Item"} {i + 1}</div>
                <button className="text-xs text-destructive hover:underline" onClick={() => removeGroupItem(f.key, i)}>Remove</button>
              </div>
              {(f.fields ?? []).map((sf) => (
                <div key={sf.key}>
                  <label className="text-xs text-muted-foreground">{sf.label}</label>
                  {sf.type === "textarea" ? (
                    <Textarea className="mt-1" rows={2} value={String(item[sf.key] ?? "")} onChange={(e) => updateGroup(f.key, i, sf.key, e.target.value)} />
                  ) : sf.type === "select" ? (
                    <select className="mt-1 w-full border border-border rounded-md h-9 px-2 text-sm bg-background" value={String(item[sf.key] ?? "")} onChange={(e) => updateGroup(f.key, i, sf.key, e.target.value)}>
                      <option value="">Select…</option>
                      {(sf.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : (
                    <Input className="mt-1" value={String(item[sf.key] ?? "")} onChange={(e) => updateGroup(f.key, i, sf.key, e.target.value)} />
                  )}
                </div>
              ))}
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => addGroupItem(f.key)}>Add {f.itemLabel ?? "Item"}</Button>
        </div>
      );
    }
    if (f.digits) {
      return (
        <Input inputMode="numeric" value={String(v ?? "")} placeholder={`${f.digits} digits`}
          onChange={(e) => updateAnswer(f.key, e.target.value.replace(/\D/g, "").slice(0, f.digits))} />
      );
    }
    return <Input value={String(v ?? "")} onChange={(e) => updateAnswer(f.key, e.target.value)} />;
  };

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-semibold">Client Take-On</h3>
            <p className="text-xs text-muted-foreground mt-0.5">Business onboarding capture from the Client Take-On sheet.</p>
          </div>
          <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${status === "submitted" ? "bg-emerald-50 text-emerald-700" : status === "draft" ? "bg-amber-50 text-amber-700" : "bg-muted text-muted-foreground"}`}>
            {status === "submitted" ? "Completed" : status === "draft" ? "Draft" : "Not started"}
          </span>
        </div>
      </Card>

      {schema.sections.filter((s: OnboardingSection) => !s.tab).map((section: OnboardingSection) => (
        <Card key={section.key} className="p-5">
          <h4 className="font-semibold mb-3">{section.title}</h4>
          <div className="space-y-3">
            {section.fields.map((f) => (
              <div key={f.key} className="grid grid-cols-1 sm:grid-cols-[260px_1fr] gap-1 sm:gap-4 text-sm border-b border-border last:border-0 pb-3 last:pb-0">
                <div className="text-muted-foreground">{f.label}{f.required ? " *" : ""}</div>
                <div>{editMode ? renderEditor(f) : renderReadOnly(f)}</div>
              </div>
            ))}
          </div>
        </Card>
      ))}

      <ClientAttachments clientId={clientId} />

      <div className="flex justify-end gap-2">
        {!editMode ? (
          <Button onClick={startEdit}>Edit</Button>
        ) : (
          <>
            <Button variant="outline" onClick={() => setEditMode(false)}>Cancel</Button>
            <Button variant="outline" onClick={() => saveMutation.mutate(false)} disabled={saveMutation.isPending}>
              Save Draft
            </Button>
            <Button onClick={() => saveMutation.mutate(true)} disabled={saveMutation.isPending}>
              {saveMutation.isPending ? <><Loader2 className="h-4 w-4 animate-spin mr-1" />Saving…</> : "Complete & Notify"}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

// ── Service detail tab (e.g. Bookkeeping) ─────────────────────────────────────
// Renders the Client Take-On section flagged with `tab: "<slug>"`. The answers
// live in the same client_take_on_submissions.answers blob as the main sheet —
// these fields were split out because they change over a client's life, and
// editing them here re-drives task generation.
function ServiceDetailTab({ clientId, tab }: { clientId: string; tab: string }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Record<string, unknown> | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["client-take-on", clientId],
    queryFn: () => clientTakeOnAdminApi.get(clientId),
  });

  const saveMutation = useMutation({
    // The endpoint replaces the whole answers blob, so merge onto the saved
    // answers rather than sending this tab's fields alone.
    mutationFn: (values: Record<string, unknown>) =>
      clientTakeOnAdminApi.save(clientId, {
        answers: { ...(data?.data.submission.answers ?? {}), ...values },
        submit: false,
      }),
    onSuccess: () => {
      toast.success("Saved. Tasks will regenerate from the new schedule.");
      setDraft(null);
      qc.invalidateQueries({ queryKey: ["client-take-on", clientId] });
      qc.invalidateQueries({ queryKey: ["client-tasks", clientId] });
      qc.invalidateQueries({ queryKey: ["admin-tasks"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (isLoading) return (
    <Card className="p-5"><div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div></Card>
  );
  if (isError || !data?.data) return (
    <Card className="p-5"><div className="flex flex-col items-center gap-3 py-8 text-muted-foreground"><WifiOff className="h-8 w-8" /><p>Could not load these details.</p><Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button></div></Card>
  );

  const section = data.data.schema.sections.find((s: OnboardingSection) => s.tab === tab);
  if (!section) return (
    <Card className="p-5"><EmptyState icon={FileQuestion} title="Nothing to configure" /></Card>
  );

  const saved = (data.data.submission.answers ?? {}) as Record<string, unknown>;

  // Reachable by URL after the service is switched back off — say so rather
  // than silently offering settings that no longer drive anything.
  if (section.showWhen && saved[section.showWhen.field] !== section.showWhen.value) {
    return (
      <Card className="p-5">
        <EmptyState
          icon={FileQuestion}
          title={`${section.title} is switched off`}
          description={`Set ${section.title} to "Yes" in the Services section of Client Take-On to configure it.`}
        />
      </Card>
    );
  }

  const values = draft ?? saved;
  // Compared as JSON, not by identity: the Due Date rule is an object, and
  // `!==` would call every render dirty the moment one existed.
  const dirty = draft !== null && section.fields.some(
    (f) => JSON.stringify(draft[f.key] ?? null) !== JSON.stringify(saved[f.key] ?? null)
  );
  const set = (key: string, v: unknown) => setDraft({ ...(draft ?? saved), [key]: v });
  // Field-level conditional — e.g. hst_quarter_option only when hst_period is "Quarterly".
  const visibleFields = section.fields.filter((f) => !f.dependsOn || values[f.dependsOn.field] === f.dependsOn.value);

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <h3 className="font-semibold">{section.title}</h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          Drives automatic {section.title.toLowerCase()} task generation. Changing the frequency or
          first date here creates tasks for any new periods it opens up.
        </p>
      </Card>

      <Card className="p-5">
        <div className="space-y-3">
          {visibleFields.map((f) => (
            <div
              key={f.key}
              className={f.type === "documentRequests"
                ? "border-b border-border last:border-0 pb-3 last:pb-0"
                : "grid grid-cols-1 sm:grid-cols-[260px_1fr] gap-1 sm:gap-4 text-sm border-b border-border last:border-0 pb-3 last:pb-0"}
            >
              {f.type === "documentRequests" ? (
                <>
                  <TaskDocRequestsConfig
                    value={(values[f.key] as RequestDraft[] | undefined) ?? []}
                    onChange={(v) => set(f.key, v)}
                  />
                  {f.placeholder && <p className="text-xs text-muted-foreground mt-1.5">{f.placeholder}</p>}
                </>
              ) : (
              <>
              <label className="text-muted-foreground pt-2">{f.label}{f.required ? " *" : ""}</label>
              <div>
                {f.type === "duerule" ? (
                  <>
                    <DueRuleField
                      value={values[f.key] as DueRule | null}
                      onChange={(v) => set(f.key, v)}
                    />
                    {f.placeholder && <p className="text-xs text-muted-foreground mt-1.5">{f.placeholder}</p>}
                  </>
                ) : f.type === "chaser" ? (
                  <>
                    <ChaserScheduleField
                      value={values[f.key] as ChaserSchedule | null}
                      onChange={(v) => set(f.key, v)}
                    />
                    {f.placeholder && <p className="text-xs text-muted-foreground mt-1.5">{f.placeholder}</p>}
                  </>
                ) : f.type === "select" ? (
                  <select
                    className="w-full border border-border rounded-md h-9 px-2 text-sm bg-background"
                    value={String(values[f.key] ?? f.defaultValue ?? "")}
                    onChange={(e) => set(f.key, e.target.value)}
                  >
                    <option value="">Select…</option>
                    {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : f.type === "date" ? (
                  <>
                    <Input
                      type="date" value={String(values[f.key] ?? "")}
                      min={f.futureOnly ? tomorrowYMD() : undefined}
                      onChange={(e) => set(f.key, e.target.value)}
                    />
                    {f.futureOnly && <p className="text-xs text-muted-foreground mt-1">Must be a future date.</p>}
                  </>
                ) : f.type === "textarea" ? (
                  <Textarea rows={3} value={String(values[f.key] ?? "")} onChange={(e) => set(f.key, e.target.value)} />
                ) : (
                  <Input value={String(values[f.key] ?? "")} onChange={(e) => set(f.key, e.target.value)} />
                )}
              </div>
              </>
              )}
            </div>
          ))}
        </div>
      </Card>

      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => setDraft(null)} disabled={!dirty || saveMutation.isPending}>
          Reset
        </Button>
        <Button onClick={() => saveMutation.mutate(draft ?? {})} disabled={!dirty || saveMutation.isPending}>
          {saveMutation.isPending ? <><Loader2 className="h-4 w-4 animate-spin mr-1" />Saving…</> : "Save changes"}
        </Button>
      </div>
    </div>
  );
}

// Default "note to the client" wording (editable by the admin).
const defaultRequestNote = (period?: string) =>
  period ? `Please upload the requested data for the period ${period}.` : "Please upload the requested data.";
const DEFAULT_MISSING_NOTE = "We have received your data, but some of it is missing. Please upload the items listed below.";

// Local calendar tomorrow as YYYY-MM-DD, for the future-only date picker's `min`.
function tomorrowYMD(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ── General Documentation tab ──────────────────────────────────────────────────
function GeneralDocs({ clientId }: { clientId: string }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<{ enabled: boolean; fields: Partial<GeneralDocField>[] }>({ enabled: true, fields: [] });

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["client-general-docs", clientId],
    queryFn:  () => generalDocsAdminApi.get(clientId),
  });

  const status = data?.data as (GeneralDocStatus & { config: { enabled: boolean; fields: GeneralDocField[]; updatedAt: string } | null; uploads: Array<{ id: string; fieldKey: string; slotIndex: number; fileName: string; originalFilename: string; fileType: string | null; uploadedAt: string }> }) | undefined;

  const saveMutation = useMutation({
    mutationFn: () => generalDocsAdminApi.save(clientId, draft),
    onSuccess: () => {
      toast.success("General documentation config saved");
      setEditing(false);
      qc.invalidateQueries({ queryKey: ["client-general-docs", clientId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (uploadId: string) => generalDocsAdminApi.deleteUpload(uploadId),
    onSuccess: () => {
      toast.success("Upload deleted");
      qc.invalidateQueries({ queryKey: ["client-general-docs", clientId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const requestReuploadMutation = useMutation({
    mutationFn: ({ uploadId, reason }: { uploadId: string; reason?: string }) =>
      generalDocsAdminApi.requestReupload(uploadId, reason),
    onSuccess: () => {
      toast.success("Re-upload requested — client notified by email");
      qc.invalidateQueries({ queryKey: ["client-general-docs", clientId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const handleView = async (uploadId: string) => {
    try {
      const r = await generalDocsAdminApi.getDownloadUrl(uploadId);
      window.open(r.data.downloadUrl, "_blank", "noopener,noreferrer");
    } catch { toast.error("Could not load file"); }
  };

  const handleDownload = async (uploadId: string) => {
    try {
      const r = await generalDocsAdminApi.getDownloadUrl(uploadId, true);
      window.open(r.data.downloadUrl, "_blank", "noopener,noreferrer");
    } catch { toast.error("Could not download file"); }
  };

  const handleRequestReupload = (uploadId: string) => {
    const reason = prompt("Why does the client need to re-send this? (optional — this note is included in the email)");
    if (reason === null) return; // cancelled
    requestReuploadMutation.mutate({ uploadId, reason: reason.trim() || undefined });
  };

  const [zipBusy, setZipBusy] = useState(false);
  const downloadAllGeneralDocs = async () => {
    setZipBusy(true);
    try { await generalDocsAdminApi.downloadArchive(clientId, "general_documents.zip"); }
    catch (err) { toast.error(err instanceof Error ? err.message : "Could not build the archive"); }
    finally { setZipBusy(false); }
  };

  const startEdit = () => {
    setDraft({
      enabled: status?.enabled ?? true,
      fields:  status?.config?.fields ?? [],
    });
    setEditing(true);
  };

  const overallColor = {
    submitted:   "bg-emerald-50 text-emerald-700",
    partial:     "bg-amber-50 text-amber-700",
    pending:     "bg-slate-100 text-slate-600",
    not_required: "bg-slate-100 text-slate-400",
  }[status?.overall ?? "pending"] ?? "bg-slate-100 text-slate-600";

  if (isLoading) return <div className="flex justify-center py-10 text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin mr-2" />Loading…</div>;
  if (isError) return (
    <div className="text-center py-10"><div className="text-destructive mb-2">Failed to load</div><Button size="sm" onClick={() => refetch()}>Retry</Button></div>
  );

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-semibold">General Documentation</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Pre-task document checklist configured for this client
          </p>
        </div>
        <div className="flex items-center gap-2">
          {status?.overall && (
            <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${overallColor}`}>
              {status.overall === "submitted" ? "All submitted" :
               status.overall === "partial"   ? "Partial uploads" :
               status.overall === "not_required" ? "Not configured" : "Pending"}
            </span>
          )}
          {status?.enabled && !editing && (
            <Button size="sm" variant="outline" disabled={zipBusy} onClick={downloadAllGeneralDocs}>
              {zipBusy ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Download className="w-3.5 h-3.5 mr-1" />}
              Download all (ZIP)
            </Button>
          )}
          {!editing && (
            <Button size="sm" variant="outline" onClick={startEdit}>
              {status?.config ? "Edit Config" : "Configure"}
            </Button>
          )}
        </div>
      </div>

      {/* Config editor */}
      {editing ? (
        <Card className="p-4">
          <GeneralDocsConfig value={draft} onChange={setDraft} />
          <div className="flex justify-end gap-2 mt-4 pt-4 border-t">
            <Button variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
            <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
              {saveMutation.isPending ? <><Loader2 className="w-4 h-4 mr-1 animate-spin" />Saving…</> : "Save Configuration"}
            </Button>
          </div>
        </Card>
      ) : !status?.enabled ? (
        <Card className="p-8 text-center text-muted-foreground">
          <p className="text-sm">General Documentation is not configured for this client.</p>
          <Button size="sm" className="mt-3" onClick={startEdit}>Configure</Button>
        </Card>
      ) : (
        <>
          {/* Fields + uploads */}
          <div className="space-y-3">
            {(status?.fields ?? []).map((field) => (
              <Card key={field.key} className="p-4">
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <p className="font-medium text-sm">{field.name}</p>
                    {field.notes && <p className="text-xs text-muted-foreground mt-0.5">{field.notes}</p>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                      field.status === "complete" ? "bg-emerald-50 text-emerald-700" :
                      field.status === "optional" ? "bg-slate-100 text-slate-500" :
                      "bg-amber-50 text-amber-700"
                    }`}>
                      {field.status === "complete" ? `${field.uploadedCount} uploaded` :
                       field.status === "optional" ? "Optional" :
                       `${field.pendingCount} pending`}
                    </span>
                    {field.required && (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-red-50 text-red-600 font-medium">Required</span>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                  {field.slots.map((slot) => (
                    <div key={slot.slotIndex} className={`border rounded-md p-2.5 text-xs ${
                      slot.status === "uploaded" ? "bg-emerald-50 border-emerald-200"
                        : slot.status === "reupload_requested" ? "bg-amber-50 border-amber-200"
                        : "bg-muted/50 border-dashed"
                    }`}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-medium text-muted-foreground">Slot {slot.slotIndex}</span>
                        {slot.status === "reupload_requested" && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 font-medium">Re-upload requested</span>
                        )}
                      </div>
                      {slot.uploadedFile ? (
                        <div className="space-y-1">
                          <p className="truncate font-medium" title={slot.uploadedFile.originalFilename}>
                            {slot.uploadedFile.originalFilename}
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            {new Date(slot.uploadedFile.uploadedAt).toLocaleDateString()}
                          </p>
                          {slot.uploadedFile.reuploadReason && (
                            <p className="text-[10px] text-amber-700 italic">"{slot.uploadedFile.reuploadReason}"</p>
                          )}
                          <div className="flex flex-wrap gap-x-1.5 gap-y-0.5 mt-1">
                            <button className="text-primary hover:underline text-[10px]" onClick={() => handleView(slot.uploadedFile!.id)}>View</button>
                            <span className="text-muted-foreground">·</span>
                            <button className="text-primary hover:underline text-[10px]" onClick={() => handleDownload(slot.uploadedFile!.id)}>Download</button>
                            <span className="text-muted-foreground">·</span>
                            <button
                              className="text-amber-700 hover:underline text-[10px] disabled:opacity-50"
                              disabled={slot.status === "reupload_requested"}
                              onClick={() => handleRequestReupload(slot.uploadedFile!.id)}
                            >Re-request</button>
                            <span className="text-muted-foreground">·</span>
                            <button
                              className="text-destructive hover:underline text-[10px]"
                              onClick={() => {
                                if (confirm("Delete this upload?")) deleteMutation.mutate(slot.uploadedFile!.id);
                              }}
                            >Delete</button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-muted-foreground">Not uploaded</p>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ── Profiles tab ───────────────────────────────────────────────────────────────
function ProfilesTab({ clientId }: { clientId: string }) {
  const qc = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [newProfile, setNewProfile] = useState({ profileName: "", businessName: "", profileType: "business" });

  const { data, isLoading } = useQuery({
    queryKey: ["client-profiles", clientId],
    queryFn: () => profilesAdminApi.list(clientId),
  });
  const profiles: UserProfile[] = data?.data ?? [];

  const addMutation = useMutation({
    mutationFn: () => profilesAdminApi.create(clientId, { ...newProfile }),
    onSuccess: () => {
      toast.success("Profile added");
      setShowAdd(false);
      setNewProfile({ profileName: "", businessName: "", profileType: "business" });
      qc.invalidateQueries({ queryKey: ["client-profiles", clientId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => profilesAdminApi.delete(id),
    onSuccess: () => { toast.success("Profile removed"); qc.invalidateQueries({ queryKey: ["client-profiles", clientId] }); },
    onError: (err: Error) => toast.error(err.message),
  });

  if (isLoading) return <div className="flex justify-center py-10"><Loader2 className="w-4 h-4 animate-spin" /></div>;

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="font-semibold">Business Profiles</h3>
          <p className="text-xs text-muted-foreground">Manage multiple business contexts for this client</p>
        </div>
        <Button size="sm" onClick={() => setShowAdd(true)}><Plus className="w-4 h-4 mr-1" />Add Profile</Button>
      </div>

      <div className="space-y-2">
        {profiles.map((p) => (
          <Card key={p.id} className="p-4 flex items-center justify-between">
            <div>
              <p className="font-medium text-sm">{p.profileName}</p>
              {p.businessName && <p className="text-xs text-muted-foreground">{p.businessName}</p>}
              <div className="flex items-center gap-2 mt-1">
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground capitalize">{p.profileType}</span>
                {p.isDefault && <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary font-medium">Default</span>}
              </div>
            </div>
            {!p.isDefault && (
              <button
                className="text-xs text-destructive hover:underline"
                onClick={() => { if (confirm("Remove this profile?")) deleteMutation.mutate(p.id); }}
              >Remove</button>
            )}
          </Card>
        ))}
        {profiles.length === 0 && (
          <Card className="p-6 text-center text-muted-foreground text-sm">
            No profiles configured. Add one to enable profile selection.
          </Card>
        )}
      </div>

      {showAdd && (
        <Card className="p-4 space-y-3">
          <p className="text-sm font-medium">New Profile</p>
          <div className="space-y-2">
            <Input placeholder="Profile name (e.g. Main Business)" value={newProfile.profileName}
              onChange={(e) => setNewProfile({ ...newProfile, profileName: e.target.value })} />
            <Input placeholder="Business name (optional)" value={newProfile.businessName}
              onChange={(e) => setNewProfile({ ...newProfile, businessName: e.target.value })} />
          </div>
          <div className="flex gap-2 justify-end">
            <Button variant="outline" size="sm" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button size="sm" onClick={() => addMutation.mutate()} disabled={addMutation.isPending || !newProfile.profileName.trim()}>
              {addMutation.isPending ? "Adding…" : "Add Profile"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

function TimeEntries({ clientId }: { clientId: string }) {
  const allTimeEntries = useAppStore((s) => s.timeEntries);
  const items = useMemo(() => allTimeEntries.filter((t) => t.clientId === clientId), [allTimeEntries, clientId]);
  const total = useMemo(() => items.reduce((a, b) => a + b.hours, 0), [items]);
  return (
    <Card className="p-0 overflow-hidden">
      <div className="px-4 py-3 border-b border-border flex justify-between"><span className="font-semibold text-sm">Time entries — {total.toFixed(1)} hrs total</span><Button size="sm" onClick={() => toast.success("Time logged")}><Clock className="w-4 h-4 mr-1" />Log time</Button></div>
      <table className="w-full text-sm"><thead className="text-xs uppercase text-muted-foreground bg-muted/40"><tr><th className="text-left px-4 py-2">Date</th><th className="text-left px-4 py-2">Description</th><th className="text-right px-4 py-2">Hours</th><th className="text-right px-4 py-2">Rate</th><th className="text-right px-4 py-2">Amount</th><th className="text-left px-4 py-2 pl-6">Logged by</th></tr></thead>
        <tbody>{items.map((t) => <tr key={t.id} className="border-b border-border last:border-0"><td className="px-4 py-2.5">{fmtDate(t.date)}</td><td className="px-4 py-2.5">{t.description}</td><td className="px-4 py-2.5 text-right">{t.hours}</td><td className="px-4 py-2.5 text-right">{fmtMoney(t.rate)}</td><td className="px-4 py-2.5 text-right font-medium">{fmtMoney(t.hours * t.rate)}</td><td className="px-4 py-2.5 pl-6">{t.loggedBy}</td></tr>)}</tbody></table>
    </Card>
  );
}