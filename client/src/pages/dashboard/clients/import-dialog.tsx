import { useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { UploadCloud, FileSpreadsheet, Download, CheckCircle2, AlertTriangle, ArrowLeft } from "lucide-react";
import { api, type ImportResult } from "./api";
import {
  FIELDS, applyMapping, autoMap, downloadText, normPhone, readFile, rowProblem, TEMPLATE_CSV,
  type Mapping, type ParsedFile,
} from "./parse";

const CONSENT =
  "These are my existing clients and I have their consent to share their name and contact " +
  "details with AlphaMarket so they can be invited, in line with the DPDP Act, 2023.";
const CHUNK = 250;
const NONE = "__none__";

type Step = "pick" | "map" | "upload" | "done";

export function ImportDialog({ open, onOpenChange, onDone }: {
  open: boolean; onOpenChange: (v: boolean) => void; onDone: () => void;
}) {
  const [step, setStep] = useState<Step>("pick");
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedFile | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<ImportResult | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const drafts = useMemo(() => (parsed && mapping ? applyMapping(parsed.rows, mapping) : []), [parsed, mapping]);
  // checks every row, and repeats across the whole file (uploads go in batches, so the server can't see these)
  const problems = useMemo(() => {
    const seen = new Set<string>();
    return drafts.map((d) => {
      const p = rowProblem(d);
      if (p) return p;
      const keys = [normPhone(d.phone) && `p:${normPhone(d.phone)}`, d.email.trim() && `e:${d.email.trim().toLowerCase()}`].filter(Boolean) as string[];
      if (keys.some((k) => seen.has(k))) return "Repeated in this file";
      keys.forEach((k) => seen.add(k));
      return null;
    });
  }, [drafts]);
  const goodCount = problems.filter((p) => !p).length;
  const nameMapped = !!mapping && (!!mapping.name || !!mapping.firstName);
  const contactMapped = !!mapping && (!!mapping.phone || !!mapping.email);

  function reset() {
    setStep("pick"); setFile(null); setParsed(null); setMapping(null); setConsent(false);
    setError(""); setBusy(false); setProgress(0); setResult(null);
  }

  function close(v: boolean) {
    if (busy) return;
    if (!v) { if (result && (result.inserted || result.updated)) onDone(); reset(); }
    onOpenChange(v);
  }

  async function pick(f: File | undefined) {
    if (!f) return;
    setError(""); setBusy(true);
    try {
      const p = await readFile(f);
      setFile(f); setParsed(p); setMapping(autoMap(p.columns)); setStep("map");
    } catch (e: any) {
      setError(e?.message || "Could not read this file");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function upload() {
    const rows = drafts.filter((_, i) => !problems[i]);
    const localErrors = drafts.flatMap((d, i) => (problems[i] ? [{ row: d.rowNo, reason: problems[i]! }] : []));
    setBusy(true); setError(""); setStep("upload"); setProgress(0);
    const total: ImportResult = { inserted: 0, updated: 0, skipped: localErrors.length, errors: localErrors };
    try {
      const { importId } = await api<{ importId: string }>("POST", "/api/advisor/clients/import/start", {
        fileName: file?.name ?? "", totalRows: drafts.length, consent: true,
      });
      for (let i = 0; i < rows.length; i += CHUNK) {
        const r = await api<ImportResult>("POST", `/api/advisor/clients/import/${importId}/rows`, {
          rows: rows.slice(i, i + CHUNK),
        });
        total.inserted += r.inserted; total.updated += r.updated; total.skipped += r.skipped;
        total.errors.push(...r.errors);
        setProgress(Math.round(((i + CHUNK) / Math.max(rows.length, 1)) * 100));
      }
      total.errors.sort((a, b) => a.row - b.row);
      setResult(total); setStep("done");
    } catch (e: any) {
      setResult(total); setError(e?.message || "Upload stopped"); setStep("done");
    } finally {
      setBusy(false);
    }
  }

  function setField(key: keyof Mapping, col: string) {
    if (!mapping) return;
    const next = { ...mapping, [key]: col === NONE ? "" : col };
    if (key === "name" && next.name) { next.firstName = ""; next.lastName = ""; }
    setMapping(next);
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-[#1446C8]" /> Import clients
          </DialogTitle>
          <DialogDescription>CSV, Excel or JSON. Up to 5,000 clients per file.</DialogDescription>
        </DialogHeader>

        {step === "pick" && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0]); }}
              disabled={busy}
              className="w-full rounded-xl border-2 border-dashed border-[#1446C8]/30 bg-[#1446C8]/[0.03] hover:bg-[#1446C8]/[0.06] py-10 flex flex-col items-center gap-2 transition"
              data-testid="import-dropzone"
            >
              <UploadCloud className="w-10 h-10 text-[#1446C8]" />
              <span className="font-medium">{busy ? "Reading file..." : "Drop your file here or click to choose"}</span>
              <span className="text-xs text-muted-foreground">.csv .xlsx .xls .json</span>
            </button>
            <input
              ref={inputRef} type="file" className="hidden" data-testid="import-file"
              accept=".csv,.txt,.xlsx,.xls,.ods,.json"
              onChange={(e) => pick(e.target.files?.[0])}
            />
            <Button variant="ghost" size="sm" onClick={() => downloadText("alphamarket-clients-template.csv", TEMPLATE_CSV)}>
              <Download className="w-4 h-4 mr-1" /> Download template
            </Button>
          </div>
        )}

        {step === "map" && parsed && mapping && (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{file?.name}</span> has {drafts.length.toLocaleString("en-IN")} rows.
              Check the columns below.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
              {FIELDS.filter((f) => !(mapping.name && (f.key === "firstName" || f.key === "lastName"))).map((f) => (
                <div key={f.key} className="flex items-center gap-2">
                  <span className="w-28 text-sm shrink-0">{f.label}</span>
                  <Select value={mapping[f.key] || NONE} onValueChange={(v) => setField(f.key, v)}>
                    <SelectTrigger className="h-8" data-testid={`map-${f.key}`}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Not in file</SelectItem>
                      {parsed.columns.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>

            <div className="rounded-lg border overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/50">
                  <tr>{["Row", "Name", "Mobile", "Email", "City", ""].map((h) => <th key={h} className="text-left px-2 py-1.5 font-medium">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {drafts.slice(0, 5).map((d, i) => (
                    <tr key={d.rowNo} className="border-t">
                      <td className="px-2 py-1.5 text-muted-foreground">{d.rowNo}</td>
                      <td className="px-2 py-1.5">{d.name}</td>
                      <td className="px-2 py-1.5">{d.phone}</td>
                      <td className="px-2 py-1.5">{d.email}</td>
                      <td className="px-2 py-1.5">{d.city}</td>
                      <td className="px-2 py-1.5">
                        {problems[i] ? <span className="text-[#E1231B]">{problems[i]}</span> : <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap gap-3 text-sm">
              <span className="flex items-center gap-1 text-green-700"><CheckCircle2 className="w-4 h-4" /> {goodCount.toLocaleString("en-IN")} ready</span>
              {drafts.length - goodCount > 0 && (
                <span className="flex items-center gap-1 text-[#E1231B]"><AlertTriangle className="w-4 h-4" /> {(drafts.length - goodCount).toLocaleString("en-IN")} will be skipped</span>
              )}
            </div>
            {!nameMapped && <p className="text-sm text-[#E1231B]">Choose the column that has the client name.</p>}
            {nameMapped && !contactMapped && <p className="text-sm text-[#E1231B]">Choose the mobile or email column.</p>}

            <label className="flex items-start gap-2 rounded-lg bg-[#E1231B]/[0.04] border border-[#E1231B]/15 p-3 text-sm cursor-pointer">
              <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} className="mt-0.5" data-testid="import-consent" />
              <span>{CONSENT}</span>
            </label>

            <div className="flex justify-between">
              <Button variant="ghost" onClick={reset}><ArrowLeft className="w-4 h-4 mr-1" /> Another file</Button>
              <Button
                onClick={upload} disabled={!consent || !nameMapped || !contactMapped || goodCount === 0}
                className="bg-[#1446C8] hover:bg-[#1446C8]/90" data-testid="import-submit"
              >
                Import {goodCount.toLocaleString("en-IN")} clients
              </Button>
            </div>
          </div>
        )}

        {step === "upload" && (
          <div className="py-8 space-y-3 text-center">
            <p className="text-sm">Adding your clients...</p>
            <Progress value={Math.min(progress, 100)} />
          </div>
        )}

        {step === "done" && result && (
          <div className="space-y-4">
            {error && <p className="text-sm text-[#E1231B]">{error}. Rows saved so far are kept.</p>}
            <div className="grid grid-cols-3 gap-3 text-center">
              {[["Added", result.inserted, "text-green-700"], ["Updated", result.updated, "text-[#1446C8]"], ["Skipped", result.skipped, "text-[#E1231B]"]].map(([l, n, c]) => (
                <div key={l as string} className="rounded-lg border p-3">
                  <div className={`text-2xl font-semibold ${c}`} data-testid={`import-${(l as string).toLowerCase()}`}>{(n as number).toLocaleString("en-IN")}</div>
                  <div className="text-xs text-muted-foreground">{l}</div>
                </div>
              ))}
            </div>
            {result.errors.length > 0 && (
              <div className="space-y-2">
                <div className="max-h-40 overflow-y-auto rounded-lg border text-xs">
                  {result.errors.slice(0, 50).map((e, i) => (
                    <div key={i} className="flex gap-3 px-2 py-1 border-b last:border-0">
                      <span className="text-muted-foreground w-14 shrink-0">Row {e.row}</span><span>{e.reason}</span>
                    </div>
                  ))}
                </div>
                <Button variant="ghost" size="sm" onClick={() => downloadText("skipped-rows.csv",
                  "Row,Reason\r\n" + result.errors.map((e) => `${e.row},"${e.reason.replace(/"/g, '""')}"`).join("\r\n"))}>
                  <Download className="w-4 h-4 mr-1" /> Skipped rows
                </Button>
              </div>
            )}
            <div className="flex justify-end">
              <Button onClick={() => close(false)} className="bg-[#1446C8] hover:bg-[#1446C8]/90">Done</Button>
            </div>
          </div>
        )}

        {error && step !== "done" && <p className="text-sm text-[#E1231B]">{error}</p>}
      </DialogContent>
    </Dialog>
  );
}
