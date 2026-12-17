// ============================================================================
// Bulk import of an advisor's existing clients
//   POST /api/advisor/clients/import/start           { fileName, totalRows, consent }
//   POST /api/advisor/clients/import/:importId/rows  { rows: [...] }   (up to 500 a call)
// The browser reads the file and sends rows in chunks, so request bodies stay
// small. Each row is matched on mobile, then email: a match is updated, the
// rest are inserted.
// ============================================================================

import type { Express, Request, Response } from "express";
import { db } from "../db";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { advisorClientImports, advisorClients } from "../../shared/schema";
import {
  CONSENT_TEXT, MAX_ROWS_PER_CHUNK, MAX_ROWS_PER_IMPORT, ClientInput,
  pgCode, sessionUserId, validateClient,
} from "./util";

type Guard = (req: any, res: any, next: any) => any;
type RowError = { row: number; reason: string };

export function registerClientImportRoutes(app: Express, requireAdvisor: Guard): void {

  app.post("/api/advisor/clients/import/start", requireAdvisor, async (req: Request, res: Response) => {
    try {
      const advisorId = sessionUserId(req);
      if (!advisorId) return res.status(401).send("Not signed in");
      if (req.body?.consent !== true) return res.status(400).send("Please confirm the declaration first");
      const totalRows = Math.max(0, parseInt(String(req.body?.totalRows ?? 0), 10) || 0);
      if (totalRows > MAX_ROWS_PER_IMPORT) {
        return res.status(400).send(`Up to ${MAX_ROWS_PER_IMPORT} clients per file`);
      }
      const [imp] = await db.insert(advisorClientImports).values({
        advisorId,
        fileName: String(req.body?.fileName ?? "").slice(0, 200) || null,
        totalRows,
        consentText: CONSENT_TEXT,
        consentIp: String(req.headers["x-forwarded-for"] ?? req.ip ?? "").split(",")[0].trim().slice(0, 60) || null,
      }).returning({ id: advisorClientImports.id });
      res.json({ importId: imp.id, consentText: CONSENT_TEXT });
    } catch (err: any) {
      console.error("[AdvisorClients] import start error:", err);
      res.status(500).send("Could not start the import");
    }
  });

  app.post("/api/advisor/clients/import/:importId/rows", requireAdvisor, async (req: Request, res: Response) => {
    try {
      const advisorId = sessionUserId(req);
      if (!advisorId) return res.status(401).send("Not signed in");
      const [imp] = await db.select({ id: advisorClientImports.id }).from(advisorClientImports)
        .where(and(eq(advisorClientImports.id, req.params.importId), eq(advisorClientImports.advisorId, advisorId)))
        .limit(1);
      if (!imp) return res.status(404).send("Import not found");

      const input = req.body?.rows;
      if (!Array.isArray(input) || input.length === 0) return res.status(400).send("No rows sent");
      if (input.length > MAX_ROWS_PER_CHUNK) return res.status(400).send(`Send up to ${MAX_ROWS_PER_CHUNK} rows at a time`);

      // 1. validate; drop repeats inside this batch
      const errors: RowError[] = [];
      const valid: Array<ClientInput & { rowNo: number }> = [];
      const seen = new Set<string>();
      input.forEach((raw: any, i: number) => {
        const rowNo = Number.isFinite(Number(raw?.rowNo)) ? Number(raw.rowNo) : i + 1;
        const v = validateClient(raw);
        if (!v.value) return void errors.push({ row: rowNo, reason: v.error || "Invalid row" });
        const keys = [v.value.phone && `p:${v.value.phone}`, v.value.email && `e:${v.value.email}`].filter(Boolean) as string[];
        if (keys.some((k) => seen.has(k))) return void errors.push({ row: rowNo, reason: "Repeated in this file" });
        keys.forEach((k) => seen.add(k));
        valid.push({ ...v.value, rowNo });
      });

      // 2. find rows already on the list, by mobile or email
      const ac = advisorClients;
      const phones = valid.map((v) => v.phone).filter(Boolean) as string[];
      const emails = valid.map((v) => v.email).filter(Boolean) as string[];
      const keyConds = [];
      if (phones.length) keyConds.push(inArray(ac.phone, phones));
      if (emails.length) keyConds.push(inArray(ac.email, emails));
      const existing = keyConds.length
        ? await db.select({ id: ac.id, phone: ac.phone, email: ac.email }).from(ac)
            .where(and(eq(ac.advisorId, advisorId), or(...keyConds)))
        : [];
      const byPhone = new Map(existing.filter((e) => e.phone).map((e) => [e.phone as string, e]));
      const byEmail = new Map(existing.filter((e) => e.email).map((e) => [e.email as string, e]));

      // 3. update matches (keep what the file leaves blank), insert the rest
      let updated = 0;
      const toInsert: Array<typeof ac.$inferInsert> = [];
      for (const v of valid) {
        const match = (v.phone && byPhone.get(v.phone)) || (v.email && byEmail.get(v.email));
        if (!match) {
          const { rowNo, ...fields } = v;
          toInsert.push({ advisorId, ...fields, source: "import", importId: imp.id });
          continue;
        }
        const keep: Partial<typeof ac.$inferInsert> = { name: v.name, archived: false, updatedAt: new Date() };
        if (v.city) keep.city = v.city;
        if (v.tags) keep.tags = v.tags;
        if (v.notes) keep.notes = v.notes;
        if (v.clientRef) keep.clientRef = v.clientRef;
        const contact: Partial<typeof ac.$inferInsert> = {};
        if (v.phone && !match.phone) contact.phone = v.phone;
        if (v.email && !match.email) contact.email = v.email;
        try {
          await db.update(ac).set({ ...keep, ...contact }).where(eq(ac.id, match.id));
        } catch (e: any) {
          if (pgCode(e) !== "23505") throw e;
          await db.update(ac).set(keep).where(eq(ac.id, match.id)); // contact clashes with another row
        }
        updated++;
      }

      let inserted = 0;
      for (let i = 0; i < toInsert.length; i += 250) {
        const done = await db.insert(ac).values(toInsert.slice(i, i + 250))
          .onConflictDoNothing().returning({ id: ac.id });
        inserted += done.length;
      }
      const clashed = toInsert.length - inserted;
      const skipped = errors.length + clashed;
      if (clashed) errors.push({ row: 0, reason: `${clashed} row(s) clashed with existing clients and were skipped` });

      await db.execute(sql`
        UPDATE advisor_client_imports
           SET inserted = inserted + ${inserted}, updated = updated + ${updated}, skipped = skipped + ${skipped}
         WHERE id = ${imp.id}`);

      res.json({ inserted, updated, skipped, errors: errors.slice(0, 200) });
    } catch (err: any) {
      console.error("[AdvisorClients] import rows error:", err);
      res.status(500).send("Could not save these rows");
    }
  });
}
