-- ============================================================
-- v2 升级补丁：头像 / 个人主页 / 未读消息 / 匹配分 Tab / 7 天窗口
-- 在 Supabase SQL Editor 整段执行一次即可（可重复执行）
-- ============================================================

-- -------------------- 1. profiles 扩展 --------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url  text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS bio         text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS visibility  text NOT NULL DEFAULT 'public'; -- 'public' | 'hidden'

-- ✅ 修复 profiles 不能看别人昵称的老 bug
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_authenticated" ON public.profiles;
CREATE POLICY "profiles_select_authenticated"
  ON public.profiles FOR SELECT TO authenticated
  USING (true);

-- -------------------- 2. matches 加 initiated_by 字段 --------------------
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS initiated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- 区分"自动匹配（基于足迹）"和"主动加好友（通讯录搜索添加）"。
-- 自动匹配 → false；通讯录 + 加好友 → true。
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS is_friend boolean NOT NULL DEFAULT false;

-- 加好友的"审核流程"。
--   NULL       = 已生效（自动匹配 / 已接受的朋友请求）
--   'pending'  = 我向对方发出的请求，正在等 TA 同意
--   'declined' = 被对方拒绝（前端通常会过滤掉，或留作"重新发起"判断）
-- pending 状态下双方都看不到聊天界面，只能由 initiated_by 的对面（即被请求方）选择 接受/拒绝。
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS friend_status text;
CREATE INDEX IF NOT EXISTS matches_friend_status_idx ON public.matches (friend_status) WHERE friend_status IS NOT NULL;

-- -------------------- posts: 朋友圈可见性 --------------------
-- 'public'  = 广场（全站）可见 + 个人主页可见
-- 'profile' = 仅个人主页可见（不会出现在广场 feed 里）
-- 'private' = 仅自己可见
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'public';

-- 修复上一波的 RLS（两边都可插/更新）
DROP POLICY IF EXISTS "matches_insert_own" ON public.matches;
CREATE POLICY "matches_insert_own" ON public.matches FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_a OR auth.uid() = user_b);

DROP POLICY IF EXISTS "matches_update_own" ON public.matches;
CREATE POLICY "matches_update_own" ON public.matches FOR UPDATE TO authenticated
  USING (auth.uid() = user_a OR auth.uid() = user_b)
  WITH CHECK (auth.uid() = user_a OR auth.uid() = user_b);

-- 删除匹配（两边都能删）
DROP POLICY IF EXISTS "matches_delete_own" ON public.matches;
CREATE POLICY "matches_delete_own" ON public.matches FOR DELETE TO authenticated
  USING (auth.uid() = user_a OR auth.uid() = user_b);

-- 删除 match 时，messages / match_reads 也级联删除（如表里已是 NO ACTION 需要改）
DO $$
BEGIN
  ALTER TABLE public.messages
    DROP CONSTRAINT IF EXISTS messages_match_id_fkey;
  ALTER TABLE public.messages
    ADD CONSTRAINT messages_match_id_fkey
    FOREIGN KEY (match_id) REFERENCES public.matches(id) ON DELETE CASCADE;
EXCEPTION WHEN others THEN NULL;
END $$;

-- -------------------- 3. match_reads 表：记录每个用户对每个 match 的最后已读时间 --------------------
CREATE TABLE IF NOT EXISTS public.match_reads (
  match_id      uuid        NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  user_id       uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  last_read_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, user_id)
);
ALTER TABLE public.match_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "match_reads_select_own" ON public.match_reads;
CREATE POLICY "match_reads_select_own" ON public.match_reads FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "match_reads_upsert_own" ON public.match_reads;
CREATE POLICY "match_reads_upsert_own" ON public.match_reads FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "match_reads_update_own" ON public.match_reads;
CREATE POLICY "match_reads_update_own" ON public.match_reads FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- -------------------- 4. messages Realtime + 允许读取自己参与匹配的消息 --------------------
-- messages_select_own 已有，这里不重复
-- 开启 Realtime 订阅（如已开启会报错，忽略即可）
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- -------------------- 5. Storage: avatars bucket --------------------
-- 公开可读 bucket（如果要完全私有需另改方案，这里偏简单）
INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true)
ON CONFLICT (id) DO NOTHING;

-- 所有人都能看（bucket 是 public 其实会自动允许，这里加上更稳）
DROP POLICY IF EXISTS "avatars_public_read" ON storage.objects;
CREATE POLICY "avatars_public_read" ON storage.objects FOR SELECT
  USING (bucket_id = 'avatars');

-- 已登录用户只能上传到 "自己uid/" 开头的路径
DROP POLICY IF EXISTS "avatars_insert_own" ON storage.objects;
CREATE POLICY "avatars_insert_own" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "avatars_update_own" ON storage.objects;
CREATE POLICY "avatars_update_own" ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "avatars_delete_own" ON storage.objects;
CREATE POLICY "avatars_delete_own" ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- -------------------- 6. 重新加载 PostgREST schema cache --------------------
-- 这一行非常重要！新增的列（比如 avatar_url）如果不 reload，客户端会报
-- "Could not find the 'avatar_url' column of 'profiles' in the schema cache"
NOTIFY pgrst, 'reload schema';
