import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import {
  Users, UserPlus, Upload, Download, Search, MoreHorizontal, Pencil, Trash2, MessageCircle,
  UserX, UserCheck, BadgeCheck, LineChart, ChevronLeft, ChevronRight, KeyRound, X,
} from "lucide-react";
import { api, inviteText, whatsappUrl, STATUS_LABEL, type ClientListResponse, type ClientRow, type ClientStatus, type ReferralCode } from "./api";
import { ReferralCard } from "./referral-card";
import { ImportDialog } from "./import-dialog";
import { ClientForm } from "./client-form";
import { GrantDialog } from "./grant-dialog";
import { GrantsList } from "./grants-list";

const TILES: { key: "" | ClientStatus; label: string; stat: keyof ClientListResponse["stats"]; icon: any; tint: string }[] = [
  { key: "", label: "All clients", stat: "total", icon: Users, tint: "text-[#0F1A2E] bg-slate-100" },
  { key: "not_registered", label: "Not joined", stat: "notRegistered", icon: UserX, tint: "text-[#E1231B] bg-[#E1231B]/10" },
  { key: "registered", label: "Joined", stat: "registered", icon: UserCheck, tint: "text-[#1446C8] bg-[#1446C8]/10" },
  { key: "subscribed", label: "Subscribed", stat: "subscribed", icon: BadgeCheck, tint: "text-green-700 bg-green-100" },
];

const BADGE: Record<ClientStatus, string> = {
  not_registered: "bg-[#E1231B]/10 text-[#E1231B] border-transparent",
  registered: "bg-[#1446C8]/10 text-[#1446C8] border-transparent",
  subscribed: "bg-green-100 text-green-700 border-transparent",
};

