import { logDebug } from './debugLog';
import * as Sentry from '@sentry/react-native';

type MonitoringPayload = {
  type: 'exception' | 'message';
  level: 'error' | 'warning' | 'info';
  message: string;
  stack?: string;
  tags?: Record<string, string>;
  context?: Record<string, unknown>;
  ts: string;
};

let installed = false;
let sentryEnabled = false;
let originalGlobalHandler: ((error: Error, isFatal?: boolean) => void) | undefined;

function getWebhookUrl(): string | undefined {
  const raw = process.env.EXPO_PUBLIC_MONITORING_WEBHOOK_URL;
  return raw && raw.trim() ? raw.trim() : undefined;
}

function getSentryDsn(): string | undefined {
  const raw = process.env.EXPO_PUBLIC_SENTRY_DSN;
  return raw && raw.trim() ? raw.trim() : undefined;
}

function getAppEnv(): string {
  return process.env.EXPO_PUBLIC_APP_ENV || 'development';
}

function getRelease(): string | undefined {
  const raw = process.env.EXPO_PUBLIC_APP_RELEASE;
  return raw && raw.trim() ? raw.trim() : undefined;
}

function getTracesSampleRate(): number {
  const raw = process.env.EXPO_PUBLIC_SENTRY_TRACES_SAMPLE_RATE;
  if (!raw) return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 1) return 0;
  return n;
}

async function postToWebhook(payload: MonitoringPayload): Promise<void> {
  const webhook = getWebhookUrl();
  if (!webhook) return;
  try {
    await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    logDebug('monitoring:webhook-failed', {
      msg: err instanceof Error ? err.message : String(err),
    });
  }
}

export function captureException(
  error: unknown,
  options?: { tags?: Record<string, string>; context?: Record<string, unknown> },
): void {
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? error.stack : undefined;
  logDebug('monitoring:exception', { message, stack, ...options });
  if (sentryEnabled) {
    Sentry.captureException(error instanceof Error ? error : new Error(message), {
      tags: options?.tags,
      extra: options?.context,
    });
  }
  void postToWebhook({
    type: 'exception',
    level: 'error',
    message,
    stack,
    tags: options?.tags,
    context: options?.context,
    ts: new Date().toISOString(),
  });
}

export function captureMessage(
  message: string,
  options?: {
    level?: 'error' | 'warning' | 'info';
    tags?: Record<string, string>;
    context?: Record<string, unknown>;
  },
): void {
  const level = options?.level || 'info';
  logDebug('monitoring:message', { message, level, ...options });
  if (sentryEnabled) Sentry.captureMessage(message, level);
  void postToWebhook({
    type: 'message',
    level,
    message,
    tags: options?.tags,
    context: options?.context,
    ts: new Date().toISOString(),
  });
}

export function initMonitoring(): void {
  if (installed) return;
  installed = true;
  const dsn = getSentryDsn();
  if (dsn) {
    sentryEnabled = true;
    Sentry.init({
      dsn,
      enabled: true,
      environment: getAppEnv(),
      release: getRelease(),
      tracesSampleRate: getTracesSampleRate(),
    });
    captureMessage('sentry initialized', { level: 'info' });
  } else {
    sentryEnabled = false;
    captureMessage('sentry disabled (missing EXPO_PUBLIC_SENTRY_DSN)', { level: 'warning' });
  }

  const maybeErrorUtils = (globalThis as { ErrorUtils?: unknown }).ErrorUtils as
    | {
        getGlobalHandler?: () => (error: Error, isFatal?: boolean) => void;
        setGlobalHandler?: (handler: (error: Error, isFatal?: boolean) => void) => void;
      }
    | undefined;

  if (!maybeErrorUtils?.setGlobalHandler) return;

  originalGlobalHandler = maybeErrorUtils.getGlobalHandler?.();
  maybeErrorUtils.setGlobalHandler((error: Error, isFatal?: boolean) => {
    captureException(error, { tags: { source: 'global-handler', fatal: String(!!isFatal) } });
    originalGlobalHandler?.(error, isFatal);
  });
}

export function setMonitoringUser(user: { id: string; email?: string | null } | null): void {
  if (!sentryEnabled) return;
  if (!user) {
    Sentry.setUser(null);
    return;
  }
  Sentry.setUser({
    id: user.id,
    email: user.email ?? undefined,
  });
}
