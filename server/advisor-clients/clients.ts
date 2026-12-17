// ============================================================================
// Advisor's own client list
//   GET    /api/advisor/clients              list + counts (search, status, page)
//   POST   /api/advisor/clients              add one client
//   PATCH  /api/advisor/clients/:id          edit
//   DELETE /api/advisor/clients/:id          remove (hidden if registered)
//   GET    /api/advisor/clients/export.csv   download the whole list
// ============================================================================

import type { Express, Request, Response } from "express";
import { db } from "../db";
import { and, eq, or, sql } from "drizzle-orm";
import { advisorClients } from "../../shared/schema";
import {
  STATUS_SQL, pgCode, resultRows, sessionUserId, syncAdvisorClients, validateClient,
} from "./util";

type Guard = (req: any, res: any, next: any) => any;

const PAGE_SIZE = 50;
const STATUSES = ["not_registered", "registered", "subscribed"];
const DUPLICATE = "A client with this mobile or email is already on your list";

function baseQuery(advisorId: string, q: string) {
  const like = `%${q.replace(/[%_\\]/g, "")}%`;
  return sql`
    SELECT ac.id, ac.name, ac.email, ac.phone, ac.city, ac.tags, ac.notes,
           ac.client_ref AS "clientRef", ac.source, ac.user_id AS "userId",
           ac.created_at AS "createdAt", ac.linked_at AS "linkedAt", ${STATUS_SQL} AS status
    FROM advisor_clients ac
    WHERE ac.advisor_id = ${advisorId} AND NOT ac.archived
      AND (${q} = '' OR ac.name ILIKE ${like} OR ac.email ILIKE ${like}
           OR ac.phone LIKE ${like} OR ac.client_ref ILIKE ${like} OR ${q} = ANY(ac.tags))`;
}

