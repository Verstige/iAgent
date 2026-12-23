import React, { useEffect, useState } from 'react';
import { CheckCircle2, FileText, X } from 'lucide-react';
import { US_STATES } from '../data/carriers';
import { api, type PublicLeader } from '../services/api';
import type { LicensedStatus } from '../types';

export function ApplicationModal({
  cloudAvailable,
  onClose,
  onOpenSignup,
}: {
  cloudAvailable: boolean;
  onClose: () => void;
  onOpenSignup: () => void;
}) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [state, setState] = useState('MD');
  const [licensedStatus, setLicensedStatus] = useState<LicensedStatus>('unlicensed');
  const [npn, setNpn] = useState('');
  const [availability, setAvailability] = useState<'full_time' | 'part_time'>('full_time');
  const [referredBy, setReferredBy] = useState('');
  const [referredByLeaderId, setReferredByLeaderId] = useState('');
  const [leaders, setLeaders] = useState<PublicLeader[]>([]);
  const [monthlyIncomeGoal, setMonthlyIncomeGoal] = useState('');
  const [experience, setExperience] = useState('');
  const [whyInsurance, setWhyInsurance] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedId, setSubmittedId] = useState<string | null>(null);

  useEffect(() => {
    if (!cloudAvailable) return;
    let active = true;
    api
      .listLeaders()
      .then((res) => {
        if (active) setLeaders(res.leaders || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [cloudAvailable]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!cloudAvailable) {
      setError('Applications are submitted on the live Railway site.');
      return;
    }
    setSubmitting(true);
    try {
      const { application } = await api.submitApplication({
        fullName,
        email,
        phone,
        state,
        licensedStatus,
        npn: licensedStatus === 'licensed' ? npn : '',
        availability,
        referredBy: referredByLeaderId && referredByLeaderId !== 'other'
          ? leaders.find((l) => l.id === referredByLeaderId)?.name || referredBy
          : referredBy,
        referredByLeaderId:
          referredByLeaderId && referredByLeaderId !== 'other' ? referredByLeaderId : undefined,
        monthlyIncomeGoal,
        experience,
        whyInsurance,
      });
      setSubmittedId(application.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit application.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[92] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-md" onClick={onClose} />
      <div className="relative z-10 w-full max-w-[560px] glass-elevated rounded-[30px] p-6 md:p-7 max-h-[92vh] overflow-y-auto animate-in">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl primary-glass-btn flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold leading-none">New Agent Application</h2>
              <p className="text-[12px] text-[var(--text-muted)] mt-1">
                Apply to join Family First Life · We’ll review and send your onboarding link.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-btn rounded-full p-2 cursor-pointer"
            aria-label="Close application"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {submittedId ? (
          <div className="py-6 text-center flex flex-col items-center gap-3">
            <div className="w-14 h-14 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="text-xl font-bold">Application Submitted!</h3>
            <p className="text-[13.5px] text-[var(--text-secondary)] max-w-md leading-relaxed">
              Thanks, <strong>{fullName}</strong>! Your application (ID: <code>{submittedId}</code>) is
              now in the agency admin queue for review. Ready to start your guided onboarding
              account?
            </p>
            <div className="flex flex-wrap gap-2.5 pt-2 justify-center">
              <button
                type="button"
                onClick={onOpenSignup}
                className="primary-glass-btn rounded-full px-5 py-2.5 text-[13.5px] font-semibold cursor-pointer"
              >
                Create Account Now →
              </button>
              <button
                type="button"
                onClick={onClose}
                className="glass-btn rounded-full px-4 py-2.5 text-[13.5px] font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-3.5">
            {!cloudAvailable ? (
              <div className="rounded-2xl p-3.5 bg-[var(--accent-soft)] border border-[var(--accent)]/35 text-[12px] flex flex-col gap-2">
                <p>
                  This is the static preview. Submit your application on the live Railway app to
                  save it straight to the Admin Console:
                </p>
                <a
                  href="https://iagent-production-71267844.up.railway.app"
                  className="primary-glass-btn rounded-full px-4 py-2 text-[12.5px] font-semibold text-center"
                >
                  Open Live iAgent App →
                </a>
              </div>
            ) : null}

            {error ? (
              <div className="rounded-2xl p-3 bg-rose-500/14 border border-rose-500/30 text-[12.5px] text-rose-500 font-medium">
                {error}
              </div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
                  Full Legal Name *
                </label>
                <input
                  required
                  className="glass-input"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="First and last name"
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
                  Email *
                </label>
                <input
                  required
                  type="email"
                  className="glass-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
                  Phone *
                </label>
                <input
                  required
                  className="glass-input"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="(555) 555-0100"
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
                  Resident State *
                </label>
                <select
                  className="glass-input"
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                >
                  {US_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
                  Licensing Status *
                </label>
                <select
                  className="glass-input"
                  value={licensedStatus}
                  onChange={(e) => setLicensedStatus(e.target.value as LicensedStatus)}
                >
                  <option value="unlicensed">Not licensed yet</option>
                  <option value="studying">Studying / Exam scheduled</option>
                  <option value="licensed">Already licensed</option>
                </select>
              </div>
              {licensedStatus === 'licensed' ? (
                <div>
                  <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
                    NPN (if known)
                  </label>
                  <input
                    className="glass-input"
                    value={npn}
                    onChange={(e) => setNpn(e.target.value)}
                    placeholder="21994812"
                  />
                </div>
              ) : null}
              <div>
                <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
                  Availability
                </label>
                <select
                  className="glass-input"
                  value={availability}
                  onChange={(e) => setAvailability(e.target.value as 'full_time' | 'part_time')}
                >
                  <option value="full_time">Full-Time</option>
                  <option value="part_time">Part-Time</option>
                </select>
              </div>
              <div>
                <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
                  Referred By (Leader)
                </label>
                {leaders.length > 0 ? (
                  <>
                    <select
                      className="glass-input"
                      value={referredByLeaderId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setReferredByLeaderId(val);
                        if (val !== 'other') {
                          const found = leaders.find((l) => l.id === val);
                          setReferredBy(found?.name || '');
                        } else {
                          setReferredBy('');
                        }
                      }}
                    >
                      <option value="">Select a leader...</option>
                      {leaders.map((ld) => (
                        <option key={ld.id} value={ld.id}>
                          {ld.name} ({ld.role === 'owner' ? 'Agency Owner' : 'Leader'})
                        </option>
                      ))}
                      <option value="other">Other / Not listed</option>
                    </select>
                    {referredByLeaderId === 'other' ? (
                      <input
                        className="glass-input mt-2"
                        value={referredBy}
                        onChange={(e) => setReferredBy(e.target.value)}
                        placeholder="Enter name or source"
                      />
                    ) : null}
                  </>
                ) : (
                  <input
                    className="glass-input"
                    value={referredBy}
                    onChange={(e) => setReferredBy(e.target.value)}
                    placeholder="Leader name or source"
                  />
                )}
              </div>
              <div>
                <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
                  Monthly Income Goal
                </label>
                <input
                  className="glass-input"
                  value={monthlyIncomeGoal}
                  onChange={(e) => setMonthlyIncomeGoal(e.target.value)}
                  placeholder="e.g., $10,000/mo"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
                  Prior Sales / Work Experience
                </label>
                <textarea
                  rows={2}
                  className="glass-input resize-none"
                  value={experience}
                  onChange={(e) => setExperience(e.target.value)}
                  placeholder="Briefly share your background..."
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
                  Why do you want to become an insurance agent?
                </label>
                <textarea
                  rows={2}
                  className="glass-input resize-none"
                  value={whyInsurance}
                  onChange={(e) => setWhyInsurance(e.target.value)}
                  placeholder="Your goals and motivation..."
                />
              </div>
            </div>

            <p className="text-[11px] text-[var(--text-muted)]">
              Do not enter SSNs, DOB, or banking details on this form — sensitive contracting info is
              only collected later inside official HCMS / SureLC / NLC portals.
            </p>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="glass-btn rounded-full px-4 py-2.5 text-[13px] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="primary-glass-btn rounded-full px-6 py-2.5 text-[13.5px] font-semibold cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Submitting...' : 'Submit Application'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
