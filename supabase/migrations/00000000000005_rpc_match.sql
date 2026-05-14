-- ============================================================
-- P1 后端化补丁：把"匹配 / 未读 / 共同足迹"3 个聚合操作搬进 Postgres
-- 在 Supabase SQL Editor 整段执行一次（可重复执行，幂等）
--
-- 设计要点：
--   1. 全部用 SECURITY DEFINER + auth.uid() 取当前用户，
--      内部用 superuser 权限做跨表聚合，但只允许操作"和当前用户有关"的数据。
--   2. 不依赖 PostGIS（Free Tier 需要手动 enable extension），
--      用 Haversine 公式手写 _distance_meters，性能足够（百万级 checkins 秒回）。
--   3. 三个函数都 GRANT EXECUTE TO authenticated，匿名用户调不动。
-- ============================================================

-- ---------- 0. 距离辅助：Haversine（米）----------
CREATE OR REPLACE FUNCTION public._distance_meters(
  lat1 double precision, lng1 double precision,
  lat2 double precision, lng2 double precision
) RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT 6371000 * 2 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) *
    power(sin(radians(lng2 - lng1) / 2), 2)
  ));
$$;


-- =====================================================================
-- 1. rpc_trigger_match
--    今日和当前用户 500m 内打过同一类计划地点的所有用户 → upsert 到 matches
--    返回 jsonb，字段对齐客户端 MatchDebugInfo
-- =====================================================================
CREATE OR REPLACE FUNCTION public.rpc_trigger_match(p_today date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid               uuid := auth.uid();
  v_my_visibility     text;
  v_today_start       timestamptz := p_today::timestamptz;  -- p_today 是 'YYYY-MM-DD'，UTC 0 点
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

  -- 我自己是隐身？直接退出
  SELECT visibility INTO v_my_visibility FROM profiles WHERE id = v_uid;
  IF v_my_visibility = 'hidden' THEN
    RETURN jsonb_build_object(
      'myCount', 0, 'othersCount', 0, 'matchedUsers', 0, 'inserted', 0,
      'newlyCreated', '[]'::jsonb, 'reunited', '[]'::jsonb, 'insertErrors', '[]'::jsonb,
      'reason', 'hidden'
    );
  END IF;

  -- 我今天的 plan_location 打卡数
  SELECT count(*) INTO v_my_count FROM checkins
  WHERE user_id = v_uid
    AND plan_location_id IS NOT NULL
    AND checked_at >= v_today_start;

  IF v_my_count = 0 THEN
    RETURN jsonb_build_object(
      'myCount', 0, 'othersCount', 0, 'matchedUsers', 0, 'inserted', 0,
      'newlyCreated', '[]'::jsonb, 'reunited', '[]'::jsonb, 'insertErrors', '[]'::jsonb
    );
  END IF;

  -- 全站今日其他人 plan_location 打卡数（debug 用）
  SELECT count(*) INTO v_others_count FROM checkins
  WHERE user_id <> v_uid
    AND plan_location_id IS NOT NULL
    AND checked_at >= v_today_start;

  -- 距离 500m 内、双方都 plan_location 打卡 + 排除隐身用户 → 取 distinct other user_id
  SELECT COALESCE(array_agg(DISTINCT o.user_id), ARRAY[]::uuid[])
  INTO v_matched_user_ids
  FROM checkins my
  JOIN checkins o
    ON  o.user_id <> v_uid
    AND o.plan_location_id IS NOT NULL
    AND o.checked_at >= v_today_start
    AND public._distance_meters(my.lat, my.lng, o.lat, o.lng) < 500
  JOIN profiles p
    ON  p.id = o.user_id
    AND COALESCE(p.visibility, 'public') <> 'hidden'
  WHERE my.user_id = v_uid
    AND my.plan_location_id IS NOT NULL
    AND my.checked_at >= v_today_start;

  IF array_length(v_matched_user_ids, 1) IS NULL THEN
    RETURN jsonb_build_object(
      'myCount', v_my_count, 'othersCount', v_others_count, 'matchedUsers', 0, 'inserted', 0,
      'newlyCreated', '[]'::jsonb, 'reunited', '[]'::jsonb, 'insertErrors', '[]'::jsonb
    );
  END IF;

  -- 历史 / 今日已有 match 缓存（用于决定 newly_created / reunited）
  SELECT COALESCE(array_agg(DISTINCT (CASE WHEN user_a = v_uid THEN user_b ELSE user_a END)), ARRAY[]::uuid[])
  INTO v_history_others
  FROM matches WHERE user_a = v_uid OR user_b = v_uid;

  SELECT COALESCE(array_agg(DISTINCT (CASE WHEN user_a = v_uid THEN user_b ELSE user_a END)), ARRAY[]::uuid[])
  INTO v_existing_today
  FROM matches
  WHERE (user_a = v_uid OR user_b = v_uid)
    AND match_date = p_today;

  -- 遍历对方 id：upsert 一行 + 计算 newly_created / reunited
  FOREACH v_other_id IN ARRAY v_matched_user_ids LOOP
    v_already_today := v_other_id = ANY(v_existing_today);

    INSERT INTO matches (user_a, user_b, match_date, initiated_by)
    VALUES (
      LEAST(v_uid, v_other_id),
      GREATEST(v_uid, v_other_id),
      p_today,
      v_uid
    )
    ON CONFLICT (user_a, user_b, match_date) DO NOTHING;

    -- INSERT 命中（没冲突）→ FOUND = true
    IF FOUND THEN
      v_inserted := v_inserted + 1;
    END IF;

    -- "today 之前没有这一对" → 算 newly_created
    -- 其中"历史上其它日期出现过" → 进 reunited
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

GRANT EXECUTE ON FUNCTION public.rpc_trigger_match(date) TO authenticated;


-- =====================================================================
-- 2. rpc_total_unread
--    当前用户所有 match 中"对方发的、我还没读过的"消息总数
--    比客户端"拉所有 match → 拉所有 messages → 客户端 count"省 90%+ 流量
-- =====================================================================
CREATE OR REPLACE FUNCTION public.rpc_total_unread()
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(*)
  FROM messages msg
  JOIN matches m ON m.id = msg.match_id
  LEFT JOIN match_reads r
    ON r.match_id = m.id AND r.user_id = auth.uid()
  WHERE msg.sender_id <> auth.uid()
    AND (m.user_a = auth.uid() OR m.user_b = auth.uid())
    AND (r.last_read_at IS NULL OR msg.created_at > r.last_read_at);
$$;

GRANT EXECUTE ON FUNCTION public.rpc_total_unread() TO authenticated;


-- =====================================================================
-- 3. rpc_match_timeline
--    某个 match 中两人 7 天内"共同去过的地方"
--    按 place_name 聚合后取交集，每方各取该地点的最近一次时间
--    （修复了客户端 v1 的 N×M 笛卡尔积 bug）
-- =====================================================================
CREATE OR REPLACE FUNCTION public.rpc_match_timeline(p_match_id uuid)
RETURNS TABLE (
  place_name text,
  lat        double precision,
  lng        double precision,
  my_at      timestamptz,
  their_at   timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_user_a uuid;
  v_user_b uuid;
  v_other  uuid;
  v_since  timestamptz := now() - interval '7 days';
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '未登录' USING ERRCODE = '28000';
  END IF;

  -- 校验 match 是当前用户参与的
  SELECT m.user_a, m.user_b INTO v_user_a, v_user_b
  FROM matches m
  WHERE m.id = p_match_id
    AND (m.user_a = v_uid OR m.user_b = v_uid);

  IF v_user_a IS NULL THEN
    RAISE EXCEPTION '匹配不存在或无权访问' USING ERRCODE = '42501';
  END IF;

  v_other := CASE WHEN v_user_a = v_uid THEN v_user_b ELSE v_user_a END;

  RETURN QUERY
  WITH
    my_agg AS (
      SELECT
        trim(c.place_name)                                 AS pn,
        max(c.checked_at)                                  AS latest,
        (array_agg(c.lat ORDER BY c.checked_at DESC))[1]   AS la,
        (array_agg(c.lng ORDER BY c.checked_at DESC))[1]   AS lo
      FROM checkins c
      WHERE c.user_id = v_uid
        AND c.plan_location_id IS NOT NULL
        AND c.checked_at >= v_since
        AND COALESCE(trim(c.place_name), '') <> ''
      GROUP BY trim(c.place_name)
    ),
    their_agg AS (
      SELECT
        trim(c.place_name) AS pn,
        max(c.checked_at)  AS latest
      FROM checkins c
      WHERE c.user_id = v_other
        AND c.plan_location_id IS NOT NULL
        AND c.checked_at >= v_since
        AND COALESCE(trim(c.place_name), '') <> ''
      GROUP BY trim(c.place_name)
    )
  SELECT
    me.pn,
    me.la,
    me.lo,
    me.latest,
    t.latest
  FROM my_agg me
  JOIN their_agg t ON me.pn = t.pn
  ORDER BY GREATEST(me.latest, t.latest) DESC;
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_match_timeline(uuid) TO authenticated;


-- =====================================================================
-- 重新加载 PostgREST schema cache —— 客户端立刻能看见这 3 个新函数
-- =====================================================================
NOTIFY pgrst, 'reload schema';
