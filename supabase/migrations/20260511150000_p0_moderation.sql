-- ============================================================
-- 上线前 P0：内容审核 / 反滥用 / 应用内账号删除
--   1. 内容长度 CHECK 约束（防止超长内容/刷库）
--   2. user_blocks  屏蔽关系
--   3. reports      用户举报
--   4. storage bucket 文件大小 / mime 限制
--   5. rpc_delete_my_account  应用内账号删除（业务侧）
--
-- 可重复执行（IF NOT EXISTS / DO 块包裹）
-- ============================================================

-- -------------------- 1. 内容长度 CHECK 约束 --------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'messages_body_length_chk') THEN
    ALTER TABLE public.messages
      ADD CONSTRAINT messages_body_length_chk CHECK (char_length(body) <= 1000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'posts_body_length_chk') THEN
    ALTER TABLE public.posts
      ADD CONSTRAINT posts_body_length_chk CHECK (char_length(body) <= 2000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'post_comments_body_length_chk') THEN
    ALTER TABLE public.post_comments
      ADD CONSTRAINT post_comments_body_length_chk CHECK (char_length(body) <= 500);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_user_name_length_chk') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_user_name_length_chk
      CHECK (user_name IS NULL OR char_length(user_name) <= 30);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_bio_length_chk') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_bio_length_chk
      CHECK (bio IS NULL OR char_length(bio) <= 200);
  END IF;
END $$;

-- -------------------- 2. user_blocks 屏蔽关系 --------------------
CREATE TABLE IF NOT EXISTS public.user_blocks (
  blocker     uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  blocked     uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker, blocked),
  CHECK (blocker <> blocked)
);
CREATE INDEX IF NOT EXISTS user_blocks_blocker_idx ON public.user_blocks (blocker);
CREATE INDEX IF NOT EXISTS user_blocks_blocked_idx ON public.user_blocks (blocked);
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_blocks_select_own" ON public.user_blocks;
CREATE POLICY "user_blocks_select_own" ON public.user_blocks FOR SELECT TO authenticated
  USING (auth.uid() = blocker);

DROP POLICY IF EXISTS "user_blocks_insert_own" ON public.user_blocks;
CREATE POLICY "user_blocks_insert_own" ON public.user_blocks FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = blocker);

DROP POLICY IF EXISTS "user_blocks_delete_own" ON public.user_blocks;
CREATE POLICY "user_blocks_delete_own" ON public.user_blocks FOR DELETE TO authenticated
  USING (auth.uid() = blocker);

-- -------------------- 3. reports 用户举报 --------------------
CREATE TABLE IF NOT EXISTS public.reports (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter     uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type  text        NOT NULL CHECK (target_type IN ('user','message','post','comment')),
  target_id    uuid        NOT NULL,
  reason       text        NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  status       text        NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewed','dismissed')),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reports_reporter_idx ON public.reports (reporter, created_at DESC);
CREATE INDEX IF NOT EXISTS reports_target_idx   ON public.reports (target_type, target_id);
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

-- 用户只能 insert 自己的举报；可以读自己提交过的（用于"已举报"状态显示）；不能 update/delete
DROP POLICY IF EXISTS "reports_insert_own" ON public.reports;
CREATE POLICY "reports_insert_own" ON public.reports FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = reporter);

DROP POLICY IF EXISTS "reports_select_own" ON public.reports;
CREATE POLICY "reports_select_own" ON public.reports FOR SELECT TO authenticated
  USING (auth.uid() = reporter);

-- -------------------- 4. storage bucket 限制 --------------------
-- avatars: 最大 5MB；只允许常见图片格式
UPDATE storage.buckets
SET file_size_limit = 5 * 1024 * 1024,
    allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp']
WHERE id = 'avatars';

-- post-images（如果还不存在则不动；否则同上限制）
UPDATE storage.buckets
SET file_size_limit = 8 * 1024 * 1024,
    allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp']
WHERE id = 'post-images';

-- -------------------- 5. 应用内账号删除 RPC --------------------
-- 业务侧的级联清理由 ON DELETE CASCADE 保证（matches/messages/checkins/saved_plans/post_*/profiles
-- 都已 REFERENCES auth.users(id) ON DELETE CASCADE）。
-- 但客户端用 anon JWT 不能直接 DELETE FROM auth.users —— 所以需要一个 SECURITY DEFINER 的 RPC，
-- 由数据库 owner 角色代为执行删除当前 auth.uid() 的账号。
--
-- 注意：
--   - 仅删 auth.users 这一行，业务表全部走 CASCADE
--   - 头像 / 动态图片在 storage 中的实体文件由调用方在 RPC 之前清理（Edge Function 用 service_role）
--     或者由后台 retention job 异步清理（公开 bucket 中残留 url 不再被引用，无安全风险）
CREATE OR REPLACE FUNCTION public.rpc_delete_my_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  -- 先显式删 user_blocks 中作为 blocked 的反向关系（user_blocks.blocker → CASCADE 已覆盖；
  -- 这里冗余确保跨 schema 的孤儿被清理）
  DELETE FROM public.user_blocks WHERE blocker = uid OR blocked = uid;
  DELETE FROM public.reports     WHERE reporter = uid;
  -- 关键：删 auth.users 触发整张图的 CASCADE
  DELETE FROM auth.users WHERE id = uid;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_delete_my_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_delete_my_account() TO authenticated;
