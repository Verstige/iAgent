// Self-service profile, onboarding, passport and study routes.
//
// These handlers are deliberately kept free of admin-only account-status logic.
// A member editing their OWN profile must never depend on `row`, `role`,
// `active`, `isAdmin`, `isLeader` or `targetId` — those belong to the admin
// user-management route in index.mjs. Keeping them out of this module makes
// the "self-service routes never 500" invariant structurally obvious.
import { resolveEffectiveBranding, rowToUser } from './db.mjs';
import { userHasStarterAccess } from './billing.mjs';

async function withEffectiveBranding(pool, userRow) {
  const user = rowToUser(userRow);
  const branding = await resolveEffectiveBranding(pool, userRow);
  return {
    ...user,
    agencyName: branding.agencyName,
    agencyLogo: branding.agencyLogo,
    brandingLocked: branding.brandingLocked,
    brandingLockedByUpline: branding.brandingLockedByUpline,
    brandingLockedByName: branding.brandingLockedByName || undefined,
  };
}

function isAgencyLeaderUser(user) {
  return Boolean(
    user?.isAdmin ||
      user?.isLeader ||
      user?.role === 'owner' ||
      user?.role === 'leader'
  );
}

export function mountProfileRoutes(app, pool, requireDb, requireAuth) {
  const guard = [requireDb, requireAuth];

  // Update own profile & settings
  app.patch('/api/me', ...guard, async (req, res) => {
    const name = req.body?.name !== undefined ? String(req.body.name).trim() : req.user.name;
    const requestedAgencyName =
      req.body?.agencyName !== undefined ? String(req.body.agencyName).trim() : undefined;
    const agencyName = requestedAgencyName !== undefined ? requestedAgencyName : req.user.agencyName;
    if (requestedAgencyName !== undefined) {
      const branding = await resolveEffectiveBranding(pool, req.user);
      if (branding.brandingLockedByUpline && requestedAgencyName !== branding.agencyName) {
        return res.status(403).json({
          code: 'branding_locked_by_upline',
          error: `Agency branding is locked by ${branding.brandingLockedByName || 'your upline agency'}.`,
        });
      }
      if (!(await userHasStarterAccess(pool, req.user)) && requestedAgencyName !== req.user.agencyName) {
        return res.status(403).json({
          code: 'branding_upgrade_required',
          requiredPlan: 'starter',
          error: 'Agency branding controls require Starter ($49.99/month) or higher.',
        });
      }
    }
    const phone = req.body?.phone !== undefined ? String(req.body.phone).trim() : req.user.phone;
    const npn = req.body?.npn !== undefined ? String(req.body.npn).trim() : req.user.npn;
    const rawAppearance = req.body?.appearance;
    const appearance =
      rawAppearance === 'standard' ||
      rawAppearance === 'black' ||
      rawAppearance === 'white' ||
      rawAppearance === 'system'
        ? rawAppearance
        : rawAppearance === 'dark'
        ? 'standard'
        : rawAppearance === 'light'
        ? 'white'
        : req.user.appearance;
    const defaultMode =
      req.body?.defaultMode === 'agent' || req.body?.defaultMode === 'diy'
        ? req.body.defaultMode
        : req.user.defaultMode;
    const rawInvite =
      req.body?.inviteCode !== undefined
        ? String(req.body.inviteCode).trim().toUpperCase().replace(/[^A-Z0-9-]/g, '')
        : req.user.inviteCode;

    if (req.body?.inviteCode !== undefined) {
      if (rawInvite.length < 4 || rawInvite.length > 24) {
        return res.status(400).json({
          error: 'Invite code must be 4–24 characters (letters, numbers, or hyphens).',
        });
      }
      const dup = await pool.query(
        'SELECT id FROM users WHERE UPPER(invite_code) = $1 AND id <> $2 LIMIT 1',
        [rawInvite, req.user.id]
      );
      if (dup.rowCount > 0) {
        return res.status(409).json({
          error: 'That invite code is already taken by another user. Please pick another.',
        });
      }
    }

    try {
      const updated = await pool.query(
        `
        UPDATE users
        SET name = $1, agency_name = $2, phone = $3, npn = $4, appearance = $5, default_mode = $6, invite_code = $7
        WHERE id = $8
        RETURNING *
        `,
        [
          name || req.user.name,
          agencyName || 'Independent Agency',
          phone,
          npn,
          appearance,
          defaultMode,
          rawInvite || req.user.inviteCode,
          req.user.id,
        ]
      );
      return res.json({ user: await withEffectiveBranding(pool, updated.rows[0]) });
    } catch (err) {
      console.error('[patch me]', err);
      return res.status(500).json({ error: 'Could not update profile.' });
    }
  });

  // Update agency white-label branding (name, logo, downline lock toggle)
  app.patch('/api/agency/branding', ...guard, async (req, res) => {
    const currentBranding = await resolveEffectiveBranding(pool, req.user);
    if (currentBranding.brandingLockedByUpline) {
      return res.status(403).json({
        code: 'branding_locked_by_upline',
        error: `Agency branding is locked by ${currentBranding.brandingLockedByName || 'your upline agency'}.`,
      });
    }
    if (req.body?.brandingLocked !== undefined && !isAgencyLeaderUser(req.user)) {
      return res.status(403).json({
        code: 'leader_required',
        error: 'Only agency owners and leaders can lock branding for downline agents.',
      });
    }
    if (!(await userHasStarterAccess(pool, req.user))) {
      return res.status(403).json({
        code: 'branding_upgrade_required',
        requiredPlan: 'starter',
        error: 'Agency branding controls require Starter ($49.99/month) or higher.',
      });
    }

    const nextAgencyName =
      req.body?.agencyName !== undefined
        ? String(req.body.agencyName).trim().slice(0, 80) || 'Independent Agency'
        : currentBranding.agencyName;

    let nextAgencyLogo = currentBranding.agencyLogo || '';
    if (typeof req.body?.agencyLogo === 'string') {
      if (req.body.agencyLogo !== '' && !req.body.agencyLogo.startsWith('data:image/')) {
        return res.status(400).json({ error: 'Agency logo must be an image.' });
      }
      if (req.body.agencyLogo.length > 350_000) {
        return res.status(400).json({ error: 'Agency logo is too large. Please pick a smaller image.' });
      }
      nextAgencyLogo = req.body.agencyLogo;
    }

    let nextBrandingLocked = Boolean(currentBranding.brandingLocked);
    if (req.body?.brandingLocked !== undefined) {
      if (!isAgencyLeaderUser(req.user)) {
        return res.status(403).json({
          code: 'leader_required',
          error: 'Only agency owners and leaders can lock branding for downline agents.',
        });
      }
      nextBrandingLocked = Boolean(req.body.brandingLocked);
    }

    try {
      const updated = await pool.query(
        `
        UPDATE users
        SET agency_name = $1,
            agency_logo = $2,
            branding_locked = $3
        WHERE id = $4
        RETURNING *
        `,
        [nextAgencyName, nextAgencyLogo, nextBrandingLocked, req.user.id]
      );
      return res.json({ user: await withEffectiveBranding(pool, updated.rows[0]) });
    } catch (err) {
      console.error('[patch agency branding]', err);
      return res.status(500).json({ error: 'Could not update agency branding.' });
    }
  });

  // Save agent onboarding progress & completion gate
  app.put('/api/onboarding', ...guard, async (req, res) => {
    const checkedIds = Array.isArray(req.body?.checkedIds)
      ? Array.from(new Set(req.body.checkedIds.map((x) => String(x))))
      : req.user.onboardingProgress?.checkedIds || [];
    const alreadyLicensed = Boolean(req.body?.alreadyLicensed);
    const notes =
      req.body?.notes && typeof req.body.notes === 'object' ? req.body.notes : req.user.onboardingProgress?.notes || {};
    const npn = req.body?.npn !== undefined ? String(req.body.npn).trim() : req.user.npn;
    const licenseState =
      req.body?.licenseState !== undefined
        ? String(req.body.licenseState).trim().toUpperCase().slice(0, 2)
        : req.user.licenseState;
    const licensedStatus = ['licensed', 'studying', 'unlicensed'].includes(req.body?.licensedStatus)
      ? req.body.licensedStatus
      : alreadyLicensed
      ? 'licensed'
      : req.user.licensedStatus;
    const writingNumbers =
      req.body?.writingNumbers && typeof req.body.writingNumbers === 'object'
        ? req.body.writingNumbers
        : req.user.writingNumbers || {};
    const markComplete = Boolean(req.body?.complete);

    const progress = {
      checkedIds,
      alreadyLicensed,
      notes,
      updatedAt: new Date().toISOString(),
    };

    // Derive lifecycle stage cleanly unless admin paused or user already active
    let lifecycleStage = req.user.lifecycleStage || 'onboarding';
    if (markComplete || req.user.onboardingCompleted) {
      lifecycleStage = lifecycleStage === 'paused' ? 'paused' : 'active';
    } else if (checkedIds.some((id) => id.startsWith('nlc_') || id.startsWith('car_'))) {
      lifecycleStage = 'contracting';
    } else {
      lifecycleStage = 'onboarding';
    }

    try {
      const updated = await pool.query(
        `
        UPDATE users
        SET onboarding_progress = $1::jsonb,
            onboarding_completed = CASE WHEN $2 THEN TRUE ELSE onboarding_completed END,
            onboarding_completed_at = CASE WHEN $2 AND onboarding_completed_at IS NULL THEN NOW() ELSE onboarding_completed_at END,
            npn = $3,
            license_state = $4,
            licensed_status = $5,
            writing_numbers = $6::jsonb,
            lifecycle_stage = $7
        WHERE id = $8
        RETURNING *
        `,
        [
          JSON.stringify(progress),
          markComplete,
          npn,
          licenseState,
          licensedStatus,
          JSON.stringify(writingNumbers),
          lifecycleStage,
          req.user.id,
        ]
      );
      return res.json({ user: rowToUser(updated.rows[0]) });
    } catch (err) {
      console.error('[put onboarding]', err);
      return res.status(500).json({ error: 'Could not save onboarding progress.' });
    }
  });

  // Update own profile, passport photo, writing numbers, & carrier contacts
  app.put('/api/passport', ...guard, async (req, res) => {
    const npn = req.body?.npn !== undefined ? String(req.body.npn).trim() : req.user.npn;
    const licenseState =
      req.body?.licenseState !== undefined
        ? String(req.body.licenseState).trim().toUpperCase().slice(0, 2)
        : req.user.licenseState;
    const writingNumbers =
      req.body?.writingNumbers && typeof req.body.writingNumbers === 'object'
        ? req.body.writingNumbers
        : req.user.writingNumbers || {};
    const carrierContacts = Array.isArray(req.body?.carrierContacts)
      ? req.body.carrierContacts.slice(0, 50)
      : req.user.carrierContacts || [];
    const carrierConfig =
      req.body?.carrierConfig && typeof req.body.carrierConfig === 'object'
        ? req.body.carrierConfig
        : req.user.carrierConfig || {};
    let agencyLogo = req.user.agencyLogo || '';
    if (typeof req.body?.agencyLogo === 'string') {
      const branding = await resolveEffectiveBranding(pool, req.user);
      if (branding.brandingLockedByUpline && req.body.agencyLogo !== branding.agencyLogo) {
        return res.status(403).json({
          code: 'branding_locked_by_upline',
          error: `Agency branding is locked by ${branding.brandingLockedByName || 'your upline agency'}.`,
        });
      }
      if (!(await userHasStarterAccess(pool, req.user)) && req.body.agencyLogo !== agencyLogo) {
        return res.status(403).json({
          code: 'branding_upgrade_required',
          requiredPlan: 'starter',
          error: 'Agency branding controls require Starter ($49.99/month) or higher.',
        });
      }
      if (req.body.agencyLogo === '' || req.body.agencyLogo.startsWith('data:image/')) {
        if (req.body.agencyLogo.length > 350_000) {
          return res.status(400).json({ error: 'Agency logo is too large. Please pick a smaller image.' });
        }
        agencyLogo = req.body.agencyLogo;
      }
    }
    let avatarData = req.user.avatarData || '';
    if (typeof req.body?.avatarData === 'string') {
      if (req.body.avatarData === '' || req.body.avatarData.startsWith('data:image/')) {
        if (req.body.avatarData.length > 350_000) {
          return res.status(400).json({ error: 'Profile image is too large. Please pick a smaller image.' });
        }
        avatarData = req.body.avatarData;
      }
    }

    try {
      const updated = await pool.query(
        `
        UPDATE users
        SET npn = $1,
            license_state = $2,
            writing_numbers = $3::jsonb,
            carrier_contacts = $4::jsonb,
            avatar_data = $5,
            carrier_config = $6::jsonb,
            agency_logo = $7
        WHERE id = $8
        RETURNING *
        `,
        [
          npn,
          licenseState,
          JSON.stringify(writingNumbers),
          JSON.stringify(carrierContacts),
          avatarData,
          JSON.stringify(carrierConfig),
          agencyLogo,
          req.user.id,
        ]
      );
      return res.json({ user: await withEffectiveBranding(pool, updated.rows[0]) });
    } catch (err) {
      console.error('[put passport]', err);
      return res.status(500).json({ error: 'Could not save agent passport.' });
    }
  });

  // Save Education / Exam Prep progress (attempts, flashcard mastery, stats)
  app.put('/api/study', ...guard, async (req, res) => {
    const payload = req.body;
    if (!payload || typeof payload !== 'object') {
      return res.status(400).json({ error: 'Invalid study payload' });
    }
    const clean = {
      attempts: Array.isArray(payload.attempts) ? payload.attempts.slice(0, 100) : [],
      mastery: payload.mastery && typeof payload.mastery === 'object' ? payload.mastery : {},
      questionStats:
        payload.questionStats && typeof payload.questionStats === 'object' ? payload.questionStats : {},
      passTargetPct: Math.max(50, Math.min(100, Number(payload.passTargetPct) || 70)),
    };
    try {
      const updated = await pool.query(
        'UPDATE users SET study_progress = $1::jsonb WHERE id = $2 RETURNING *',
        [JSON.stringify(clean), req.user.id]
      );
      return res.json({ user: rowToUser(updated.rows[0]) });
    } catch (err) {
      console.error('[put study]', err);
      return res.status(500).json({ error: 'Could not save study progress.' });
    }
  });
}
