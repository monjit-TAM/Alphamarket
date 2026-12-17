import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const rupees = (n: number | string | null | undefined) =>
  `₹${Number(n ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
export const shortDate = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit" }) : "-";

export function downloadCsv(name: string, head: string[], rows: (string | number | null | undefined)[][]) {
  const esc = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const text = "\uFEFF" + [head, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// One small dialog for every "give a reason / value" prompt.
export function ReasonDialog({ ask, onClose }: {
  ask: null | { title: string; label: string; run: (value: string) => Promise<void> }; onClose: () => void;
}) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { setV(""); setErr(""); }, [ask]);
  return (
    <Dialog open={!!ask} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>{ask?.title}</DialogTitle></DialogHeader>
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          if (!v.trim()) return setErr("Required");
          setBusy(true); setErr("");
          try { await ask!.run(v.trim()); onClose(); } catch (x: any) { setErr(x?.message || "Failed"); } finally { setBusy(false); }
        }}>
          <div className="space-y-1">
            <Label htmlFor="reason-input">{ask?.label}</Label>
            <Input id="reason-input" value={v} onChange={(e) => setV(e.target.value)} autoFocus maxLength={300} data-testid="reason-input" />
          </div>
          {err && <p className="text-sm text-[#E1231B]">{err}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy} className="bg-[#1446C8] hover:bg-[#1446C8]/90" data-testid="reason-ok">{busy ? "..." : "Confirm"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
