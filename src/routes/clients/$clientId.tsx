import { createFileRoute, Link, Outlet, useNavigate, useParams, useRouterState } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/app/AppShell";
import { clientsApi, clientTakeOnAdminApi } from "@/lib/api";
import { ClientAvatar } from "@/components/app/ClientAvatar";
import { Pencil, Loader2, Trash2 } from "lucide-react";
import { fmtDate } from "@/components/app/utils";
import { toast } from "sonner";
import { useState } from "react";
import { CopyableField } from "@/components/ui/copyable-field";

export const Route = createFileRoute("/clients/$clientId")({ component: ClientLayout });

const tabs: [string, string][] = [
  ["home", "Home"], ["client-take-on", "Client Take-On"], ["onboarding", "On-Boarding"], ["general-docs", "General Docs"], ["tasks", "Tasks"],
  ["communication", "Communication"], ["notes", "Notes"], ["files", "Files"],
  ["time-entries", "Time Entries"],
  ["profiles", "Profiles"],
];

// Service-driven tabs: shown only when that service is switched on in the
// Client Take-On "Services" section. Insert after Client Take-On, so the
// detail tab sits next to the sheet that enables it.
const SERVICE_TABS: { answerKey: string; slug: string; label: string }[] = [
  { answerKey: "bookkeeping", slug: "bookkeeping", label: "Bookkeeping" },
  { answerKey: "hst", slug: "hst", label: "HST" },
];

