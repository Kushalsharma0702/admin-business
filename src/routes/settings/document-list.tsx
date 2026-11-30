import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { documentListApi, type DocumentListItem } from "@/lib/api";
import { useAuthStore } from "@/store/useAuthStore";

export const Route = createFileRoute("/settings/document-list")({ component: DocumentListSettings });

function DocumentListSettings() {
  const qc = useQueryClient();
  const isSuperAdmin = useAuthStore((s) => s.user?.role === "superadmin");
  const { data, isLoading, isError } = useQuery({ queryKey: ["document-list"], queryFn: () => documentListApi.get() });
  const [items, setItems] = useState<Partial<DocumentListItem>[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (data?.data && !dirty) setItems(data.data); }, [data, dirty]);

  const change = (next: Partial<DocumentListItem>[]) => { setItems(next); setDirty(true); };
  const move = (i: number, by: -1 | 1) => {
    const next = [...items];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    change(next);
  };
  const save = async () => {
    setBusy(true);
    try {
      const res = await documentListApi.save(items);
      setItems(res.data); setDirty(false);
      qc.setQueryData(["document-list"], res);
      toast.success("Document list saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the list");
    } finally { setBusy(false); }
  };

  if (!isSuperAdmin) return <Card className="p-5 text-sm text-muted-foreground">Only a superadmin can change the document list.</Card>;

  return (
    <Card className="p-5">
      <h3 className="font-semibold">Document list</h3>
      <p className="text-xs text-muted-foreground mt-0.5 mb-4">
        The quick-add documents on the Invite Client form and each client's General Docs tab.
        Documents already saved for a client do not change.
      </p>
      {isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
        : isError ? <p className="text-sm text-destructive">Could not load the list.</p>
        : (
          <div className="space-y-2 max-w-xl">
            {items.map((item, i) => (
              <div key={i} className="flex items-center gap-1">
                <Input aria-label={`Document ${i + 1}`} value={item.name ?? ""}
                  onChange={(e) => change(items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                <Button size="icon" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="w-4 h-4" /></Button>
                <Button size="icon" variant="ghost" aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}><ArrowDown className="w-4 h-4" /></Button>
                <Button size="icon" variant="ghost" aria-label="Remove" className="text-destructive hover:text-destructive"
                  onClick={() => change(items.filter((_, j) => j !== i))}><Trash2 className="w-4 h-4" /></Button>
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={() => change([...items, { name: "" }])}><Plus className="w-4 h-4 mr-1" />Add document</Button>
            <div className="pt-3">
              <Button onClick={save} disabled={!dirty || busy}>{busy ? "Saving…" : "Save list"}</Button>
            </div>
          </div>
        )}
    </Card>
  );
}
