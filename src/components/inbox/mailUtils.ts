/**
 * Adapted from DaystackOS / DEV-BOT (Apache License 2.0) — see /NOTICE.
 * Modified for iAgent Quiet Liquid Glass unified inbox (Gmail + SMS + Calls).
 */

export type MailFolder = 'inbox' | 'starred' | 'snoozed' | 'drafts' | 'sent' | 'archived' | 'trash';
export type MailSplit = 'all' | 'important' | 'newsletters' | 'other';
export type MailChannel = 'all' | 'gmail' | 'sms' | 'call';
export type MailReadFilter = 'all' | 'unread' | 'read';

export interface UnifiedThread {
  id: string;
  externalId: string;
  channel: 'gmail' | 'sms' | 'call';
  senderName: string;
  senderAddr: string;
  phone: string;
  mailboxAddress: string;
  subject: string;
  snippet: string;
  lastMessageAt: string;
  unreadCount: number;
  isStarred: boolean;
  isArchived: boolean;
  isTrashed: boolean;
  isMuted: boolean;
  snoozedUntil: string | null;
  category: 'important' | 'newsletters' | 'other';
  categoryReason?: string;
  messageCount: number;
  hasAttachments: boolean;
  hasDraft: boolean;
  isSent: boolean;
  labels: string[];
}

export interface UnifiedMessage {
  id: string;
  channel?: 'gmail' | 'sms' | 'call';
  direction?: 'in' | 'out';
  fromName: string;
  fromAddr: string;
  toAddrs: string[];
  ccAddrs?: string[];
  subject?: string;
  snippet: string;
  bodyText: string;
  bodyHtml: string | null;
  sentAt: string;
  sentiment?: string;
  isDraft?: boolean;
}

export interface MailRule {
  id: string;
  match_type: 'sender' | 'domain';
  match_value: string;
  action: 'block' | 'archive' | 'newsletters' | 'important';
}

export interface GmailSetupStep {
  title: string;
  body: string;
  copyValue?: { label: string; value: string };
}

export interface MailStatus {
  configured: boolean;
  hasExplicitAuthConfig: boolean;
  missingEnv: string[];
  connected: boolean;
  status: string;
  accountEmail: string;
  mcpEnabled: boolean;
  twilioConfigured: boolean;
  scopes: string[];
  scopeSummary: string;
  lastSyncedAt: string | null;
  setupGuide: {
    id: string;
    title: string;
    subtitle: string;
    steps: GmailSetupStep[];
    requestedScopes: string[];
  };
}

export const PRESET_LABELS = ['Hot Lead', 'Policy', 'Follow-Up', 'VIP', 'Underwriting'];

export const MAIL_MAX_ATTACHMENTS = 10;
export const MAIL_MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAIL_MAX_TOTAL_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export function formatMailTime(iso: string, now = Date.now()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = now - date.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin >= 0 && diffMin < 1) return 'now';
  if (diffMin > 0 && diffMin < 60) return `${diffMin}m`;
  const current = new Date(now);
  const sameDay =
    date.getFullYear() === current.getFullYear() &&
    date.getMonth() === current.getMonth() &&
    date.getDate() === current.getDate();
  if (sameDay) {
    return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  const sameYear = date.getFullYear() === current.getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

export function formatFullMailDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function parseRecipients(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.includes('@'));
}

export function snoozePresets(now = new Date()): Array<{ label: string; iso: string }> {
  const later = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  const nextWeek = new Date(now);
  const day = nextWeek.getDay();
  const daysToMonday = (8 - day) % 7 || 7;
  nextWeek.setDate(nextWeek.getDate() + daysToMonday);
  nextWeek.setHours(9, 0, 0, 0);
  return [
    { label: 'Later today (+3h)', iso: later.toISOString() },
    { label: 'Tomorrow morning (9 AM)', iso: tomorrow.toISOString() },
    { label: 'Next Monday (9 AM)', iso: nextWeek.toISOString() },
  ];
}

export function senderLabel(fromName: string | null | undefined, fromAddr: string): string {
  return fromName?.trim() || fromAddr;
}

