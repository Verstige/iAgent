import { activeTierOverride } from './billing.mjs';

const COACH_TIERS = ['growth', 'pro', 'agency'];

function isOwnerUser(user) {
  return (
    user?.role === 'owner' ||
    String(user?.email || '').toLowerCase() === 'julylan.johnson@gmail.com'
  );
}

export function hasLiveCoachAccess(user, billing) {
  if (isOwnerUser(user)) return true;
  const override = activeTierOverride(billing);
  if (override && COACH_TIERS.includes(override)) return true;
  return Boolean(
    billing?.status === 'active' && COACH_TIERS.includes(billing.plan_id) &&
    (String(billing.stripe_subscription_id || '').trim() || String(billing.whop_membership_id || '').trim())
  );
}

export function liveCoachGate(pool) {
  return async (req, res, next) => {
    try {
      const result = await pool.query(
        'SELECT plan_id, status, tier_override, tier_override_expires_at, stripe_subscription_id, whop_membership_id FROM user_billing WHERE user_id = $1',
        [req.user.id]
      );
      if (hasLiveCoachAccess(req.user, result.rows[0])) return next();
      return res.status(403).json({
        code: 'live_coach_upgrade_required',
        error: 'CoachAI is included with Growth ($99/month) and above.',
        requiredPlan: 'growth',
      });
    } catch (error) {
      next(error);
    }
  };
}
