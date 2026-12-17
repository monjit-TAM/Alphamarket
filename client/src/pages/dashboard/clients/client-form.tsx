import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { UserPlus, Pencil } from "lucide-react";
import { api, type ClientRow } from "./api";
import { normPhone } from "./parse";

const EMPTY = { name: "", phone: "", email: "", city: "", tags: "", notes: "", clientRef: "" };

export function ClientForm({ open, onOpenChange, client, onSaved }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  client: ClientRow | null; // null = add new
  onSaved: () => void;
}) {
  const [f, setF] = useState(EMPTY);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setF(client ? {
      name: client.name, phone: client.phone ?? "", email: client.email ?? "", city: client.city ?? "",
      tags: (client.tags ?? []).join(", "), notes: client.notes ?? "", clientRef: client.clientRef ?? "",
    } : EMPTY);
  }, [open, client]);

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setF((p) => ({ ...p, [k]: e.target.value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (f.name.trim().length < 2) return setError("Enter the client's name");
    if (normPhone(f.phone) === false) return setError("Mobile should be a 10-digit Indian number");
    if (!f.phone.trim() && !f.email.trim()) return setError("Add a mobile number or an email");
    setBusy(true);
    try {
      if (client) await api("PATCH", `/api/advisor/clients/${client.id}`, f);
      else await api("POST", "/api/advisor/clients", f);
      onSaved();
      onOpenChange(false);
    } catch (err: any) {
      setError(err?.message || "Could not save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {client ? <Pencil className="w-5 h-5 text-[#1446C8]" /> : <UserPlus className="w-5 h-5 text-[#1446C8]" />}
            {client ? "Edit client" : "Add client"}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="c-name">Name</Label>
            <Input id="c-name" value={f.name} onChange={set("name")} maxLength={100} autoFocus data-testid="client-name" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="c-phone">Mobile</Label>
              <Input id="c-phone" value={f.phone} onChange={set("phone")} inputMode="tel" placeholder="98xxxxxxxx" data-testid="client-phone" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="c-email">Email</Label>
              <Input id="c-email" type="email" value={f.email} onChange={set("email")} data-testid="client-email" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="c-city">City</Label>
              <Input id="c-city" value={f.city} onChange={set("city")} maxLength={60} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="c-ref">Client ID</Label>
              <Input id="c-ref" value={f.clientRef} onChange={set("clientRef")} maxLength={50} />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="c-tags">Tags</Label>
            <Input id="c-tags" value={f.tags} onChange={set("tags")} placeholder="HNI, F&O" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="c-notes">Notes</Label>
            <Textarea id="c-notes" value={f.notes} onChange={set("notes")} maxLength={500} rows={2} />
          </div>
          {error && <p className="text-sm text-[#E1231B]" data-testid="client-error">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy} className="bg-[#1446C8] hover:bg-[#1446C8]/90" data-testid="client-save">
              {busy ? "Saving..." : "Save"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
