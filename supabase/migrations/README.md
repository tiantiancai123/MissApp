# Supabase Migrations

数据库 schema 变更的"权威来源"。每个文件代表一次原子升级，文件名格式：

```
<YYYYMMDDhhmmss>_<short_name>.sql
```

时间戳必须递增。Supabase CLI 会按文件名升序执行未应用过的迁移。

## 工作流

### 加一条新迁移

```bash
# 1. 用当前时间戳生成新文件
touch "supabase/migrations/$(date +%Y%m%d%H%M%S)_add_xxx.sql"

# 2. 在文件里写 SQL（CREATE / ALTER / 之类）
#    建议写成幂等：CREATE TABLE IF NOT EXISTS、CREATE OR REPLACE FUNCTION 等

# 3. 推到云端（需要 supabase link 时填过 db password）
supabase db push
```

### 远端已经有 schema、本地 migrations 是空的怎么办

我们项目早期手动在 SQL Editor 跑过几个 SQL 文件（根目录的 `supabase_*.sql`），
此时本地 `migrations/` 还是空的。要把远端现状作为"基线"拉回本地：

```bash
# 一次性，仅在初始化迁移系统时跑
supabase db pull            # 把远端 schema 写进 supabase/migrations/<ts>_remote_schema.sql
git add supabase/migrations
git commit -m "chore: baseline migration from remote"
```

之后所有新变更走"加一条新迁移"流程，不再去 dashboard 手贴。

## 当前 migrations

- `20260430144354_rpc_match.sql`
  - `_distance_meters`：Haversine 距离辅助函数
  - `rpc_trigger_match`：今日匹配（替代客户端 O(N×M) 算法）
  - `rpc_total_unread`：未读总数（替代客户端 join+count）
  - `rpc_match_timeline`：共同足迹（替代客户端聚合）
- `20261015120000_p0_checkins_privacy_and_rpcs.sql`
  - `checkins` SELECT 策略收紧为只读自己的行（原 `USING (true)` 会泄露全站坐标）
  - `rpc_user_recent_places`：个人主页「近 7 天足迹」，SECURITY DEFINER，只回地名不回坐标，尊重隐身/拉黑
  - `rpc_trigger_match(p_today, p_day_start)`：新增本地时区日起点参数（旧单参签名已 DROP），匹配排除拉黑关系
  - `rpc_match_overview`：每个 match 的最后一条消息 + 未读数（替代客户端拉全量 messages）
  - `rpc_distinct_places_since`：本月去重地点数（服务端网格去重）

注意：根目录的 `supabase_rpc_match.sql` 是同一份 SQL 的"快速参考副本"。
**真正的权威源**是这里的 migrations 文件，以后改 SQL 请改这里。
