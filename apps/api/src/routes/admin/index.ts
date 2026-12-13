import type { FastifyInstance } from 'fastify';
import { staff, permsFor } from './guard.js';
import { adminDashboard } from './dashboard.js';
import { adminCrm } from './crm.js';
import { adminFinance } from './finance.js';
import { adminProviders } from './providers.js';
import { adminSafety } from './safety.js';
import { adminConfig } from './config.js';

export async function adminRoutes(app: FastifyInstance) {
  app.get('/admin/me', async (req) => {
    const u = staff(req, undefined, { allowWithout2fa: true });
    return { id: u.id, email: u.email, role: u.role, perms: permsFor(u.role), totp_enabled: u.totp_enabled, mfa_passed: u.mfa_passed };
  });
  await adminDashboard(app);
  await adminCrm(app);
  await adminFinance(app);
  await adminProviders(app);
  await adminSafety(app);
  await adminConfig(app);
}
