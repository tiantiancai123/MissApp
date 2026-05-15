import { Platform } from 'react-native';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as FileSystem from 'expo-file-system';
import { decode } from 'base64-arraybuffer';
import { loadBlockersOfMe } from './moderationApi';
import type { Profile } from './profileApi';

export const POST_IMAGES_BUCKET = 'post-images';

/**
 * 朋友圈动态的可见性：
 *   - 'public'  广场（全站）可见 + 个人主页可见
 *   - 'profile' 仅个人主页可见（不出现在广场 feed 里）
 *   - 'private' 仅自己可见
 */
export type PostVisibility = 'public' | 'profile' | 'private';

export type EnrichedPost = {
  id: string;
  author_id: string;
  author_name: string | null;
  /** 从 profiles 表带出；Feed 卡片「点头像→个人主页」可秒显 */
  author_avatar_url: string | null;
  author_bio: string | null;
  /** 与 Profile.visibility 对齐，用于快照首帧避免闪错隐身提示 */
  author_visibility: Profile['visibility'];
  body: string;
  created_at: string;
  visibility: PostVisibility;
  imageUrls: string[];
  likeCount: number;
  likedByMe: boolean;
  comments: {
    id: string;
    user_id: string;
    author_name: string | null;
    body: string;
    created_at: string;
  }[];
};

function publicUrl(supabase: SupabaseClient, storagePath: string): string {
  const { data } = supabase.storage.from(POST_IMAGES_BUCKET).getPublicUrl(storagePath);
  return data.publicUrl;
}

type AuthorFields = {
  user_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  visibility: Profile['visibility'];
};

function authorPageMap(rows: { id: string; user_name: string | null; avatar_url?: string | null; bio?: string | null; visibility?: string | null }[] | null): Record<string, AuthorFields> {
  const m: Record<string, AuthorFields> = {};
  for (const r of rows || []) {
    m[r.id] = {
      user_name: r.user_name,
      avatar_url: r.avatar_url ?? null,
      bio: r.bio ?? null,
      visibility: r.visibility === 'hidden' ? 'hidden' : 'public',
    };
  }
  return m;
}

function profileMap(rows: { id: string; user_name: string | null }[] | null): Record<string, string | null> {
  const m: Record<string, string | null> = {};
  for (const r of rows || []) m[r.id] = r.user_name;
  return m;
}

export async function loadEnrichedPosts(
  supabase: SupabaseClient,
  currentUserId: string,
  mode: 'feed' | 'mine' | 'user',
  targetUserId?: string,
): Promise<{ posts: EnrichedPost[]; error: Error | null }> {
  let q = supabase
    .from('posts')
    .select('id, author_id, body, visibility, created_at')
    .order('created_at', { ascending: false })
    .limit(80);

  // 可见性过滤：
  //   - mode='mine'：自己的所有动态都看得到（含 private）
  //   - mode='feed'：广场只看 public
  //   - mode='user'：访问别人主页时看得到 public + profile（看不到 private）
  if (mode === 'mine') {
    q = q.eq('author_id', currentUserId);
  } else if (mode === 'user' && targetUserId) {
    if (targetUserId === currentUserId) {
      q = q.eq('author_id', targetUserId);
    } else {
      q = q.eq('author_id', targetUserId).in('visibility', ['public', 'profile']);
    }
  } else {
    q = q.eq('visibility', 'public');
  }

  const [postsRes, blocksRes, blockersOfMe] = await Promise.all([
    q,
    supabase.from('user_blocks').select('blocked').eq('blocker', currentUserId),
    loadBlockersOfMe(supabase, currentUserId),
  ]);
  const { data: postsRaw, error: pe } = postsRes;
  if (pe) return { posts: [], error: pe };
  if (!postsRaw?.length) return { posts: [], error: null };

  // 客户端过滤：屏蔽的用户的动态全部不展示（mine 模式不过滤——是自己）
  const blockedSet = new Set<string>(
    (blocksRes.data || []).map((r: { blocked: string }) => r.blocked),
  );
  const blockedEitherWay = new Set([...blockedSet, ...blockersOfMe]);
  const posts = mode === 'mine'
    ? postsRaw
    : postsRaw.filter((p) => !blockedEitherWay.has(p.author_id));
  if (!posts.length) return { posts: [], error: null };

  const postIds = posts.map((p) => p.id);
  const authorIds = [...new Set(posts.map((p) => p.author_id))];

  const [imgRes, likesRes, commentsRes, profRes] = await Promise.all([
    supabase.from('post_images').select('post_id, storage_path, sort_order').in('post_id', postIds),
    supabase.from('post_likes').select('post_id, user_id').in('post_id', postIds),
    supabase.from('post_comments').select('id, post_id, user_id, body, created_at').in('post_id', postIds).order('created_at', { ascending: true }),
    supabase.from('profiles').select('id, user_name, avatar_url, bio, visibility').in('id', authorIds),
  ]);

  if (imgRes.error) return { posts: [], error: imgRes.error };
  if (likesRes.error) return { posts: [], error: likesRes.error };
  if (commentsRes.error) return { posts: [], error: commentsRes.error };
  if (profRes.error) return { posts: [], error: profRes.error };

  const authors = authorPageMap(profRes.data);
  const commentUserIds = [...new Set((commentsRes.data || []).map((c) => c.user_id))];
  let commentProfiles: Record<string, string | null> = {};
  if (commentUserIds.length) {
    const { data: cp, error: cperr } = await supabase.from('profiles').select('id, user_name').in('id', commentUserIds);
    if (cperr) return { posts: [], error: cperr };
    commentProfiles = profileMap(cp);
  }

  const imagesByPost = new Map<string, { storage_path: string; sort_order: number }[]>();
  for (const row of imgRes.data || []) {
    const list = imagesByPost.get(row.post_id) || [];
    list.push({ storage_path: row.storage_path, sort_order: row.sort_order });
    imagesByPost.set(row.post_id, list);
  }
  for (const [, list] of imagesByPost) list.sort((a, b) => a.sort_order - b.sort_order);

  const likesByPost = new Map<string, string[]>();
  for (const row of likesRes.data || []) {
    const list = likesByPost.get(row.post_id) || [];
    list.push(row.user_id);
    likesByPost.set(row.post_id, list);
  }

  const commentsByPost = new Map<string, EnrichedPost['comments']>();
  for (const row of commentsRes.data || []) {
    const list = commentsByPost.get(row.post_id) || [];
    list.push({
      id: row.id,
      user_id: row.user_id,
      author_name: commentProfiles[row.user_id] ?? null,
      body: row.body,
      created_at: row.created_at,
    });
    commentsByPost.set(row.post_id, list);
  }

  const enriched: EnrichedPost[] = posts.map((p) => {
    const imgs = imagesByPost.get(p.id) || [];
    const likes = likesByPost.get(p.id) || [];
    const ap = authors[p.author_id];
    return {
      id: p.id,
      author_id: p.author_id,
      author_name: ap?.user_name ?? null,
      author_avatar_url: ap?.avatar_url ?? null,
      author_bio: ap?.bio ?? null,
      author_visibility: ap?.visibility ?? 'public',
      body: p.body,
      created_at: p.created_at,
      visibility: (p.visibility as PostVisibility) || 'public',
      imageUrls: imgs.map((i) => publicUrl(supabase, i.storage_path)),
      likeCount: likes.length,
      likedByMe: likes.includes(currentUserId),
      comments: commentsByPost.get(p.id) || [],
    };
  });

  return { posts: enriched, error: null };
}

