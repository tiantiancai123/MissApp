// supabase/functions/delete-account/index.ts
//
// 应用内账号删除（Apple App Store 5.1.1(v) 强制要求）。
//
// 流程：
//   1) 校验 Authorization 里的用户 JWT，拿到 user_id（确保不会被代删别人）
//   2) 用 service_role 删 storage 中该用户的头像 + 动态图片
//   3) 调 RPC public.rpc_delete_my_account()（SECURITY DEFINER）：
//      它会删 user_blocks / reports 残留 + 触发 auth.users 的 ON DELETE CASCADE
//      把业务表（matches/messages/checkins/saved_plans/post_*/profiles）一并清掉
//
// 部署：
//   supabase functions deploy delete-account
//   （SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY 是 Supabase 自动注入的，无需自己设置）
//
// 客户端调用：
//   const { error } = await supabase.functions.invoke('delete-account');

// @ts-expect-error - Deno 远端模块在 TypeScript 编辑器中不解析；运行时由 Edge runtime 提供
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
  const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!SUPABASE_URL || !SERVICE_ROLE) {
    return jsonResponse({ error: '服务未配置（缺 SUPABASE_URL / SERVICE_ROLE_KEY）' }, 503);
  }

  const auth = req.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return jsonResponse({ error: '未登录' }, 401);

  // 用用户的 access_token 反查 user，确认调用者身份
  const userClient = createClient(SUPABASE_URL, SERVICE_ROLE, {
    global: { headers: { Authorization: auth } },
  });
  const { data: userRes, error: userErr } = await userClient.auth.getUser();
  const user = userRes?.user;
  if (userErr || !user) return jsonResponse({ error: '会话已失效，请重新登录' }, 401);

  const uid = user.id;

  // 用 service_role 进入「删数据」流程
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  // 1) Storage 文件清理：avatars / post-images 都按 `<uid>/...` 前缀组织
  for (const bucket of ['avatars', 'post-images']) {
    try {
      const { data: list } = await admin.storage.from(bucket).list(uid, { limit: 1000 });
      const paths = (list || []).map((f: { name: string }) => `${uid}/${f.name}`);
      // post-images 还有 `${uid}/${postId}/${i}.ext` 这一层，递归一次
      if (bucket === 'post-images') {
        for (const f of list || []) {
          // f 可能是 "目录"（无 metadata）或文件
          const name = (f as { name: string }).name;
          const isFolder = !((f as { metadata?: unknown }).metadata);
          if (isFolder) {
            const sub = await admin.storage.from(bucket).list(`${uid}/${name}`, { limit: 1000 });
            for (const g of sub.data || []) {
              paths.push(`${uid}/${name}/${(g as { name: string }).name}`);
            }
          }
        }
      }
      if (paths.length) {
        await admin.storage.from(bucket).remove(paths).catch(() => {});
      }
    } catch {
      // 单个 bucket 失败不阻塞主删除流程；残余文件不再被引用，公开 url 也无意义
    }
  }

  // 2) RPC 走 SECURITY DEFINER，把业务表 + auth.users 一次性清干净
  //    rpc_delete_my_account 内部用 auth.uid() 判断，所以这里要带用户 token 调
  const { error: rpcErr } = await userClient.rpc('rpc_delete_my_account');
  if (rpcErr) {
    return jsonResponse({ error: `账号删除失败：${rpcErr.message}` }, 500);
  }

  return jsonResponse({ ok: true });
});
