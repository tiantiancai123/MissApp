import { logDebug } from './debugLog';
/** 首发版本关闭远程诊断，不初始化 Sentry 或 Webhook。 */
export function initMonitoring(): void {}
export function setMonitoringUser(_user: { id: string; email?: string | null } | null): void {}
export function captureException(error: unknown, options?: { tags?: Record<string,string>; context?: Record<string,unknown> }): void {
  logDebug('local:exception', { message: error instanceof Error ? error.message : String(error), tags: options?.tags });
}
export function captureMessage(message:string, options?: { level?: 'error'|'warning'|'info'; tags?:Record<string,string>; context?:Record<string,unknown> }):void { logDebug('local:message', {message,level:options?.level}); }