export function senderInitial(value: string): string {
  const clean = value.trim().replace(/^["']/, '');
  return (clean[0] ?? '?').toUpperCase();
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      if (comma < 0) {
        reject(new Error(`Could not read ${file.name}.`));
        return;
      }
      resolve(result.slice(comma + 1));
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export function buildDemoMailStatus(): MailStatus {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://iagent.app';
  return {
    configured: false,
    hasExplicitAuthConfig: false,
    missingEnv: ['COMPOSIO_API_KEY', 'COMPOSIO_GMAIL_AUTH_CONFIG_ID'],
    connected: false,
    status: 'DISCONNECTED',
    accountEmail: '',
    mcpEnabled: false,
    twilioConfigured: false,
    scopes: [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.compose',
      'https://www.googleapis.com/auth/gmail.modify',
    ],
    scopeSummary: 'Read threads, apply triage labels, draft replies, and send emails you approve.',
    lastSyncedAt: null,
    setupGuide: {
      id: 'gmail-composio-mcp',
      title: 'Connect Gmail via Composio MCP',
      subtitle: 'Per-user OAuth connection. Your password and tokens are never stored in iAgent or exposed to the browser.',
      steps: [
        {
          title: '1. Configure Composio in your server environment',
          body: 'Set COMPOSIO_API_KEY and COMPOSIO_GMAIL_AUTH_CONFIG_ID on Railway. Create a Gmail Auth Config in Composio Dashboard with least-privilege scopes (read, compose, modify labels).',
          copyValue: { label: 'Required env var names', value: 'COMPOSIO_API_KEY, COMPOSIO_GMAIL_AUTH_CONFIG_ID' },
        },
        {
          title: '2. Register the OAuth callback URL (if using custom Google OAuth)',
          body: 'If you bring your own Google Cloud OAuth client inside Composio, enable the Gmail API and add this callback URI.',
          copyValue: { label: 'App callback URI', value: `${origin}/api/mail/gmail/callback` },
        },
        {
          title: '3. Click "Connect Gmail" to authorize your personal mailbox',
          body: 'Each agent authorizes their own Gmail account privately via Composio’s hosted OAuth screen. Access stays strictly scoped to your iAgent login.',
        },
        {
          title: '4. Read, triage, and send directly from Unified Inbox',
          body: 'Once connected, Composio enables Gmail MCP tools to sync threads, apply labels, snooze, archive, compose, and reply inline alongside SMS & AI Calls. Disconnect & revoke anytime with one click.',
        },
      ],
      requestedScopes: [
        'https://www.googleapis.com/auth/gmail.readonly',
        'https://www.googleapis.com/auth/gmail.compose',
        'https://www.googleapis.com/auth/gmail.modify',
      ],
    },
  };
}

export function buildDemoInboxData(): {
  threads: UnifiedThread[];
  messages: Record<string, UnifiedMessage[]>;
} {
  const now = Date.now();
  const min = (m: number) => new Date(now - m * 60_000).toISOString();
  const hr = (h: number) => new Date(now - h * 3600_000).toISOString();

  const threads: UnifiedThread[] = [
    {
      id: 'gmail:demo-1',
      externalId: 'demo-1',
      channel: 'gmail',
      senderName: 'Marcus Holloway',
      senderAddr: 'm.holloway@gmail.com',
      phone: '',
      mailboxAddress: 'you@vithenafinancial.com',
      subject: 'Re: $25,000 Final Expense quote for my mom',
      snippet: 'Thanks for sending the Mutual of Omaha comparison! Quick question about the living benefits rider and draft date.',
      lastMessageAt: min(14),
      unreadCount: 1,
      isStarred: true,
      isArchived: false,
      isTrashed: false,
      isMuted: false,
      snoozedUntil: null,
      category: 'important',
      categoryReason: 'Direct reply in an active policy thread',
      messageCount: 3,
      hasAttachments: true,
      hasDraft: false,
      isSent: false,
      labels: ['Hot Lead', 'Policy'],
    },
    {
      id: 'phone:4435550192',
      externalId: '4435550192',
      channel: 'sms',
      senderName: 'Angela Davis',
      senderAddr: '(443) 555-0192',
      phone: '(443) 555-0192',
      mailboxAddress: 'iAgent SMS / Voice',
      subject: 'Angela Davis — Mortgage Protection',
      snippet: 'Yes, tomorrow at 2:30 PM works great for me and my husband to go over the Corebridge quote!',
      lastMessageAt: min(42),
      unreadCount: 1,
      isStarred: false,
      isArchived: false,
      isTrashed: false,
      isMuted: false,
      snoozedUntil: null,
      category: 'important',
      categoryReason: 'Direct inbound SMS from booked lead',
      messageCount: 2,
      hasAttachments: false,
      hasDraft: false,
      isSent: false,
      labels: ['Hot Lead'],
    },
    {
      id: 'phone:3015550148',
      externalId: '3015550148',
      channel: 'call',
      senderName: 'Robert Chen',
      senderAddr: '(301) 555-0148',
      phone: '(301) 555-0148',
      mailboxAddress: 'iAgent SMS / Voice',
      subject: 'AI Call · Robert Chen',
      snippet: 'Positive call (2m 48s): Veteran looking for $50k term + final expense wrap-around. Requested calendar invite for Friday morning.',
      lastMessageAt: hr(2),
      unreadCount: 1,
      isStarred: true,
      isArchived: false,
      isTrashed: false,
      isMuted: false,
      snoozedUntil: null,
      category: 'important',
      categoryReason: 'Qualified AI voice call summary',
      messageCount: 1,
      hasAttachments: false,
      hasDraft: false,
      isSent: false,
      labels: ['VIP', 'Follow-Up'],
    },
    {
      id: 'gmail:demo-2',
      externalId: 'demo-2',
      channel: 'gmail',
      senderName: 'Americo Underwriting Desk',
      senderAddr: 'underwriting@americo.com',
      phone: '',
      mailboxAddress: 'you@vithenafinancial.com',
      subject: 'Pending requirement — Policy #AM-904821 (Sandra Brooks)',
      snippet: 'Application received. Please confirm primary beneficiary spelling before e-policy issuance.',
      lastMessageAt: hr(4),
      unreadCount: 1,
      isStarred: false,
      isArchived: false,
      isTrashed: false,
      isMuted: false,
      snoozedUntil: null,
      category: 'important',
      categoryReason: 'Carrier underwriting action item',
      messageCount: 1,
      hasAttachments: false,
      hasDraft: false,
      isSent: false,
      labels: ['Underwriting'],
    },
    {
      id: 'gmail:demo-3',
      externalId: 'demo-3',
      channel: 'gmail',
      senderName: 'LIMRA Market Digest',
      senderAddr: 'digest@limra-updates.org',
      phone: '',
      mailboxAddress: 'you@vithenafinancial.com',
      subject: 'Q4 Life Insurance Demand & Final Expense Benchmarks',
      snippet: 'Weekly briefing: direct-to-consumer quoting conversion trends, persistency benchmarks, and carrier updates.',
      lastMessageAt: hr(19),
      unreadCount: 0,
      isStarred: false,
      isArchived: false,
      isTrashed: false,
      isMuted: false,
      snoozedUntil: null,
      category: 'newsletters',
      categoryReason: 'Detected newsletter sender',
      messageCount: 1,
      hasAttachments: false,
      hasDraft: false,
      isSent: false,
      labels: [],
    },
    {
      id: 'gmail:demo-4',
      externalId: 'demo-4',
      channel: 'gmail',
      senderName: 'Stripe Receipts',
      senderAddr: 'receipts@stripe.com',
      phone: '',
      mailboxAddress: 'you@vithenafinancial.com',
      subject: 'Your iAgent AI Outreach credit receipt',
      snippet: 'Thank you for your top-up of 250 outreach credits. Receipt #3941-2280 is attached.',
      lastMessageAt: hr(36),
      unreadCount: 0,
      isStarred: false,
      isArchived: false,
      isTrashed: false,
      isMuted: false,
      snoozedUntil: null,
      category: 'other',
      categoryReason: 'Automated billing receipt',
      messageCount: 1,
      hasAttachments: true,
      hasDraft: false,
      isSent: false,
      labels: [],
    },
  ];

  const messages: Record<string, UnifiedMessage[]> = {
    'gmail:demo-1': [
      {
        id: 'm1a',
        channel: 'gmail',
        direction: 'out',
        fromName: 'You',
        fromAddr: 'you@vithenafinancial.com',
        toAddrs: ['m.holloway@gmail.com'],
        snippet: 'Here is the side-by-side comparison for your mom.',
        bodyText:
          'Hi Marcus,\n\nGreat talking earlier! I attached the side-by-side breakdown comparing Mutual of Omaha Living Promise ($25,000) vs. Americo Eagle Premier.\n\nLet me know if you want to review the living benefits rider together before locking in her preferred draft date.\n\nBest,',
        bodyHtml: null,
        sentAt: hr(5),
      },
      {
        id: 'm1b',
        channel: 'gmail',
        direction: 'in',
        fromName: 'Marcus Holloway',
        fromAddr: 'm.holloway@gmail.com',
        toAddrs: ['you@vithenafinancial.com'],
        snippet: 'Thanks for sending the Mutual of Omaha comparison!',
        bodyText:
          'Thanks for sending the Mutual of Omaha comparison! Quick question:\n\n1. Does the living benefits rider cost extra per month?\n2. Can we schedule the first draft on the 3rd of next month when her Social Security hits?\n\nReady to move forward as soon as we confirm those two points.',
        bodyHtml: null,
        sentAt: min(14),
      },
    ],
    'phone:4435550192': [
      {
        id: 's1a',
        channel: 'sms',
        direction: 'out',
        fromName: 'You',
        fromAddr: 'iAgent SMS',
        toAddrs: ['(443) 555-0192'],
        snippet: 'Hi Angela! Does tomorrow at 2:30 PM work for your mortgage protection walkthrough?',
        bodyText: 'Hi Angela! Does tomorrow at 2:30 PM work for your mortgage protection walkthrough?',
        bodyHtml: null,
        sentAt: min(65),
      },
      {
        id: 's1b',
        channel: 'sms',
        direction: 'in',
        fromName: 'Angela Davis',
        fromAddr: '(443) 555-0192',
        toAddrs: [],
        snippet: 'Yes, tomorrow at 2:30 PM works great!',
        bodyText: 'Yes, tomorrow at 2:30 PM works great for me and my husband to go over the Corebridge quote!',
        bodyHtml: null,
        sentAt: min(42),
      },
    ],
    'phone:3015550148': [
      {
        id: 'c1a',
        channel: 'call',
        direction: 'out',
        fromName: 'AI Call (completed · 168s)',
        fromAddr: '(301) 555-0148',
        toAddrs: [],
        sentiment: 'positive',
        snippet: 'Positive call: Veteran looking for $50k term + final expense wrap-around.',
        bodyText:
          'Summary: Robert Chen (U.S. Army veteran, age 58, TX) answered immediately and confirmed interest in reviewing a $50,000 term option alongside a $15,000 permanent final expense plan.\n\nNext Step: Send calendar invite for Friday morning at 10:00 AM and include VA comparison guide.',
        bodyHtml: null,
        sentAt: hr(2),
      },
    ],
    'gmail:demo-2': [
      {
        id: 'm2a',
        channel: 'gmail',
        direction: 'in',
        fromName: 'Americo Underwriting Desk',
        fromAddr: 'underwriting@americo.com',
        toAddrs: ['you@vithenafinancial.com'],
        snippet: 'Pending requirement — Policy #AM-904821',
        bodyText:
          'Hello Agent,\n\nWe received application #AM-904821 for Sandra Brooks. Before issuing the policy, please confirm the exact spelling of the primary beneficiary and submit via your agent portal.\n\nNo medical exam required.',
        bodyHtml: null,
        sentAt: hr(4),
      },
    ],
    'gmail:demo-3': [
      {
        id: 'm3a',
        channel: 'gmail',
        direction: 'in',
        fromName: 'LIMRA Market Digest',
        fromAddr: 'digest@limra-updates.org',
        toAddrs: ['you@vithenafinancial.com'],
        snippet: 'Q4 Life Insurance Demand & Final Expense Benchmarks',
        bodyText:
          'Weekly Industry Briefing\n\n• Final expense inquiries rose 14% YoY among adults ages 55–74.\n• Digital booking links reduced no-show rates by 22% across independent agencies.\n• Same-day instant-decision underwriting remains the top driver of placed AP.',
        bodyHtml: null,
        sentAt: hr(19),
      },
    ],
    'gmail:demo-4': [
      {
        id: 'm4a',
        channel: 'gmail',
        direction: 'in',
        fromName: 'Stripe Receipts',
        fromAddr: 'receipts@stripe.com',
        toAddrs: ['you@vithenafinancial.com'],
        snippet: 'Receipt #3941-2280',
        bodyText:
          'Receipt from iAgent / Vithena Financial\n\nAmount paid: $29.00\nItem: 250 AI Outreach Credits\nStatus: Paid',
        bodyHtml: null,
        sentAt: hr(36),
      },
    ],
  };

  return { threads, messages };
}