export default function ClientsPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"" | ClientStatus>("");
  const [page, setPage] = useState(1);
  const [importOpen, setImportOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ClientRow | null>(null);
  const [removing, setRemoving] = useState<ClientRow | null>(null);
  const [view, setView] = useState<"clients" | "access">("clients");
  const [selected, setSelected] = useState<Map<string, ClientRow>>(new Map());
  const [grantOpen, setGrantOpen] = useState(false);
  const toggle = (c: ClientRow) => setSelected((m) => { const n = new Map(m); n.has(c.id) ? n.delete(c.id) : n.set(c.id, c); return n; });

  useEffect(() => {
    const t = setTimeout(() => { setSearch(q.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const params = new URLSearchParams({ q: search, status, page: String(page) }).toString();
  const { data: fresh, isFetching } = useQuery<ClientListResponse>({
    queryKey: ["/api/advisor/clients", params],
    queryFn: () => api<ClientListResponse>("GET", `/api/advisor/clients?${params}`),
  });
  const last = useRef<ClientListResponse | undefined>(undefined);
  if (fresh) last.current = fresh;
  const data = fresh ?? last.current; // keep old rows on screen while the next page loads
  const isLoading = !data;
  const { data: codes } = useQuery<ReferralCode[]>({
    queryKey: ["/api/advisor/referral-codes"],
    queryFn: () => api<ReferralCode[]>("GET", "/api/advisor/referral-codes"),
  });
  const mainCode = codes?.find((c) => c.active)?.code;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["/api/advisor/clients"] });
    qc.invalidateQueries({ queryKey: ["/api/advisor/referral-codes"] });
  };

  async function remove() {
    if (!removing) return;
    try {
      await api("DELETE", `/api/advisor/clients/${removing.id}`);
      toast({ title: `${removing.name} removed` });
      refresh();
    } catch (e: any) {
      toast({ title: e?.message || "Could not remove", variant: "destructive" });
    } finally {
      setRemoving(null);
    }
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <Users className="w-6 h-6 text-[#1446C8]" /> My Clients
          </h1>
          <p className="text-sm text-muted-foreground">Bring your clients in, invite them, track who joined.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => { window.location.href = "/api/advisor/clients/export.csv"; }} data-testid="clients-export">
            <Download className="w-4 h-4 mr-1" /> Export
          </Button>
          <Button variant="outline" size="sm" onClick={() => { setEditing(null); setFormOpen(true); }} data-testid="clients-add">
            <UserPlus className="w-4 h-4 mr-1" /> Add
          </Button>
          <Button size="sm" className="bg-[#E1231B] hover:bg-[#E1231B]/90" onClick={() => setImportOpen(true)} data-testid="clients-import">
            <Upload className="w-4 h-4 mr-1" /> Import
          </Button>
        </div>
      </div>

      <ReferralCard />

      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
        {([["clients", "Clients", Users], ["access", "Access requests", KeyRound]] as const).map(([key, label, Icon]) => (
          <button key={key} type="button" onClick={() => setView(key)} data-testid={`view-${key}`}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition ${view === key ? "bg-white shadow-sm text-[#0F1A2E] font-medium" : "text-muted-foreground"}`}>
            <Icon className="w-4 h-4" /> {label}
          </button>
        ))}
      </div>

      {view === "access" ? <GrantsList /> : <>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {TILES.map((t) => (
          <button
            key={t.label} type="button"
            onClick={() => { setStatus(t.key); setPage(1); }}
            className={`rounded-xl border bg-white p-4 text-left flex items-center gap-3 transition hover:shadow-sm ${status === t.key ? "ring-2 ring-[#1446C8]/40" : ""}`}
            data-testid={`tile-${t.stat}`}
          >
            <span className={`rounded-lg p-2 ${t.tint}`}><t.icon className="w-5 h-5" /></span>
            <span>
              <span className="block text-2xl font-semibold leading-none">{data ? data.stats[t.stat].toLocaleString("en-IN") : "-"}</span>
              <span className="text-xs text-muted-foreground">{t.label}</span>
            </span>
          </button>
        ))}
      </div>

      {selected.size > 0 && (
        <div className="flex items-center gap-3 rounded-xl border border-[#1446C8]/20 bg-[#1446C8]/[0.04] px-4 py-2.5" data-testid="selection-bar">
          <span className="text-sm font-medium">{selected.size} selected</span>
          <Button size="sm" className="bg-[#1446C8] hover:bg-[#1446C8]/90" onClick={() => setGrantOpen(true)} data-testid="give-access">
            <KeyRound className="w-4 h-4 mr-1" /> Give access
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Map())}><X className="w-4 h-4 mr-1" /> Clear</Button>
        </div>
      )}

      <div className="relative max-w-sm">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, mobile, email, client ID or tag" className="pl-9" data-testid="clients-search" />
      </div>

      <div className="rounded-xl border bg-white overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-muted-foreground">
            <tr>
              <th className="pl-3 py-2.5 w-8">
                <Checkbox
                  checked={!!data?.rows.length && data.rows.every((c) => selected.has(c.id))}
                  onCheckedChange={(v) => setSelected((m) => { const n = new Map(m); data?.rows.forEach((c) => (v ? n.set(c.id, c) : n.delete(c.id))); return n; })}
                  data-testid="select-page"
                />
              </th>
              {["Client", "Mobile", "Email", "City", "Tags", "Status", ""].map((h) => (
                <th key={h} className="text-left font-medium px-3 py-2.5 whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className={isFetching && !fresh ? "opacity-60" : ""}>
            {isLoading && [0, 1, 2].map((i) => (
              <tr key={i} className="border-t"><td colSpan={8} className="px-3 py-3"><Skeleton className="h-5 w-full" /></td></tr>
            ))}
            {!isLoading && data?.rows.length === 0 && (
              <tr><td colSpan={8} className="px-3 py-12 text-center">
                <Users className="w-10 h-10 mx-auto text-[#1446C8]/30 mb-2" />
                <p className="text-muted-foreground text-sm">
                  {search || status ? "No clients match this filter." : "No clients yet. Import your list or share your invite link."}
                </p>
              </td></tr>
            )}
            {data?.rows.map((c) => (
              <tr key={c.id} className="border-t hover:bg-slate-50/60" data-testid="client-row">
                <td className="pl-3 py-2.5"><Checkbox checked={selected.has(c.id)} onCheckedChange={() => toggle(c)} data-testid="select-row" /></td>
                <td className="px-3 py-2.5">
                  <div className="font-medium">{c.name}</div>
                  {c.clientRef && <div className="text-xs text-muted-foreground">{c.clientRef}</div>}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">{c.phone ?? "-"}</td>
                <td className="px-3 py-2.5 max-w-[200px] truncate">{c.email ?? "-"}</td>
                <td className="px-3 py-2.5">{c.city ?? "-"}</td>
                <td className="px-3 py-2.5">
                  <div className="flex flex-wrap gap-1">
                    {(c.tags ?? []).slice(0, 3).map((t) => <Badge key={t} variant="outline" className="text-[10px] font-normal">{t}</Badge>)}
                  </div>
                </td>
                <td className="px-3 py-2.5"><Badge className={`${BADGE[c.status]} font-medium`}>{STATUS_LABEL[c.status]}</Badge></td>
                <td className="px-2 py-2.5 text-right whitespace-nowrap">
                  {c.status === "not_registered" && mainCode && (
                    <Button size="icon" variant="ghost" className="h-8 w-8 text-green-700" asChild title="Invite on WhatsApp">
                      <a href={whatsappUrl(inviteText(mainCode, c.name), c.phone)} target="_blank" rel="noreferrer"><MessageCircle className="w-4 h-4" /></a>
                    </Button>
                  )}
                  {c.status === "subscribed" && c.userId && (
                    <Button size="icon" variant="ghost" className="h-8 w-8 text-[#1446C8]" title="Portfolio"
                      onClick={() => setLocation(`/dashboard/subscriber/${c.userId}/portfolio`)}>
                      <LineChart className="w-4 h-4" />
                    </Button>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" variant="ghost" className="h-8 w-8"><MoreHorizontal className="w-4 h-4" /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => { setEditing(c); setFormOpen(true); }}><Pencil className="w-4 h-4 mr-2" /> Edit</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setRemoving(c)} className="text-[#E1231B]"><Trash2 className="w-4 h-4 mr-2" /> Remove</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data && data.total > data.pageSize && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <span className="text-muted-foreground">Page {page} of {pages}</span>
          <Button size="icon" variant="outline" className="h-8 w-8" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="w-4 h-4" /></Button>
          <Button size="icon" variant="outline" className="h-8 w-8" disabled={page >= pages} onClick={() => setPage(page + 1)}><ChevronRight className="w-4 h-4" /></Button>
        </div>
      )}

      </>}

      <GrantDialog open={grantOpen} onOpenChange={setGrantOpen} clients={Array.from(selected.values())}
        onDone={() => { setSelected(new Map()); qc.invalidateQueries({ queryKey: ["/api/advisor/grants"] }); }} />
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} onDone={refresh} />
      <ClientForm open={formOpen} onOpenChange={setFormOpen} client={editing} onSaved={refresh} />
      <AlertDialog open={!!removing} onOpenChange={(v) => !v && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {removing?.userId
                ? "They stay on AlphaMarket and keep any subscription. They are only hidden from this list."
                : "They will be deleted from your list."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={remove} className="bg-[#E1231B] hover:bg-[#E1231B]/90">Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
