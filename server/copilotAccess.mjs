import { userHasProAccess, userHasStarterAccess } from './billing.mjs';

// Match billing's established owner/override policy; never trust a client tier flag.
export async function userHasBasicCopilotAccess(pool, user) {
  return userHasStarterAccess(pool, user);
}
export { userHasProAccess as userHasFullCopilotAccess };
export function basicCopilotGate(pool) {
  return async (req, res, next) => {
    if (await userHasBasicCopilotAccess(pool, req.user)) return next();
    return res.status(403).json({ code: 'copilot_upgrade_required', requiredPlan: 'starter', error: 'Basic Copilot chat, reads and insights require Starter ($49.99/month) or higher. Growth ($99/month) unlocks confirmed actions and full Copilot assistance.' });
  };
}
