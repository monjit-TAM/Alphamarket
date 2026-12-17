import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { Copy, Link2, QrCode, MessageCircle, MousePointerClick, UserCheck, Plus, Download, ListTree } from "lucide-react";
import { api, inviteText, joinLink, whatsappUrl, type ReferralCode } from "./api";

const KEY = ["/api/advisor/referral-codes"];

async function copy(text: string, toast: ReturnType<typeof useToast>["toast"], what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast({ title: `${what} copied` });
  } catch {
    toast({ title: "Could not copy", description: text });
  }
}

export function ReferralCard() {
  const { toast } = useToast();
  const [qr, setQr] = useState<{ code: string; url: string } | null>(null);
  const [manage, setManage] = useState(false);
  const { data: codes, isLoading } = useQuery<ReferralCode[]>({
    queryKey: KEY,
    queryFn: () => api<ReferralCode[]>("GET", "/api/advisor/referral-codes"),
  });
  const main = codes?.find((c) => c.active);

  async function showQr(code: string) {
    try {
      const QR = await import("qrcode");
      const url = await QR.toDataURL(joinLink(code), { width: 480, margin: 2, color: { dark: "#0F1A2E", light: "#FFFFFF" } });
      setQr({ code, url });
    } catch {
      toast({ title: "Could not make the QR code", variant: "destructive" });
    }
  }

  if (isLoading) return <Skeleton className="h-32 w-full rounded-xl" />;
  if (!main) {
    return (
      <Card className="border-[#1446C8]/15">
        <CardContent className="p-4 flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground">All your invite links are switched off.</span>
          <Button size="sm" variant="outline" onClick={() => setManage(true)}>Manage links</Button>
          <LinksDialog open={manage} onOpenChange={setManage} codes={codes ?? []} onQr={showQr} />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-[#1446C8]/15 bg-[#1446C8]/[0.03]">
      <CardContent className="p-4 md:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center gap-4">
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Link2 className="w-4 h-4 text-[#1446C8]" /> Your invite link
            </div>
            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="text-2xl font-bold tracking-widest text-[#0F1A2E]" data-testid="ref-code">{main.code}</span>
              <span className="text-sm text-muted-foreground truncate">{joinLink(main.code).replace(/^https?:\/\//, "")}</span>
            </div>
            <div className="flex gap-4 text-xs text-muted-foreground pt-1">
              <span className="flex items-center gap-1"><MousePointerClick className="w-3.5 h-3.5" /> {main.clicks} visits</span>
              <span className="flex items-center gap-1"><UserCheck className="w-3.5 h-3.5" /> {main.signups} joined</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className="bg-[#1446C8] hover:bg-[#1446C8]/90" onClick={() => copy(joinLink(main.code), toast, "Link")} data-testid="ref-copy-link">
              <Copy className="w-4 h-4 mr-1" /> Copy link
            </Button>
            <Button size="sm" variant="outline" onClick={() => copy(main.code, toast, "Code")}>
              <Copy className="w-4 h-4 mr-1" /> Code
            </Button>
            <Button size="sm" variant="outline" asChild>
              <a href={whatsappUrl(inviteText(main.code))} target="_blank" rel="noreferrer" className="text-green-700">
                <MessageCircle className="w-4 h-4 mr-1" /> WhatsApp
              </a>
            </Button>
            <Button size="sm" variant="outline" onClick={() => showQr(main.code)} data-testid="ref-qr">
              <QrCode className="w-4 h-4 mr-1" /> QR
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setManage(true)} title="More links">
              <ListTree className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </CardContent>

      <Dialog open={!!qr} onOpenChange={(v) => !v && setQr(null)}>
        <DialogContent className="max-w-sm text-center">
          <DialogHeader><DialogTitle>Scan to join</DialogTitle></DialogHeader>
          {qr && (
            <div className="space-y-3">
              <img src={qr.url} alt={`QR code for ${qr.code}`} className="mx-auto w-64 h-64" />
              <div className="font-bold tracking-widest">{qr.code}</div>
              <Button variant="outline" size="sm" asChild>
                <a href={qr.url} download={`alphamarket-invite-${qr.code}.png`}><Download className="w-4 h-4 mr-1" /> Download</a>
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <LinksDialog open={manage} onOpenChange={setManage} codes={codes ?? []} onQr={showQr} />
    </Card>
  );
}

function LinksDialog({ open, onOpenChange, codes, onQr }: {
  open: boolean; onOpenChange: (v: boolean) => void; codes: ReferralCode[]; onQr: (code: string) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(p: Promise<ReferralCode[]>) {
    setBusy(true);
    try { qc.setQueryData(KEY, await p); } catch (e: any) {
      toast({ title: e?.message || "Could not update", variant: "destructive" });
    } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Invite links</DialogTitle>
          <DialogDescription>Make a separate link for each campaign or group to see which one works.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 max-h-72 overflow-y-auto">
          {codes.map((c) => (
            <div key={c.id} className="flex items-center gap-3 rounded-lg border px-3 py-2">
              <div className="flex-1 min-w-0">
                <div className="font-semibold tracking-wider text-sm">{c.code}</div>
                <div className="text-xs text-muted-foreground truncate">
                  {c.label || "No label"} · {c.clicks} visits · {c.signups} joined
                </div>
              </div>
              <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => onQr(c.code)} disabled={!c.active}><QrCode className="w-4 h-4" /></Button>
              <Switch checked={c.active} disabled={busy}
                onCheckedChange={(v) => run(api("PATCH", `/api/advisor/referral-codes/${c.id}`, { active: v }))} />
            </div>
          ))}
        </div>
        <form className="flex gap-2 pt-2" onSubmit={(e) => {
          e.preventDefault();
          run(api("POST", "/api/advisor/referral-codes", { label: label.trim() || null })).then(() => setLabel(""));
        }}>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label, e.g. Pune seminar" maxLength={40} />
          <Button type="submit" disabled={busy} className="bg-[#1446C8] hover:bg-[#1446C8]/90"><Plus className="w-4 h-4 mr-1" /> New link</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
