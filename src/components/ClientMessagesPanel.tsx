import { useMemo, useState } from 'react';
import {
  Check,
  ClipboardCopy,
  FileText,
  Mail,
  MessageSquare,
  PhoneCall,
} from 'lucide-react';
import { CARRIERS, GOAL_OPTIONS } from '../data/carriers';
import { CONDITION_MAP } from '../data/conditions';
import type { CrmClient, PolicyRecord } from '../types';
import { formatCurrency } from '../utils/storage';

type MsgTemplateId = 'closed_sms' | 'quote_sms' | 'welcome_email' | 'screener';

export function ClientMessagesPanel({
  client,
  policy,
  agentName,
  onToast,
}: {
  client: CrmClient;
  policy: PolicyRecord;
  agentName: string;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [templateId, setTemplateId] = useState<MsgTemplateId>('closed_sms');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [customDraft, setCustomDraft] = useState<Record<string, string>>({});

  const firstName = (client.name || 'there').trim().split(' ')[0];
  const carrierName =
    CARRIERS[policy.carrierId]?.name ||
    client.contract.recommendedCarrier ||
    (client.recommendedCarrierId ? CARRIERS[client.recommendedCarrierId].name : 'Your Carrier');
  const productLabel = policy.productName || client.recommendedProduct || client.contract.recommendedProduct || 'Life Insurance';
  const policyNum = policy.policyNumber || '[Pending Policy #]';
  const coverageLabel = formatCurrency(policy.coverageAmount || client.coverageAmount || 0);
  const monthlyLabel =
    policy.monthlyPremium > 0
      ? `$${policy.monthlyPremium}/mo`
      : client.monthlyBudget > 0
      ? `$${client.monthlyBudget}/mo (est.)`
      : '[Monthly Payment]';
  const draftLabel = policy.draftDay || client.contract.draftDate || '[Draft Date]';
  const goalLabel = GOAL_OPTIONS.find((g) => g.id === client.goal)?.shortLabel || 'Protection';
  const cleanAgent = agentName || 'Your Agent';
  const condNames = client.conditions.map((id) => CONDITION_MAP.get(id)?.name || id).join(', ') || 'None reported';
  const medsLabel = client.medications.join(', ') || 'None reported';

  const templates = useMemo(() => {
    const closedSms = `Hey ${firstName}, I wanted to send over your policy information:

Company: ${carrierName}
Plan: ${productLabel}
Policy Number: ${policyNum}
Coverage: ${coverageLabel}
Monthly Payment: ${monthlyLabel}
Draft Date: ${draftLabel}

Like I mentioned on our call, nobody else but me should be reaching out to you. If you DO receive a phone call or letter, just let them know you only work with one person – which is me :) If anything sounds interesting or confusing, call me first and I'll verify it and handle everything for you.

Thank you for trusting me to protect your family!
– ${cleanAgent}`;

    const quoteSms = `Hi ${firstName}, it's ${cleanAgent} following up on your ${goalLabel} quote we walked through today!

Here's your quick snapshot:
• Recommended Carrier: ${carrierName} (${productLabel})
• Coverage: ${coverageLabel}
• Target Monthly Budget: ${monthlyLabel}

Reply here whenever you're ready to lock this in or if you have any quick questions!`;

    const emailSubject = `Your ${carrierName} Policy Summary — ${client.name}`;
    const emailBody = `Hi ${firstName},

Thank you for speaking with me today! Here is a clean summary of your policy details for your records:

Policyholder: ${client.name}
Carrier: ${carrierName}
Plan: ${productLabel}
Policy Number: ${policyNum}
Coverage Amount: ${coverageLabel}
Monthly Premium: ${monthlyLabel}
Scheduled Draft Date: ${draftLabel}

Important Reminder:
If anyone else contacts you claiming to service or "upgrade" your policy, please reach out to me directly before sharing any information or signing anything. I am your dedicated agent and will verify everything for you.

Warm regards,
${cleanAgent}`;

    const screener = `=== PRE-CONTRACT SCREENER — ${client.name} ===
"Hey ${firstName}, before I submit everything with ${carrierName}, let me quickly double-check these details so there are zero delays or surprises:"

1. Full Legal Name: ${client.contract.fullName || client.name}
2. Age / DOB: ${client.age} yrs${client.dob ? ` (DOB: ${client.dob})` : ''} · State: ${client.state}
3. Phone / Email: ${client.phone || '—'} / ${client.email || '—'}
4. Goal & Coverage: ${goalLabel} — ${coverageLabel} at ${monthlyLabel}
5. Tobacco Status: ${client.tobacco === 'smoker' ? 'Smoker' : client.tobacco === 'recent_quit' ? 'Recent Quit' : 'Non-Smoker'}
6. Health Conditions: ${condNames}
7. Medications: ${medsLabel}
8. Beneficiary: ${client.contract.primaryBeneficiary || '[Confirm Name & Relationship]'}
9. Best Draft Date: ${draftLabel}

"Everything sound accurate, ${firstName}? Awesome — let's get your family locked in!"`;

    return {
      closed_sms: { label: 'Closed Sale SMS', subject: '', body: closedSms, kind: 'sms' as const },
      quote_sms: { label: 'Quote Follow-Up', subject: '', body: quoteSms, kind: 'sms' as const },
      welcome_email: { label: 'Email Summary', subject: emailSubject, body: emailBody, kind: 'email' as const },
      screener: { label: 'Pre-Call Screener', subject: '', body: screener, kind: 'script' as const },
    };
  }, [
    firstName,
    carrierName,
    productLabel,
    policyNum,
    coverageLabel,
    monthlyLabel,
    draftLabel,
    goalLabel,
    cleanAgent,
    client,
    condNames,
    medsLabel,
  ]);

  const currentTpl = templates[templateId];
  const bodyValue = customDraft[templateId] ?? currentTpl.body;

  const copyText = async (key: string, label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((p) => (p === key ? null : p)), 1600);
      onToast(`Copied ${label}`, 'Ready to paste into Messages or Email.', 'success');
    } catch {
      onToast('Copy unavailable', 'Select and copy the message manually.', 'warning');
    }
  };

  const smsHref = client.phone
    ? `sms:${encodeURIComponent(client.phone)}?&body=${encodeURIComponent(bodyValue)}`
    : undefined;
  const mailHref = client.email
    ? `mailto:${encodeURIComponent(client.email)}?subject=${encodeURIComponent(
        currentTpl.subject || `Your ${carrierName} Policy Details`
      )}&body=${encodeURIComponent(bodyValue)}`
    : undefined;

  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <h3 className="text-[14px] font-bold">Ready-to-Send Client Messages &amp; Screener</h3>
        <p className="text-[12px] text-[var(--text-muted)]">
          Auto-filled with {firstName}’s name, carrier, policy #, coverage, monthly premium, and draft date.
        </p>
      </div>

      {/* Template Switcher Pills */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { id: 'closed_sms' as const, label: 'Closed Sale SMS', Icon: MessageSquare },
            { id: 'quote_sms' as const, label: 'Quote Follow-Up', Icon: MessageSquare },
            { id: 'welcome_email' as const, label: 'Email Summary', Icon: Mail },
            { id: 'screener' as const, label: 'Pre-Call Screener', Icon: PhoneCall },
          ] as const
        ).map(({ id, label, Icon }) => {
          const active = templateId === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTemplateId(id)}
              className={`rounded-full px-3 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all border ${
                active
                  ? 'primary-glass-btn border-transparent'
                  : 'glass-subtle border-[var(--divider)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          );
        })}
      </div>

      {/* Subject Line (Email only) */}
      {templateId === 'welcome_email' ? (
        <div className="glass-subtle rounded-xl px-3 py-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Email Subject</p>
            <p className="text-[12.5px] font-semibold truncate">{currentTpl.subject}</p>
          </div>
          <button
            type="button"
            onClick={() => copyText('subject', 'Email Subject', currentTpl.subject)}
            className="text-[12px] font-semibold text-[var(--accent)] hover:underline shrink-0 cursor-pointer inline-flex items-center gap-1"
          >
            {copiedKey === 'subject' ? <Check className="w-3 h-3 text-[var(--status-ok)]" /> : <ClipboardCopy className="w-3 h-3" />}
            Copy
          </button>
        </div>
      ) : null}

      {/* Editable Pre-Filled Message Box */}
      <div className="glass-subtle rounded-2xl p-3.5 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)] inline-flex items-center gap-1">
            <FileText className="w-3 h-3" /> {currentTpl.label} (Editable)
          </span>
          {customDraft[templateId] !== undefined ? (
            <button
              type="button"
              onClick={() =>
                setCustomDraft((prev) => {
                  const next = { ...prev };
                  delete next[templateId];
                  return next;
                })
              }
              className="text-[12px] font-semibold text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
            >
              Reset Template
            </button>
          ) : null}
        </div>
        <textarea
          rows={10}
          className="bg-transparent text-[13px] leading-relaxed outline-none resize-y text-[var(--text-primary)] font-normal"
          value={bodyValue}
          onChange={(e) =>
            setCustomDraft((prev) => ({ ...prev, [templateId]: e.target.value }))
          }
        />
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => copyText('body', currentTpl.label, bodyValue)}
          className="primary-glass-btn rounded-full px-4 py-2 text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          {copiedKey === 'body' ? (
            <>
              <Check className="w-3.5 h-3.5" /> Copied!
            </>
          ) : (
            <>
              <ClipboardCopy className="w-3.5 h-3.5" /> Copy {currentTpl.kind === 'sms' ? 'Text' : currentTpl.kind === 'email' ? 'Email' : 'Script'}
            </>
          )}
        </button>

        {currentTpl.kind === 'sms' && smsHref ? (
          <a
            href={smsHref}
            className="glass-btn rounded-full px-4 py-2 text-[12.5px] font-semibold inline-flex items-center gap-1.5"
          >
            <MessageSquare className="w-3.5 h-3.5 text-[var(--text-secondary)]" /> Open Text App
          </a>
        ) : null}

        {currentTpl.kind === 'email' && mailHref ? (
          <a
            href={mailHref}
            className="glass-btn rounded-full px-4 py-2 text-[12.5px] font-semibold inline-flex items-center gap-1.5"
          >
            <Mail className="w-3.5 h-3.5 text-[var(--text-secondary)]" /> Open Email App
          </a>
        ) : null}
      </div>
    </div>
  );
}
