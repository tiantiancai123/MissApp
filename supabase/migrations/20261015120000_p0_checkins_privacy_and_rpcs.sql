-- ============================================================
-- P0/P1 安全与性能补丁（幂等，可重复执行）
--
--   1. checkins SELECT 策略收紧为「只能读自己的」——此前 USING (true) 让任意登录用户
--      都能拉全站所有人的打卡经纬度与时间（含隐身用户）。
--   2. rpc_user_recent_places：个人主页「近 7 天足迹」改走 SECURITY DEFINER RPC，
--      在服务端做 visibility / 屏蔽过滤，**只返回 place_name + 时间，不返回坐标**。
--   3. rpc_trigger_match：新增 p_day_start（带时区的"本地今日 0 点"），
--      避免 'YYYY-MM-DD'::timestamptz 被解释成 UTC 0 点导致国内用户 00:00–08:00 匹配错日。
--   4. rpc_match_overview：一次返回每个 match 的最后一条消息 + 未读数，
--      替代客户端"把所有 match 的全部 messages 拉下来再数"的做法。
--   5. rpc_distinct_places_since：本月去过的不同地点数（服务端按 ~500m 网格去重），
--      替代客户端下载整月 checkins 再做 O(n²) 去重。
-- ============================================================

-- -------------------- 1. checkins：只能读自己的 --------------------
DROP POLICY IF EXISTS "checkins_select_authenticated" ON public.checkins;
DROP POLICY IF EXISTS "checkins_select_own" ON public.checkins;
CREATE POLICY "checkins_select_own" ON public.checkins
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- -------------------- 2. rpc_user_recent_places --------------------
-- 返回目标用户近 p_days 天内「计划地点」打卡的地点名与时间（不含坐标）。
-- 规则：
--   - 未登录 → 拒绝
--   - 看自己 → 直接返回
--   - 看别人 → 对方隐身 / 任一方拉黑了另一方 → 返回空集
CREATE OR REPLACE FUNCTION public.rpc_user_recent_places(
  p_user_id uuid,
  p_days    int DEFAULT 7,
  p_limit   int DEFAULT 20
)
RETURNS TABLE (place_name text, checked_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_since timestamptz := now() - make_interval(days => GREATEST(COALESCE(p_days, 7), 1));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '未登录' USING ERRCODE = '28000';
  END IF;

  IF p_user_id <> v_uid THEN
    -- 对方隐身 → 空
    IF EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.id = p_user_id AND COALESCE(p.visibility, 'public') = 'hidden'
    ) THEN
      RETURN;
    END IF;
    -- 任一方拉黑 → 空
    IF EXISTS (
      SELECT 1 FROM user_blocks b
      WHERE (b.blocker = v_uid AND b.blocked = p_user_id)
         OR (b.blocker = p_user_id AND b.blocked = v_uid)
    ) THEN
      RETURN;
    END IF;
  END IF;

  RETURN QUERY
  SELECT c.place_name, c.checked_at
  FROM checkins c
  WHERE c.user_id = p_user_id
    AND c.plan_location_id IS NOT NULL
    AND c.checked_at >= v_since
  ORDER BY c.checked_at DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_user_recent_places(uuid, int, int) FROM public;
GRANT EXECUTE ON FUNCTION public.rpc_user_recent_places(uuid, int, int) TO authenticated;

-- -------------------- 3. rpc_trigger_match：支持本地日起点 --------------------
-- 先删旧签名，避免 PostgREST 在两个同名函数间二义。
DROP FUNCTION IF EXISTS public.rpc_trigger_match(date);