export async function toggleLike(
  supabase: SupabaseClient,
  postId: string,
  userId: string,
  currentlyLiked: boolean,
): Promise<{ error: Error | null }> {
  if (currentlyLiked) {
    const { error } = await supabase.from('post_likes').delete().eq('post_id', postId).eq('user_id', userId);
    return { error: error as Error | null };
  }
  const { error } = await supabase.from('post_likes').insert({ post_id: postId, user_id: userId });
  return { error: error as Error | null };
}

export async function addComment(
  supabase: SupabaseClient,
  postId: string,
  userId: string,
  body: string,
): Promise<{ error: Error | null }> {
  const t = body.trim();
  if (!t) return { error: new Error('评论不能为空') };
  const { error } = await supabase.from('post_comments').insert({ post_id: postId, user_id: userId, body: t });
  return { error: error as Error | null };
}

export async function deleteComment(
  supabase: SupabaseClient,
  commentId: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('post_comments').delete().eq('id', commentId);
  return { error: error as Error | null };
}

export async function deletePost(
  supabase: SupabaseClient,
  postId: string,
  authorId: string,
): Promise<{ error: Error | null }> {
  const { data: imgs } = await supabase
    .from('post_images')
    .select('storage_path')
    .eq('post_id', postId);

  if (imgs?.length) {
    const paths = imgs.map((i) => i.storage_path);
    await supabase.storage.from(POST_IMAGES_BUCKET).remove(paths);
  }

  const { error } = await supabase.from('posts').delete().eq('id', postId).eq('author_id', authorId);
  return { error: error as Error | null };
}

function extFromUri(uri: string): string {
  const clean = uri.split('?')[0] || '';
  const m = clean.match(/\.(\w+)$/);
  if (!m) return 'jpg';
  const e = m[1].toLowerCase();
  if (e === 'jpeg') return 'jpg';
  return e;
}

async function readFileForUpload(
  uri: string,
  ext: string,
): Promise<{ body: ArrayBuffer | Blob; contentType: string }> {
  const contentType = `image/${ext === 'jpg' ? 'jpeg' : ext}`;

  if (Platform.OS === 'web') {
    const res = await fetch(uri);
    const blob = await res.blob();
    return { body: blob, contentType: blob.type || contentType };
  }

  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return { body: decode(base64), contentType };
}

export async function createPostWithImages(
  supabase: SupabaseClient,
  authorId: string,
  body: string,
  imageUris: string[],
  visibility: PostVisibility = 'public',
): Promise<{ error: Error | null }> {
  const text = body.trim();
  if (!text && imageUris.length === 0) return { error: new Error('请填写文字或添加至少一张图片') };

  const { data: post, error: insErr } = await supabase
    .from('posts')
    .insert({ author_id: authorId, body: text, visibility })
    .select('id')
    .single();
  if (insErr || !post) return { error: insErr || new Error('发布失败') };

  const postId = post.id as string;

  for (let i = 0; i < imageUris.length; i++) {
    const uri = imageUris[i];
    const ext = extFromUri(uri);
    const path = `${authorId}/${postId}/${i}.${ext}`;

    const { body: fileBody, contentType } = await readFileForUpload(uri, ext);

    const { error: upErr } = await supabase.storage.from(POST_IMAGES_BUCKET).upload(path, fileBody, {
      contentType,
      upsert: false,
    });
    if (upErr) {
      await supabase.from('posts').delete().eq('id', postId);
      return { error: upErr };
    }
    const { error: imgRowErr } = await supabase.from('post_images').insert({
      post_id: postId,
      storage_path: path,
      sort_order: i,
    });
    if (imgRowErr) return { error: imgRowErr };
  }

  return { error: null };
}
