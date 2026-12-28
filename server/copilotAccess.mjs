import { activeTierOverride, userHasProAccess } from './billing.mjs';

// Match billing's established owner/override policy; never trust a client tier flag.
export async function userHasBasicCopilotAccess(pool, user) {
  if (!user?.id) return false;
  if (user.role === 'owner' || String(user.email || '').toLowerCase() === 'julylan.johnson@gmail.com') return true;
  if (!pool) return false;
  try {
    const row = (await pool.query('SELECT * FROM user_billing WHERE user_id = $1 LIMIT 1', [user.id])).rows[0];
    if (!row) return false;
    const override = activeTierOverride(row);
    if (!['starter', 'growth', 'pro', 'agency'].includes(override || row.plan_id)) return false;
    return Boolean(override || (row.status === 'active' && (String(row.stripe_subscription_id || '').trim() || String(row.whop_membership_id || '').trim())));
  } catch { return false; }
}
export { userHasProAccess as userHasFullCopilotAccess };
export function basicCopilotGate(pool) {
  return async (req, res, next) => {
    if (await userHasBasicCopilotAccess(pool, req.user)) return next();
    return res.status(403).json({ code: 'copilot_upgrade_required', requiredPlan: 'starter', error: 'Basic Copilot chat, reads and insights require Starter ($49.99/month) or higher. Growth ($99/month) unlocks confirmed actions and full Copilot assistance.' });
  };
}
