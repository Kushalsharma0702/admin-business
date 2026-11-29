// The client's uploaded documents, shown (and downloadable) on the On-Boarding tab.
// Managing the checklist and asking for re-uploads stays on the General Docs tab.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { fmtDate } from "@/components/app/utils";
import { generalDocsAdminApi } from "@/lib/api";

type Upload = { id: string; fieldKey: string; originalFilename: string; fileName: string; uploadedAt: string };

export function OnboardingDocuments({ clientId }: { clientId: string }) {
  const [zipBusy, setZipBusy] = useState(false);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["client-general-docs", clientId],
    queryFn: () => generalDocsAdminApi.get(clientId),
  });
  const status = data?.data as unknown as { fields?: { key: string; name: string }[]; uploads?: Upload[] } | undefined;
  const uploads = status?.uploads ?? [];
  const nameOf = new Map((status?.fields ?? []).map((f) => [f.key, f.name]));

  const download = async (id: string) => {
    try {
      const r = await generalDocsAdminApi.getDownloadUrl(id, true);
      window.open(r.data.downloadUrl, "_blank", "noopener,noreferrer");
    } catch { toast.error("Could not download file"); }
  };
  const downloadAll = async () => {
    setZipBusy(true);
    try { await generalDocsAdminApi.downloadArchive(clientId, "general_documents.zip"); }
    catch (err) { toast.error(err instanceof Error ? err.message : "Could not build the archive"); }
    finally { setZipBusy(false); }
  };

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between mb-3">
        <h4 className="font-semibold">Uploaded Documents</h4>
        {uploads.length > 0 && (
          <Button size="sm" variant="outline" disabled={zipBusy} onClick={downloadAll}>
            {zipBusy ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Download className="w-3.5 h-3.5 mr-1" />}
            Download all (ZIP)
          </Button>
        )}
      </div>
      {isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
        : isError ? <p className="text-sm text-destructive">Could not load the documents.</p>
        : uploads.length === 0 ? <p className="text-sm text-muted-foreground">The client has not uploaded any documents yet.</p>
        : (
          <ul className="divide-y divide-border text-sm">
            {uploads.map((u) => (
              <li key={u.id} className="flex items-center gap-3 py-2">
                <span className="w-[240px] shrink-0 text-muted-foreground">{nameOf.get(u.fieldKey) ?? u.fieldKey}</span>
                <span className="flex-1 min-w-0 truncate">{u.originalFilename || u.fileName}</span>
                <span className="text-xs text-muted-foreground whitespace-nowrap">{fmtDate(u.uploadedAt)}</span>
                <button className="text-xs text-primary hover:underline" onClick={() => download(u.id)}>Download</button>
              </li>
            ))}
          </ul>
        )}
    </Card>
  );
}