CREATE OR REPLACE FUNCTION public.rpc_trigger_match(
  p_today     date,
  p_day_start timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid               uuid := auth.uid();
  v_my_visibility     text;
  -- 客户端传本地 0 点（带时区）；没传则退回旧行为（UTC 0 点）
  v_today_start       timestamptz := COALESCE(p_day_start, p_today::timestamptz);
  v_today_end         timestamptz;
  v_my_count          int := 0;
  v_others_count      int := 0;
  v_matched_user_ids  uuid[];
  v_other_id          uuid;
  v_history_others    uuid[];
  v_existing_today    uuid[];
  v_newly_created     uuid[] := ARRAY[]::uuid[];
  v_reunited          uuid[] := ARRAY[]::uuid[];
  v_inserted          int := 0;
  v_already_today     boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '未登录' USING ERRCODE = '28000';
  END IF;
  v_today_end := v_today_start + interval '1 day';

  SELECT visibility INTO v_my_visibility FROM profiles WHERE id = v_uid;
  IF v_my_visibility = 'hidden' THEN
    RETURN jsonb_build_object(
      'myCount', 0, 'othersCount', 0, 'matchedUsers', 0, 'inserted', 0,
      'newlyCreated', '[]'::jsonb, 'reunited', '[]'::jsonb, 'insertErrors', '[]'::jsonb,
      'reason', 'hidden'
    );
  END IF;

  SELECT count(*) INTO v_my_count FROM checkins
  WHERE user_id = v_uid
    AND plan_location_id IS NOT NULL
    AND checked_at >= v_today_start AND checked_at < v_today_end;

  IF v_my_count = 0 THEN
    RETURN jsonb_build_object(
      'myCount', 0, 'othersCount', 0, 'matchedUsers', 0, 'inserted', 0,
      'newlyCreated', '[]'::jsonb, 'reunited', '[]'::jsonb, 'insertErrors', '[]'::jsonb
    );
  END IF;

  SELECT count(*) INTO v_others_count FROM checkins
  WHERE user_id <> v_uid
    AND plan_location_id IS NOT NULL
    AND checked_at >= v_today_start AND checked_at < v_today_end;

  SELECT COALESCE(array_agg(DISTINCT o.user_id), ARRAY[]::uuid[])
  INTO v_matched_user_ids
  FROM checkins my
  JOIN checkins o
    ON  o.user_id <> v_uid
    AND o.plan_location_id IS NOT NULL
    AND o.checked_at >= v_today_start AND o.checked_at < v_today_end
    AND public._distance_meters(my.lat, my.lng, o.lat, o.lng) < 500
  JOIN profiles p
    ON  p.id = o.user_id
    AND COALESCE(p.visibility, 'public') <> 'hidden'
  WHERE my.user_id = v_uid
    AND my.plan_location_id IS NOT NULL
    AND my.checked_at >= v_today_start AND my.checked_at < v_today_end
    -- 任一方拉黑 → 不匹配
    AND NOT EXISTS (
      SELECT 1 FROM user_blocks b
      WHERE (b.blocker = v_uid AND b.blocked = o.user_id)
         OR (b.blocker = o.user_id AND b.blocked = v_uid)
    );

  IF array_length(v_matched_user_ids, 1) IS NULL THEN
    RETURN jsonb_build_object(
      'myCount', v_my_count, 'othersCount', v_others_count, 'matchedUsers', 0, 'inserted', 0,
      'newlyCreated', '[]'::jsonb, 'reunited', '[]'::jsonb, 'insertErrors', '[]'::jsonb
    );
  END IF;

  SELECT COALESCE(array_agg(DISTINCT (CASE WHEN user_a = v_uid THEN user_b ELSE user_a END)), ARRAY[]::uuid[])
  INTO v_history_others
  FROM matches WHERE user_a = v_uid OR user_b = v_uid;

  SELECT COALESCE(array_agg(DISTINCT (CASE WHEN user_a = v_uid THEN user_b ELSE user_a END)), ARRAY[]::uuid[])
  INTO v_existing_today
  FROM matches
  WHERE (user_a = v_uid OR user_b = v_uid)
    AND match_date = p_today;

  FOREACH v_other_id IN ARRAY v_matched_user_ids LOOP
    v_already_today := v_other_id = ANY(v_existing_today);

    INSERT INTO matches (user_a, user_b, match_date, initiated_by)
    VALUES (LEAST(v_uid, v_other_id), GREATEST(v_uid, v_other_id), p_today, v_uid)
    ON CONFLICT (user_a, user_b, match_date) DO NOTHING;

    IF FOUND THEN
      v_inserted := v_inserted + 1;
    END IF;

    IF NOT v_already_today THEN
      v_newly_created := v_newly_created || v_other_id;
      IF v_other_id = ANY(v_history_others) THEN
        v_reunited := v_reunited || v_other_id;
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'myCount',      v_my_count,
    'othersCount',  v_others_count,
    'matchedUsers', array_length(v_matched_user_ids, 1),
    'inserted',     v_inserted,
    'newlyCreated', to_jsonb(v_newly_created),
    'reunited',     to_jsonb(v_reunited),
    'insertErrors', '[]'::jsonb
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_trigger_match(date, timestamptz) FROM public;
GRANT EXECUTE ON FUNCTION public.rpc_trigger_match(date, timestamptz) TO authenticated;

-- -------------------- 4. rpc_match_overview --------------------
-- 当前用户每个 match 的「最后一条消息 + 未读数」，一次往返返回。
CREATE OR REPLACE FUNCTION public.rpc_match_overview()
RETURNS TABLE (
  match_id        uuid,
  last_body       text,
  last_sender_id  uuid,
  last_created_at timestamptz,
  unread          bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH my_matches AS (
    SELECT m.id
    FROM matches m
    WHERE m.user_a = auth.uid() OR m.user_b = auth.uid()
  ),
  last_msg AS (
    SELECT DISTINCT ON (msg.match_id)
      msg.match_id, msg.body, msg.sender_id, msg.created_at
    FROM messages msg
    JOIN my_matches mm ON mm.id = msg.match_id
    ORDER BY msg.match_id, msg.created_at DESC
  ),
  unread_cnt AS (
    SELECT msg.match_id, count(*) AS cnt
    FROM messages msg
    JOIN my_matches mm ON mm.id = msg.match_id
    LEFT JOIN match_reads r ON r.match_id = msg.match_id AND r.user_id = auth.uid()
    WHERE msg.sender_id <> auth.uid()
      AND (r.last_read_at IS NULL OR msg.created_at > r.last_read_at)
    GROUP BY msg.match_id
  )
  SELECT
    mm.id                      AS match_id,
    lm.body                    AS last_body,
    lm.sender_id               AS last_sender_id,
    lm.created_at              AS last_created_at,
    COALESCE(uc.cnt, 0)::bigint AS unread
  FROM my_matches mm
  LEFT JOIN last_msg   lm ON lm.match_id = mm.id
  LEFT JOIN unread_cnt uc ON uc.match_id = mm.id;
$$;

REVOKE ALL ON FUNCTION public.rpc_match_overview() FROM public;
GRANT EXECUTE ON FUNCTION public.rpc_match_overview() TO authenticated;

-- -------------------- 5. rpc_distinct_places_since --------------------
-- 当前用户自 p_since 以来去过的「不同地点」数。按约 500m 网格去重（lat 0.0045° ≈ 500m，
-- lng 按纬度余弦修正），O(n) 且不下载任何坐标到客户端。
CREATE OR REPLACE FUNCTION public.rpc_distinct_places_since(p_since timestamptz)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(*) FROM (
    SELECT DISTINCT
      floor(c.lat / 0.0045)::int AS gy,
      floor(c.lng / (0.0045 / GREATEST(cos(radians(c.lat)), 0.2)))::int AS gx
    FROM checkins c
    WHERE c.user_id = auth.uid()
      AND c.checked_at >= p_since
  ) g;
$$;

REVOKE ALL ON FUNCTION public.rpc_distinct_places_since(timestamptz) FROM public;
GRANT EXECUTE ON FUNCTION public.rpc_distinct_places_since(timestamptz) TO authenticated;

-- -------------------- 6. 刷新 PostgREST schema cache --------------------
NOTIFY pgrst, 'reload schema';
