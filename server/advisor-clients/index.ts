// ============================================================================
// Advisor clients module: client list, bulk import, referral links
// Registered from server/routes.ts:
//     import { registerAdvisorClientRoutes } from "./advisor-clients";
//     registerAdvisorClientRoutes(app, requireAdvisor);
// ============================================================================

import type { Express } from "express";
import { registerReferralCodeRoutes } from "./codes";
import { registerClientListRoutes } from "./clients";
import { registerClientImportRoutes } from "./import";

type Guard = (req: any, res: any, next: any) => any;

export function registerAdvisorClientRoutes(app: Express, requireAdvisor: Guard): void {
  registerReferralCodeRoutes(app, requireAdvisor);
  registerClientImportRoutes(app, requireAdvisor);
  registerClientListRoutes(app, requireAdvisor);
}
