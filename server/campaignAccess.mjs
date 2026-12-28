import { userHasProAccess } from './billing.mjs';

export function campaignWriteGate(pool, hasAccess = userHasProAccess) {
  return async (req, res, next) => {
    try {
      if (await hasAccess(pool, req.user)) return next();
      return res.status(403).json({
        code: 'campaign_upgrade_required',
        requiredPlan: 'growth',
        error: 'Campaign builder and automations require Growth ($99/month) or above. Existing campaigns remain available to view.',
      });
    } catch (error) { next(error); }
  };
}
