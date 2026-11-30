// Documents staff upload for a client, each under a name they type.
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fmtDate } from "@/components/app/utils";
import { clientAttachmentsApi } from "@/lib/api";

export function ClientAttachments({ clientId }: { clientId: string }) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["client-attachments", clientId],
    queryFn: () => clientAttachmentsApi.list(clientId),
  });
  const items = data?.data ?? [];
  const refresh = () => qc.invalidateQueries({ queryKey: ["client-attachments", clientId] });
  const fail = (err: unknown, fallback: string) => toast.error(err instanceof Error ? err.message : fallback);

  const upload = async () => {
    if (!file || !name.trim()) return;
    setBusy(true);
    try {
      await clientAttachmentsApi.upload(clientId, name.trim(), file);
      setName(""); setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      toast.success("Document uploaded");
      refresh();
    } catch (err) { fail(err, "Upload failed"); }
    finally { setBusy(false); }
  };
  const download = async (id: string) => {
    try { window.open((await clientAttachmentsApi.getDownloadUrl(id)).data.downloadUrl, "_blank", "noopener,noreferrer"); }
    catch (err) { fail(err, "Could not download file"); }
  };
  const remove = async (id: string, label: string) => {
    if (!confirm(`Remove "${label}"?`)) return;
    try { await clientAttachmentsApi.remove(id); refresh(); }
    catch (err) { fail(err, "Could not remove it"); }
  };

  return (
    <Card className="p-5">
      <h4 className="font-semibold">Documents</h4>
      <p className="text-xs text-muted-foreground mb-3">Uploaded by your team. The client does not see these. 25 MB per file.</p>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Input placeholder="Document name" aria-label="Document name" value={name} onChange={(e) => setName(e.target.value)} className="h-9 w-[240px]" />
        <input ref={fileRef} type="file" aria-label="File" className="text-sm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <Button size="sm" onClick={upload} disabled={busy || !file || !name.trim()}>
          {busy ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Upload className="w-4 h-4 mr-1" />}Upload
        </Button>
      </div>
      {isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
        : isError ? <p className="text-sm text-destructive">Could not load the documents.</p>
        : items.length === 0 ? <p className="text-sm text-muted-foreground">No documents uploaded yet.</p>
        : (
          <ul className="divide-y divide-border text-sm">
            {items.map((a) => (
              <li key={a.id} className="flex items-center gap-3 py-2">
                <span className="w-[220px] shrink-0 font-medium truncate">{a.name}</span>
                <span className="flex-1 min-w-0 truncate text-muted-foreground">{a.fileName}</span>
                <span className="text-xs text-muted-foreground whitespace-nowrap">
                  {fmtDate(a.uploadedAt)}{a.uploadedByName ? ` · ${a.uploadedByName}` : ""}
                </span>
                <button className="text-xs text-primary hover:underline" onClick={() => download(a.id)}>Download</button>
                <button className="text-xs text-destructive hover:underline" onClick={() => remove(a.id, a.name)}>Remove</button>
              </li>
            ))}
          </ul>
        )}
    </Card>
  );
}