function csvCell(v: unknown): string {
  let s = v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
  if (/^[=+\-@]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function registerClientListRoutes(app: Express, requireAdvisor: Guard): void {

  app.get("/api/advisor/clients/export.csv", requireAdvisor, async (req: Request, res: Response) => {
    try {
      const advisorId = sessionUserId(req);
      if (!advisorId) return res.status(401).send("Not signed in");
      await syncAdvisorClients(advisorId);
      const rows = resultRows(await db.execute(sql`
        SELECT t.* FROM (${baseQuery(advisorId, "")}) t
        ORDER BY t."createdAt" DESC LIMIT 20000`));
      const head = ["Name", "Mobile", "Email", "City", "Tags", "Notes", "Client ID", "Source", "Status", "Added on"];
      const lines = rows.map((r: any) => [
        r.name, r.phone, r.email, r.city, (r.tags || []).join("; "), r.notes,
        r.clientRef, r.source, r.status, r.createdAt,
      ].map(csvCell).join(","));
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="my-clients.csv"');
      res.send("\uFEFF" + [head.join(","), ...lines].join("\r\n"));
    } catch (err: any) {
      console.error("[AdvisorClients] export error:", err);
      res.status(500).send("Could not export the list");
    }
  });

  app.get("/api/advisor/clients", requireAdvisor, async (req: Request, res: Response) => {
    try {
      const advisorId = sessionUserId(req);
      if (!advisorId) return res.status(401).send("Not signed in");
      await syncAdvisorClients(advisorId);

      const q = String(req.query.q ?? "").trim().slice(0, 80);
      const status = STATUSES.includes(String(req.query.status)) ? String(req.query.status) : "";
      const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
      const base = baseQuery(advisorId, q);

      const rows = resultRows(await db.execute(sql`
        SELECT t.* FROM (${base}) t WHERE (${status} = '' OR t.status = ${status})
        ORDER BY t."createdAt" DESC LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`));
      const [{ n }] = resultRows<{ n: number }>(await db.execute(sql`
        SELECT count(*)::int AS n FROM (${base}) t WHERE (${status} = '' OR t.status = ${status})`));
      const [stats] = resultRows(await db.execute(sql`
        SELECT count(*)::int AS total,
          count(*) FILTER (WHERE t.status = 'not_registered')::int AS "notRegistered",
          count(*) FILTER (WHERE t.status = 'registered')::int AS registered,
          count(*) FILTER (WHERE t.status = 'subscribed')::int AS subscribed
        FROM (SELECT ${STATUS_SQL} AS status FROM advisor_clients ac
              WHERE ac.advisor_id = ${advisorId} AND NOT ac.archived) t`));

      res.json({ rows, total: n, page, pageSize: PAGE_SIZE, stats });
    } catch (err: any) {
      console.error("[AdvisorClients] list error:", err);
      res.status(500).send("Could not load your clients");
    }
  });

  app.post("/api/advisor/clients", requireAdvisor, async (req: Request, res: Response) => {
    try {
      const advisorId = sessionUserId(req);
      if (!advisorId) return res.status(401).send("Not signed in");
      const v = validateClient(req.body);
      if (!v.value) return res.status(400).send(v.error);
      const ac = advisorClients;

      // a removed row with the same mobile or email comes back instead of clashing
      const keys = [];
      if (v.value.phone) keys.push(eq(ac.phone, v.value.phone));
      if (v.value.email) keys.push(eq(ac.email, v.value.email));
      const [prev] = await db.select({ id: ac.id, archived: ac.archived }).from(ac)
        .where(and(eq(ac.advisorId, advisorId), or(...keys))).limit(1);
      if (prev && !prev.archived) return res.status(409).send(DUPLICATE);
      if (prev) {
        const [row] = await db.update(ac).set({ ...v.value, archived: false, updatedAt: new Date() })
          .where(eq(ac.id, prev.id)).returning();
        return res.json(row);
      }
      const [row] = await db.insert(ac).values({ advisorId, ...v.value, source: "manual" }).returning();
      res.json(row);
    } catch (err: any) {
      if (pgCode(err) === "23505") return res.status(409).send(DUPLICATE);
      console.error("[AdvisorClients] create error:", err);
      res.status(500).send("Could not add the client");
    }
  });

  app.patch("/api/advisor/clients/:id", requireAdvisor, async (req: Request, res: Response) => {
    try {
      const advisorId = sessionUserId(req);
      if (!advisorId) return res.status(401).send("Not signed in");
      const ac = advisorClients;
      const [cur] = await db.select().from(ac)
        .where(and(eq(ac.id, req.params.id), eq(ac.advisorId, advisorId), eq(ac.archived, false))).limit(1);
      if (!cur) return res.status(404).send("Client not found");
      const b = req.body ?? {};
      const pick = (k: string, fallback: unknown) => (k in b ? b[k] : fallback);
      const v = validateClient({
        name: pick("name", cur.name), phone: pick("phone", cur.phone), email: pick("email", cur.email),
        city: pick("city", cur.city), tags: pick("tags", cur.tags), notes: pick("notes", cur.notes),
        clientRef: pick("clientRef", cur.clientRef),
      });
      if (!v.value) return res.status(400).send(v.error);
      const [row] = await db.update(ac).set({ ...v.value, updatedAt: new Date() })
        .where(eq(ac.id, cur.id)).returning();
      res.json(row);
    } catch (err: any) {
      if (pgCode(err) === "23505") return res.status(409).send(DUPLICATE);
      console.error("[AdvisorClients] update error:", err);
      res.status(500).send("Could not update the client");
    }
  });

  app.delete("/api/advisor/clients/:id", requireAdvisor, async (req: Request, res: Response) => {
    try {
      const advisorId = sessionUserId(req);
      if (!advisorId) return res.status(401).send("Not signed in");
      const ac = advisorClients;
      const [cur] = await db.select({ id: ac.id, userId: ac.userId }).from(ac)
        .where(and(eq(ac.id, req.params.id), eq(ac.advisorId, advisorId))).limit(1);
      if (!cur) return res.status(404).send("Client not found");
      // registered people are hidden, not deleted, so the link survives
      if (cur.userId) {
        await db.update(ac).set({ archived: true, updatedAt: new Date() }).where(eq(ac.id, cur.id));
      } else {
        await db.delete(ac).where(eq(ac.id, cur.id));
      }
      res.json({ ok: true });
    } catch (err: any) {
      console.error("[AdvisorClients] delete error:", err);
      res.status(500).send("Could not remove the client");
    }
  });
}
