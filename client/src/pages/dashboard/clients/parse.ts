// Reads CSV / Excel / JSON in the browser and maps columns to client fields.
export type Field = "name" | "firstName" | "lastName" | "phone" | "email" | "city" | "tags" | "notes" | "clientRef";
export type Mapping = Record<Field, string>; // field -> source column ("" = not used)
export type RawRow = Record<string, unknown>;

export const FIELDS: { key: Field; label: string }[] = [
  { key: "name", label: "Full name" },
  { key: "firstName", label: "First name" },
  { key: "lastName", label: "Last name" },
  { key: "phone", label: "Mobile" },
  { key: "email", label: "Email" },
  { key: "city", label: "City" },
  { key: "tags", label: "Tags / group" },
  { key: "notes", label: "Notes" },
  { key: "clientRef", label: "Client ID" },
];

const SYNONYMS: Record<Field, string[]> = {
  name: ["name", "fullname", "clientname", "customername", "investorname", "nameofclient", "holdername"],
  firstName: ["firstname", "fname", "givenname"],
  lastName: ["lastname", "lname", "surname", "familyname"],
  phone: ["mobile", "mobileno", "mobilenumber", "phone", "phoneno", "phonenumber", "contact", "contactno",
    "contactnumber", "whatsapp", "whatsappno", "whatsappnumber", "cell", "mob", "mobno"],
  email: ["email", "emailid", "emailaddress", "mail", "mailid"],
  city: ["city", "location", "town", "place"],
  tags: ["tags", "tag", "group", "segment", "category", "type", "label"],
  notes: ["notes", "note", "remarks", "remark", "comment", "comments"],
  clientRef: ["clientid", "clientcode", "ucc", "code", "customerid", "accountid", "accountno", "ref", "refno", "id"],
};

export const MAX_ROWS = 5000;
export const MAX_FILE_MB = 10;

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export function autoMap(columns: string[]): Mapping {
  const m = Object.fromEntries(FIELDS.map((f) => [f.key, ""])) as Mapping;
  const used = new Set<string>();
  for (const f of FIELDS) {
    const hit = columns.find((c) => !used.has(c) && SYNONYMS[f.key].includes(squash(c)));
    if (hit) { m[f.key] = hit; used.add(hit); }
  }
  // fuzzy second pass for name / mobile / email only
  const loose: [Field, RegExp][] = [["phone", /mobile|phone|contact|whatsapp/], ["email", /mail/], ["name", /name/]];
  for (const [f, re] of loose) {
    if (m[f]) continue;
    const hit = columns.find((c) => !used.has(c) && re.test(squash(c)) && !/first|last|sur/.test(squash(c)));
    if (hit) { m[f] = hit; used.add(hit); }
  }
  if (m.name) { m.firstName = ""; m.lastName = ""; }
  return m;
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(v);
  return String(v).trim();
}

export interface ClientDraft {
  rowNo: number;
  name: string;
  phone: string;
  email: string;
  city: string;
  tags: string;
  notes: string;
  clientRef: string;
}

export function applyMapping(rows: RawRow[], m: Mapping): ClientDraft[] {
  return rows.map((r, i) => {
    const get = (f: Field) => (m[f] ? cell(r[m[f]]) : "");
    const name = get("name") || [get("firstName"), get("lastName")].filter(Boolean).join(" ");
    return {
      rowNo: i + 2, // row 1 is the header in a sheet
      name, phone: get("phone"), email: get("email"), city: get("city"),
      tags: get("tags"), notes: get("notes"), clientRef: get("clientRef"),
    };
  });
}

// Mirrors the server rules so problems show before upload.
export function normPhone(v: string): string | null | false {
  let d = v.replace(/\D/g, "");
  if (!d) return null;
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9][0-9]{9}$/.test(d) ? d : false;
}

export function rowProblem(d: ClientDraft): string | null {
  if (d.name.trim().length < 2) return "Name is missing";
  const p = normPhone(d.phone);
  if (p === false) return "Mobile is not a valid 10-digit number";
  const e = d.email.trim().toLowerCase();
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return "Email is not valid";
  if (!p && !e) return "Needs a mobile or an email";
  return null;
}

export interface ParsedFile { columns: string[]; rows: RawRow[] }

export async function readFile(file: File): Promise<ParsedFile> {
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`File is larger than ${MAX_FILE_MB} MB`);
  const ext = file.name.toLowerCase().split(".").pop() || "";
  let rows: RawRow[];
  if (ext === "json") {
    let data: any;
    try { data = JSON.parse(await file.text()); } catch { throw new Error("This JSON file could not be read"); }
    if (!Array.isArray(data)) data = data?.clients ?? data?.customers ?? data?.data ?? data?.rows;
    if (!Array.isArray(data)) throw new Error("JSON must be a list of clients");
    rows = data.filter((r: unknown) => r && typeof r === "object" && !Array.isArray(r)) as RawRow[];
  } else if (["csv", "txt", "xlsx", "xls", "ods"].includes(ext)) {
    const XLSX = await import("xlsx");
    const wb = ext === "csv" || ext === "txt"
      ? XLSX.read(await file.text(), { type: "string", raw: true })
      : XLSX.read(await file.arrayBuffer(), { type: "array" });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    if (!sheet) throw new Error("The file has no sheet");
    rows = XLSX.utils.sheet_to_json<RawRow>(sheet, { defval: "", raw: true });
  } else {
    throw new Error("Use a CSV, Excel (.xlsx, .xls) or JSON file");
  }
  rows = rows.filter((r) => Object.values(r).some((v) => cell(v) !== ""));
  if (!rows.length) throw new Error("No clients found in this file");
  if (rows.length > MAX_ROWS) throw new Error(`Up to ${MAX_ROWS.toLocaleString("en-IN")} clients per file. Split the file and upload in parts.`);
  const columns = Array.from(new Set(rows.flatMap((r) => Object.keys(r)))).filter((c) => !c.startsWith("__EMPTY"));
  return { columns, rows };
}

export const TEMPLATE_CSV =
  "Name,Mobile,Email,City,Tags,Notes,Client ID\r\n" +
  "Ravi Sharma,9876543210,ravi@example.com,Pune,HNI,Prefers large caps,C1001\r\n" +
  "Anita Rao,9123456780,,Bengaluru,Retail; F&O,,C1002\r\n";

export function downloadText(name: string, text: string, type = "text/csv") {
  const url = URL.createObjectURL(new Blob(["\uFEFF" + text], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