function ClientLayout() {
  const { clientId } = useParams({ from: "/clients/$clientId" });
  const path = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const { data: res, isLoading, isError } = useQuery({
    queryKey: ["client", clientId],
    queryFn: () => clientsApi.get(clientId),
  });

  const emailsMutation = useMutation({
    mutationFn: (blocked: boolean) => clientsApi.setEmailsBlocked(clientId, blocked),
    onSuccess: (_r, blocked) => {
      toast.success(blocked ? "Emails to this client are now off" : "Emails to this client are now on");
      qc.invalidateQueries({ queryKey: ["client", clientId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // Same query key the Client Take-On tab uses, so toggling Bookkeeping to Yes
  // there invalidates this and the tab appears without a page reload.
  const { data: takeOn } = useQuery({
    queryKey: ["client-take-on", clientId],
    queryFn: () => clientTakeOnAdminApi.get(clientId),
  });
  const answers = (takeOn?.data?.submission?.answers ?? {}) as Record<string, unknown>;
  const activeServiceTabs: [string, string][] = SERVICE_TABS
    .filter((st) => answers[st.answerKey] === "Yes")
    .map((st) => [st.slug, st.label]);
  const visibleTabs: [string, string][] = [...tabs.slice(0, 2), ...activeServiceTabs, ...tabs.slice(2)];

  const deleteMutation = useMutation({
    mutationFn: () => clientsApi.delete(clientId),
    onSuccess: () => {
      toast.success("Client deleted");
      qc.invalidateQueries({ queryKey: ["clients"] });
      navigate({ to: "/clients" });
    },
    onError: () => toast.error("Failed to delete client"),
  });

  if (isLoading) return (
    <AppShell>
      <div className="flex items-center gap-2 py-20 justify-center text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading client…
      </div>
    </AppShell>
  );

  if (isError || !res?.data) return (
    <AppShell>
      <div className="py-10 text-center text-muted-foreground">
        Client not found. <Link to="/clients" className="text-primary">Back</Link>
      </div>
    </AppShell>
  );

  const client = res.data;

  return (
    <AppShell>
      <div className="flex items-center gap-3 mb-4">
        <ClientAvatar name={client.name} size={40} />
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold">{client.name}</h1>
          </div>
        </div>
      </div>
      <div className="flex gap-5 border-b border-border mb-6 text-sm overflow-x-auto">
        {visibleTabs.map(([slug, label]) => {
          const active = path.endsWith(`/${slug}`);
          return (
            <Link key={slug} from="/clients/$clientId" to="/clients/$clientId/$tab" params={{ clientId, tab: slug }} className={`pb-3 border-b-2 whitespace-nowrap ${active ? "border-primary text-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
              {label}
            </Link>
          );
        })}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6">
        <aside className="space-y-4">
          <div className="bg-card rounded-lg border border-border p-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-semibold text-sm">Client Portal</h3>
            </div>
            {client.portalStatus !== "none" ? (
              <div className="text-xs space-y-1.5">
                <div className="text-foreground font-medium">{client.name}</div>
                <div className="text-muted-foreground truncate">{client.email}</div>
                <div className="flex items-center justify-between pt-2">
                  <button onClick={() => toast.success("Invite resent")} className="text-xs text-primary border border-border rounded px-2 py-1">Resend invite</button>
                </div>
              </div>
            ) : <div className="text-xs text-muted-foreground">No portal access</div>}
          </div>
          <div className="bg-card rounded-lg border border-border p-4">
            <div className="flex items-center justify-between mb-2"><h3 className="font-semibold text-sm">Client Info</h3><Pencil className="w-3.5 h-3.5 text-muted-foreground" /></div>
            <div className="space-y-2.5 text-xs">
              <CopyableField label="Full name" value={client.name} inline />
              <CopyableField label="Email" value={client.email} inline />
              <CopyableField label="Mobile" value={client.phone} inline />
              <div className="flex items-center justify-between pt-1">
                <span className="text-muted-foreground uppercase tracking-wide text-[10px] font-semibold">Emails</span>
                <button
                  disabled={emailsMutation.isPending}
                  onClick={() => {
                    const turnOff = !client.emailsBlocked;
                    if (confirm(turnOff
                      ? "Turn off all emails to this client? No invite, request or reminder will be sent until you turn them back on."
                      : "Turn emails back on? Reminders and requests may start going to this client.")) emailsMutation.mutate(turnOff);
                  }}
                  className={`text-xs px-2 py-0.5 rounded-full font-medium disabled:opacity-50 ${client.emailsBlocked ? "bg-destructive/10 text-destructive" : "bg-emerald-50 text-emerald-700"}`}
                >
                  {client.emailsBlocked ? "Off — turn on" : "On — turn off"}
                </button>
              </div>
            </div>
          </div>
          <div className="bg-card rounded-lg border border-border p-4">
            <div className="flex items-center justify-between mb-2"><h3 className="font-semibold text-sm">About</h3><Pencil className="w-3.5 h-3.5 text-muted-foreground" /></div>
            <div className="space-y-2.5 text-xs">
              <CopyableField label="Occupation" value={client.occupation ?? ""} inline />
              <CopyableField label="Client since" value={fmtDate(client.clientSince ?? "")} inline />
              <CopyableField label="Created on" value={fmtDate(client.createdAt)} inline />
            </div>
          </div>
          <button
            onClick={() => setConfirmOpen(true)}
            className="w-full flex items-center justify-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs font-medium text-destructive hover:bg-destructive/10 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete Client
          </button>
        </aside>

        {confirmOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
            <div className="bg-card rounded-xl border border-border shadow-xl w-full max-w-sm mx-4 p-6">
              <h2 className="text-base font-semibold mb-1">Delete client?</h2>
              <p className="text-sm text-muted-foreground mb-5">
                This will permanently delete <span className="font-medium text-foreground">{client.name}</span> and all their data from the database. This cannot be undone.
              </p>
              <div className="flex gap-3 justify-end">
                <button
                  onClick={() => setConfirmOpen(false)}
                  className="px-4 py-2 text-sm rounded-lg border border-border hover:bg-muted transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={() => { setConfirmOpen(false); deleteMutation.mutate(); }}
                  disabled={deleteMutation.isPending}
                  className="px-4 py-2 text-sm rounded-lg bg-destructive text-destructive-foreground hover:bg-destructive/90 transition-colors disabled:opacity-60 flex items-center gap-2"
                >
                  {deleteMutation.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Yes, delete permanently
                </button>
              </div>
            </div>
          </div>
        )}
        <div className="min-w-0"><Outlet /></div>
      </div>
    </AppShell>
  );
}
