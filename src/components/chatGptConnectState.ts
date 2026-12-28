export type ChatGptConnectPhase =
  | 'idle'
  | 'initiating'
  | 'awaiting_user'
  | 'connecting'
  | 'verifying'
  | 'success'
  | 'error'
  | 'expired'
  | 'cancelled';

export type ChatGptConnectMode = 'device-code' | 'auth-url' | 'api-key';

export type ChatGptConnectTone = 'active' | 'success' | 'error' | 'warning' | 'neutral';

export type ChatGptConnectStep = {
  id: 'start' | 'authorize' | 'connected';
  label: string;
  state: 'pending' | 'active' | 'done' | 'error';
};

export interface ChatGptPhasePresentation {
  phase: ChatGptConnectPhase;
  tone: ChatGptConnectTone;
  eyebrow: string;
  title: string;
  subtitle: string;
  progress: number;
  isActive: boolean;
  isTerminal: boolean;
  canCancel: boolean;
  canRetry: boolean;
  steps: ChatGptConnectStep[];
}

export function clampProgress(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function formatRemainingTime(expiresAt: number | undefined, now: number = Date.now()): string | null {
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return null;
  const remainingMs = Math.max(0, expiresAt - now);
  if (remainingMs <= 0) return 'Expired';
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function sanitizeVerificationUri(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function getChatGptPhasePresentation(
  phase: ChatGptConnectPhase,
  options: {
    mode?: ChatGptConnectMode;
    accountLabel?: string;
    error?: string;
    progress?: number;
  } = {}
): ChatGptPhasePresentation {
  const mode = options.mode ?? 'device-code';
  const isApiKey = mode === 'api-key';

  switch (phase) {
    case 'initiating':
      return {
        phase,
        tone: 'active',
        eyebrow: 'Connecting ChatGPT',
        title: isApiKey ? 'Preparing secure check' : 'Starting sign-in session',
        subtitle: isApiKey
          ? 'Setting up an encrypted verification handshake with OpenAI.'
          : 'Requesting a one-time authorization session for your account.',
        progress: clampProgress(options.progress, 22),
        isActive: true,
        isTerminal: false,
        canCancel: true,
        canRetry: false,
        steps: [
          { id: 'start', label: 'Start', state: 'active' },
          { id: 'authorize', label: isApiKey ? 'Verify' : 'Authorize', state: 'pending' },
          { id: 'connected', label: 'Connected', state: 'pending' },
        ],
      };

    case 'awaiting_user':
      return {
        phase,
        tone: 'active',
        eyebrow: 'Waiting for confirmation',
        title: mode === 'device-code' ? 'Approve on ChatGPT' : 'Finish sign-in in browser',
        subtitle:
          mode === 'device-code'
            ? 'Enter the code below in the ChatGPT window to link your personal account.'
            : 'Complete the OpenAI consent prompt and return here — we will finish automatically.',
        progress: clampProgress(options.progress, 48),
        isActive: true,
        isTerminal: false,
        canCancel: true,
        canRetry: false,
        steps: [
          { id: 'start', label: 'Start', state: 'done' },
          { id: 'authorize', label: 'Authorize', state: 'active' },
          { id: 'connected', label: 'Connected', state: 'pending' },
        ],
      };

    case 'connecting':
      return {
        phase,
        tone: 'active',
        eyebrow: 'Linking account',
        title: 'Connecting your ChatGPT account',
        subtitle: 'Securely exchanging credentials and establishing your private chat session.',
        progress: clampProgress(options.progress, 70),
        isActive: true,
        isTerminal: false,
        canCancel: true,
        canRetry: false,
        steps: [
          { id: 'start', label: 'Start', state: 'done' },
          { id: 'authorize', label: 'Authorize', state: 'active' },
          { id: 'connected', label: 'Connected', state: 'pending' },
        ],
      };

    case 'verifying':
      return {
        phase,
        tone: 'active',
        eyebrow: 'Almost ready',
        title: isApiKey ? 'Verifying your API key' : 'Verifying access & models',
        subtitle: 'Confirming your connection and applying your workspace permissions.',
        progress: clampProgress(options.progress, 88),
        isActive: true,
        isTerminal: false,
        canCancel: true,
        canRetry: false,
        steps: [
          { id: 'start', label: 'Start', state: 'done' },
          { id: 'authorize', label: isApiKey ? 'Verify' : 'Authorize', state: 'done' },
          { id: 'connected', label: 'Connected', state: 'active' },
        ],
      };

    case 'success':
      return {
        phase,
        tone: 'success',
        eyebrow: 'Connected',
        title: 'ChatGPT is ready',
        subtitle: options.accountLabel
          ? `Linked to ${options.accountLabel} with personal workspace access.`
          : 'Your account is linked with personal workspace access.',
        progress: 100,
        isActive: false,
        isTerminal: true,
        canCancel: false,
        canRetry: false,
        steps: [
          { id: 'start', label: 'Start', state: 'done' },
          { id: 'authorize', label: isApiKey ? 'Verify' : 'Authorize', state: 'done' },
          { id: 'connected', label: 'Connected', state: 'done' },
        ],
      };

    case 'expired':
      return {
        phase,
        tone: 'warning',
        eyebrow: 'Session expired',
        title: 'Sign-in code timed out',
        subtitle:
          options.error?.trim() ||
          'For your security, authorization codes expire after a few minutes. Start a fresh code to continue.',
        progress: clampProgress(options.progress, 48),
        isActive: false,
        isTerminal: true,
        canCancel: false,
        canRetry: true,
        steps: [
          { id: 'start', label: 'Start', state: 'done' },
          { id: 'authorize', label: isApiKey ? 'Verify' : 'Authorize', state: 'error' },
          { id: 'connected', label: 'Connected', state: 'pending' },
        ],
      };

    case 'error':
      return {
        phase,
        tone: 'error',
        eyebrow: 'Connection failed',
        title: 'Could not connect ChatGPT',
        subtitle:
          options.error?.trim() ||
          'Something interrupted the connection. Please check your authorization and try again.',
        progress: clampProgress(options.progress, 56),
        isActive: false,
        isTerminal: true,
        canCancel: false,
        canRetry: true,
        steps: [
          { id: 'start', label: 'Start', state: 'done' },
          { id: 'authorize', label: isApiKey ? 'Verify' : 'Authorize', state: 'error' },
          { id: 'connected', label: 'Connected', state: 'pending' },
        ],
      };

    case 'cancelled':
      return {
        phase,
        tone: 'neutral',
        eyebrow: 'Cancelled',
        title: 'Connection cancelled',
        subtitle: 'No changes were made to your account. You can connect ChatGPT whenever you are ready.',
        progress: 0,
        isActive: false,
        isTerminal: true,
        canCancel: false,
        canRetry: true,
        steps: [
          { id: 'start', label: 'Start', state: 'pending' },
          { id: 'authorize', label: isApiKey ? 'Verify' : 'Authorize', state: 'pending' },
          { id: 'connected', label: 'Connected', state: 'pending' },
        ],
      };

    case 'idle':
    default:
      return {
        phase: 'idle',
        tone: 'neutral',
        eyebrow: 'ChatGPT Connect',
        title: 'Connect your ChatGPT account',
        subtitle: 'Use your own ChatGPT account inside iAgent with access to your personal workspace and permission-controlled actions.',
        progress: clampProgress(options.progress, 0),
        isActive: false,
        isTerminal: false,
        canCancel: false,
        canRetry: false,
        steps: [
          { id: 'start', label: 'Start', state: 'pending' },
          { id: 'authorize', label: isApiKey ? 'Verify' : 'Authorize', state: 'pending' },
          { id: 'connected', label: 'Connected', state: 'pending' },
        ],
      };
  }
}
