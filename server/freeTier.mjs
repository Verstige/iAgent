export const FREE_CRM_CONTACT_LIMIT = 150;

export async function freeCrmCapacityReached(db, ownerId) {
  if (!db || !ownerId) return false;
  const result = await db.query(
    'SELECT COUNT(*)::int AS total FROM clients WHERE owner_id = $1',
    [ownerId]
  );
  return Number(result.rows[0]?.total || 0) >= FREE_CRM_CONTACT_LIMIT;
}

export function freeCrmLimitResponse() {
  return {
    code: 'free_crm_limit_reached',
    requiredPlan: 'starter',
    limit: FREE_CRM_CONTACT_LIMIT,
    error: `Free CRM supports up to ${FREE_CRM_CONTACT_LIMIT} contacts. Upgrade to Starter to add more.`,
  };
}
