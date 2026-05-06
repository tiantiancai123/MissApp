-- rpc_load_messages
-- ============================================================================
-- 目的：把"进入聊天"的两次 RTT 合并成一次。
--
-- 旧客户端做法（src/lib/matchApi.ts loadMessages）：
--   1) SELECT * FROM messages WHERE match_id = ? ORDER BY created_at  ← 1 RTT
--   2) 客户端 distinct sender_id → SELECT * FROM profiles WHERE user_id IN (...)
--      （loadProfiles）                                              ← 1 RTT
-- 国内 → Supabase Ohio 单 RTT ~170ms，进聊天就要等 350ms+ 才能出第一行消息。
--
-- 新做法：服务端一次 SQL JOIN 直接把 sender_name / sender_avatar 一起返回，
-- 一次 RTT 拿完所有数据。
--
-- 安全：用 SECURITY DEFINER + 内嵌 EXISTS 鉴权，
--       只有当前 auth.uid() 是该 match 的两人之一，才能拿到这串消息。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_load_messages(p_match_id uuid)
RETURNS TABLE (
  id          uuid,
  match_id    uuid,
  sender_id   uuid,
  sender_name text,
  sender_avatar text,
  body        text,
  created_at  timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    m.id,
    m.match_id,
    m.sender_id,
    p.user_name  AS sender_name,
    p.avatar_url AS sender_avatar,
    m.body,
    m.created_at
  FROM public.messages m
  LEFT JOIN public.profiles p ON p.user_id = m.sender_id
  WHERE m.match_id = p_match_id
    AND EXISTS (
      SELECT 1 FROM public.matches mt
      WHERE mt.id = p_match_id
        AND (mt.user_a = auth.uid() OR mt.user_b = auth.uid())
    )
  ORDER BY m.created_at ASC;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_load_messages(uuid) TO authenticated;

-- 让 PostgREST 立刻看到新函数，避免要等几分钟才能 RPC 调用
NOTIFY pgrst, 'reload schema';
