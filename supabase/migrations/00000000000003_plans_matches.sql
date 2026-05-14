-- ============================================================
-- 出游计划 · 打卡 · 匹配 · 聊天 建表 SQL
-- 在 Supabase SQL Editor 中执行
-- ============================================================

-- ---------- 收藏的出游计划 ----------
CREATE TABLE IF NOT EXISTS public.saved_plans (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title       text        NOT NULL DEFAULT '今日出游计划',
  plan_date   date        NOT NULL DEFAULT CURRENT_DATE,
  steps       jsonb       NOT NULL DEFAULT '[]',  -- 生成的文字步骤
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saved_plans_user_date_idx ON public.saved_plans (user_id, plan_date DESC);
ALTER TABLE public.saved_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "saved_plans_select_own" ON public.saved_plans;
CREATE POLICY "saved_plans_select_own" ON public.saved_plans FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "saved_plans_insert_own" ON public.saved_plans;
CREATE POLICY "saved_plans_insert_own" ON public.saved_plans FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "saved_plans_delete_own" ON public.saved_plans;
CREATE POLICY "saved_plans_delete_own" ON public.saved_plans FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ---------- 计划内的具体地点（高德 POI）----------
CREATE TABLE IF NOT EXISTS public.plan_locations (
  id          uuid             PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id     uuid             NOT NULL REFERENCES public.saved_plans(id) ON DELETE CASCADE,
  name        text             NOT NULL,
  address     text,
  lat         double precision NOT NULL,
  lng         double precision NOT NULL,
  sort_order  int              NOT NULL DEFAULT 0,
  amap_poi_id text
);
CREATE INDEX IF NOT EXISTS plan_locations_plan_idx ON public.plan_locations (plan_id);
ALTER TABLE public.plan_locations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "plan_locations_select_own" ON public.plan_locations;
CREATE POLICY "plan_locations_select_own" ON public.plan_locations FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.saved_plans sp WHERE sp.id = plan_id AND sp.user_id = auth.uid()));

DROP POLICY IF EXISTS "plan_locations_insert_own" ON public.plan_locations;
CREATE POLICY "plan_locations_insert_own" ON public.plan_locations FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.saved_plans sp WHERE sp.id = plan_id AND sp.user_id = auth.uid()));

DROP POLICY IF EXISTS "plan_locations_delete_own" ON public.plan_locations;
CREATE POLICY "plan_locations_delete_own" ON public.plan_locations FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.saved_plans sp WHERE sp.id = plan_id AND sp.user_id = auth.uid()));

-- ---------- 打卡记录 ----------
CREATE TABLE IF NOT EXISTS public.checkins (
  id                 uuid             PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid             NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_id            uuid             REFERENCES public.saved_plans(id) ON DELETE SET NULL,
  plan_location_id   uuid             REFERENCES public.plan_locations(id) ON DELETE SET NULL,
  place_name         text             NOT NULL,
  address            text,
  lat                double precision NOT NULL,
  lng                double precision NOT NULL,
  checkin_type       text             NOT NULL DEFAULT 'auto', -- 'planned'|'auto'|'manual'
  checked_at         timestamptz      NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS checkins_user_date_idx ON public.checkins (user_id, checked_at DESC);
ALTER TABLE public.checkins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "checkins_select_authenticated" ON public.checkins;
CREATE POLICY "checkins_select_authenticated" ON public.checkins FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "checkins_insert_own" ON public.checkins;
CREATE POLICY "checkins_insert_own" ON public.checkins FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "checkins_delete_own" ON public.checkins;
CREATE POLICY "checkins_delete_own" ON public.checkins FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ---------- 匹配记录 ----------
CREATE TABLE IF NOT EXISTS public.matches (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a      uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_b      uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  match_date  date        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_a, user_b, match_date)
);
CREATE INDEX IF NOT EXISTS matches_user_a_idx ON public.matches (user_a, match_date DESC);
CREATE INDEX IF NOT EXISTS matches_user_b_idx ON public.matches (user_b, match_date DESC);
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "matches_select_own" ON public.matches;
CREATE POLICY "matches_select_own" ON public.matches FOR SELECT TO authenticated
  USING (auth.uid() = user_a OR auth.uid() = user_b);

DROP POLICY IF EXISTS "matches_insert_own" ON public.matches;
CREATE POLICY "matches_insert_own" ON public.matches FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_a OR auth.uid() = user_b);

-- upsert 冲突时会走 UPDATE，需要相应 policy；这里允许双方更新自己参与的匹配
DROP POLICY IF EXISTS "matches_update_own" ON public.matches;
CREATE POLICY "matches_update_own" ON public.matches FOR UPDATE TO authenticated
  USING (auth.uid() = user_a OR auth.uid() = user_b)
  WITH CHECK (auth.uid() = user_a OR auth.uid() = user_b);

-- ---------- 聊天消息 ----------
CREATE TABLE IF NOT EXISTS public.messages (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id    uuid        NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  sender_id   uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body        text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_match_idx ON public.messages (match_id, created_at ASC);
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "messages_select_own" ON public.messages;
CREATE POLICY "messages_select_own" ON public.messages FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.matches m
    WHERE m.id = match_id AND (m.user_a = auth.uid() OR m.user_b = auth.uid())
  ));

DROP POLICY IF EXISTS "messages_insert_own" ON public.messages;
CREATE POLICY "messages_insert_own" ON public.messages FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id AND
    EXISTS (
      SELECT 1 FROM public.matches m
      WHERE m.id = match_id AND (m.user_a = auth.uid() OR m.user_b = auth.uid())
    )
  );

-- ---------- Realtime 开启（messages 实时推送）----------
ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
