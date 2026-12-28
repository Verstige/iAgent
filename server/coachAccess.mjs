export function hasLiveCoachAccess(user, billing) {
  return user?.role === 'owner' || (billing?.status === 'active' && ['growth', 'pro', 'agency'].includes(billing.plan_id));
}
export function liveCoachGate(pool) {
  return async (req, res, next) => {
    try {
      const result = await pool.query('SELECT plan_id, status FROM user_billing WHERE user_id = $1', [req.user.id]);
      if (hasLiveCoachAccess(req.user, result.rows[0])) return next();
      return res.status(403).json({ code: 'live_coach_upgrade_required', error: 'Live Coach is included with Growth ($99/month) and above.', requiredPlan: 'growth' });
    } catch (error) { next(error); }
  };
}
