import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * 内容审核 / 反滥用 客户端 API。
 *
 * 配套 supabase/migrations/20260511150000_p0_moderation.sql：
 *   - public.user_blocks  屏蔽关系
 *   - public.reports      用户举报
 *
 * 使用约定：
 *   - 拉取列表前先调用 loadMyBlockedSet / loadBlockedMeSet 拿屏蔽集合，
 *     然后在客户端过滤掉两个方向都不可见的用户。
 *   - 服务端没有用 RLS 隐式过滤——因为 RLS join user_blocks 会让 RPC/视图变复杂；
 *     客户端过滤足以覆盖 UI 入口，DB 层 RLS 仍由各业务表保证最小可见性。
 */

export type ReportTargetType = 'user' | 'message' | 'post' | 'comment';

export type Report = {
  id: string;
  reporter: string;
  target_type: ReportTargetType;
  target_id: string;
  reason: string;
  status: 'open' | 'reviewed' | 'dismissed';
  created_at: string;
};

/** 屏蔽对方（已存在则幂等返回成功） */
export async function blockUser(
  supabase: SupabaseClient,
  blockerId: string,
  blockedId: string,
): Promise<{ error: Error | null }> {
  if (blockerId === blockedId) return { error: new Error('不能屏蔽自己') };
  const { error } = await supabase
    .from('user_blocks')
    .upsert({ blocker: blockerId, blocked: blockedId }, { onConflict: 'blocker,blocked' });
  return { error: error as Error | null };
}

/** 解除屏蔽 */
export async function unblockUser(
  supabase: SupabaseClient,
  blockerId: string,
  blockedId: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('user_blocks')
    .delete()
    .eq('blocker', blockerId)
    .eq('blocked', blockedId);
  return { error: error as Error | null };
}

/** 我屏蔽了谁（用于客户端过滤匹配/评论/动态） */
export async function loadMyBlockedSet(
  supabase: SupabaseClient,
  myUserId: string,
): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('user_blocks')
    .select('blocked')
    .eq('blocker', myUserId);
  if (error) return new Set();
  return new Set((data || []).map((r: { blocked: string }) => r.blocked));
}

/** 谁屏蔽了我（拉到的可见性受 RLS 限制——只能读自己作为 blocker 的行；这里通过 RPC 反查） */
export async function loadBlockersOfMe(
  supabase: SupabaseClient,
  myUserId: string,
): Promise<Set<string>> {
  // 注意：默认 RLS 让普通用户读不到 blocked == 自己 的行。
  // 这里需要管理员侧暴露一个安全的 RPC 才能查；MVP 先返回空集合，
  // 等后续业务真有需要（"对方屏蔽了我，我也别给他发消息"）再补 RPC。
  void supabase; void myUserId;
  return new Set();
}

/** 提交一条举报。reason 长度由 DB CHECK 约束（1–500），客户端再做一次防御 */
export async function submitReport(
  supabase: SupabaseClient,
  reporterId: string,
  targetType: ReportTargetType,
  targetId: string,
  reason: string,
): Promise<{ error: Error | null }> {
  const r = (reason || '').trim();
  if (!r) return { error: new Error('请填写举报原因') };
  if (r.length > 500) return { error: new Error('举报原因最多 500 字') };
  const { error } = await supabase.from('reports').insert({
    reporter: reporterId,
    target_type: targetType,
    target_id: targetId,
    reason: r,
  });
  return { error: error as Error | null };
}

/** 查询某个目标我是否已经举报过（避免重复举报，UI 显示"已举报"） */
export async function hasReported(
  supabase: SupabaseClient,
  reporterId: string,
  targetType: ReportTargetType,
  targetId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from('reports')
    .select('id')
    .eq('reporter', reporterId)
    .eq('target_type', targetType)
    .eq('target_id', targetId)
    .limit(1)
    .maybeSingle();
  if (error) return false;
  return !!data;
}
