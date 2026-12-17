import type { Express } from "express";
import { registerAdvisorGrantRoutes } from "./advisor";
import { registerAdminGrantRoutes } from "./admin";
import { registerCommissionRoutes } from "./commission";
import { registerInvestorGrantRoutes } from "./investor";
import { startGrantSweeper, type Guard } from "./util";

export function registerAccessGrantRoutes(app: Express, guards: { requireAuth: Guard; requireAdvisor: Guard; requireAdmin: Guard }) {
  registerAdvisorGrantRoutes(app, guards.requireAdvisor);
  registerAdminGrantRoutes(app, guards.requireAdmin);
  registerCommissionRoutes(app, guards.requireAdmin);
  registerInvestorGrantRoutes(app, guards.requireAuth);
  if (process.env.ACCESS_GRANTS_SWEEP !== "off") startGrantSweeper();
}
