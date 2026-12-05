import { uploadImagePair } from "./uploadImagePair";
import { imageDeletionPaths } from "./imageVariants";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Profile } from "./profileApi";
import { mapWithConcurrency } from "./imageCompress";
import { assertPrivateImageStorage, protectedImageUri } from './protectedImages';

export const POST_IMAGES_BUCKET = "post-images";
/** 同时上传的图片数上限：9 张图并发全开在弱网下容易整体超时 */
const UPLOAD_CONCURRENCY = 3;

/**
 * 朋友圈动态的可见性：
 *   - 'public'  广场（全站）可见 + 个人主页可见
 *   - 'profile' 仅个人主页可见（不出现在广场 feed 里）
 *   - 'private' 仅自己可见
 */
export type PostVisibility = "public" | "profile" | "private";

export type EnrichedPost = {
  id: string;
  author_id: string;
  author_name: string | null;
  /** 从 profiles 表带出；Feed 卡片「点头像→个人主页」可秒显 */
  author_avatar_url: string | null;
  author_bio: string | null;
  /** 与 Profile.visibility 对齐，用于快照首帧避免闪错隐身提示 */
  author_visibility: Profile["visibility"];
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

export type FeedCursor = { created_at: string; id: string };
export const FEED_PAGE_SIZE = 20;
export async function loadEnrichedPosts(
  supabase: SupabaseClient,
  currentUserId: string,
  mode: "feed" | "mine" | "user",
  targetUserId?: string,
  before?: FeedCursor,
): Promise<{ posts: EnrichedPost[]; error: Error | null }> {
  void currentUserId; // Server derives identity from the authenticated session.
  const { data, error } = await supabase.rpc("rpc_footprints_page", {
    p_mode: mode,
    p_target: targetUserId || null,
    p_before: before?.created_at || null,
    p_before_id: before?.id || null,
    p_limit: FEED_PAGE_SIZE,
  });
  if (error) return { posts: [], error: error as Error };
  const rows = (data || []) as Array<EnrichedPost & { image_paths: string[] }>;
  return {
    posts: rows.map(({ image_paths, ...post }) => ({
      ...post,
      imageUrls: (image_paths || []).map(protectedImageUri),
    })),
    error: null,
  };
}

export async function toggleLike(
  supabase: SupabaseClient,
  postId: string,
  userId: string,
  currentlyLiked: boolean,
): Promise<{ error: Error | null }> {
  if (currentlyLiked) {
    const { error } = await supabase
      .from("post_likes")
      .delete()
      .eq("post_id", postId)
      .eq("user_id", userId);
    return { error: error as Error | null };
  }
  const { error } = await supabase
    .from("post_likes")
    .insert({ post_id: postId, user_id: userId });
  return { error: error as Error | null };
}

export async function addComment(
  supabase: SupabaseClient,
  postId: string,
  userId: string,
  body: string,
): Promise<{ error: Error | null; comment?: EnrichedPost["comments"][number] }> {
  const t = body.trim();
  if (!t) return { error: new Error("评论不能为空") };
  const { data, error } = await supabase
    .from("post_comments")
    .insert({ post_id: postId, user_id: userId, body: t }).select("id,user_id,body,created_at").single();
  return { comment: data ? { ...data, author_name: "我" } : undefined, error: error as Error | null };
}

export async function deleteComment(
  supabase: SupabaseClient,
  commentId: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from("post_comments")
    .delete()
    .eq("id", commentId);
  return { error: error as Error | null };
}

export async function deletePost(
  supabase: SupabaseClient,
  postId: string,
  authorId: string,
): Promise<{ error: Error | null }> {
  const { data: imgs, error: imageError } = await supabase
    .from("post_images")
    .select("storage_path")
    .eq("post_id", postId);
  if (imageError) return { error: imageError };

  if (imgs?.length) {
    const paths = imgs.flatMap((i) => imageDeletionPaths(i.storage_path));
    const removed = await supabase.storage
      .from(POST_IMAGES_BUCKET)
      .remove(paths);
    if (removed.error) return { error: removed.error };
  }

  const { error } = await supabase
    .from("posts")
    .delete()
    .eq("id", postId)
    .eq("author_id", authorId);
  return { error: error as Error | null };
}

export async function createPostWithImages(
  supabase: SupabaseClient,
  authorId: string,
  body: string,
  imageUris: string[],
  visibility: PostVisibility = "private",
): Promise<{ error: Error | null }> {
  const text = body.trim();
  if (!text && imageUris.length === 0)
    return { error: new Error("请填写文字或添加至少一张图片") };

  if (imageUris.length) {
    try { await assertPrivateImageStorage(supabase); } catch (error) { return { error: error as Error }; }
  }

  const { data: post, error: insErr } = await supabase
    .from("posts")
    .insert({ author_id: authorId, body: text, visibility })
    .select("id")
    .single();
  if (insErr || !post) return { error: insErr || new Error("发布失败") };

  const postId = post.id as string;
  if (imageUris.length === 0) return { error: null };

  // 已成功传到 storage 的路径；任一步失败时统一回滚（删文件 + 删 post 行）
  const uploadedPaths: string[] = [];
  let firstError: Error | null = null;

  type Uploaded = { path: string; sortOrder: number };
  const uploads = await mapWithConcurrency<string, Uploaded | null>(
    imageUris,
    UPLOAD_CONCURRENCY,
    async (uri, i) => {
      if (firstError) return null; // 已有失败，后续任务直接跳过
      try {
        const pair = await uploadImagePair(
          supabase,
          POST_IMAGES_BUCKET,
          `${authorId}/${postId}/${i}`,
          uri,
        );
        const path = pair.full;
        uploadedPaths.push(pair.full, pair.thumb);
        return { path, sortOrder: i };
      } catch (e) {
        firstError = firstError || (e as Error);
        return null;
      }
    },
  );

  const rollback = async () => {
    if (uploadedPaths.length) {
      await supabase.storage
        .from(POST_IMAGES_BUCKET)
        .remove(uploadedPaths)
        .then(
          () => undefined,
          () => undefined,
        );
    }
    await supabase.from("posts").delete().eq("id", postId);
  };

  if (firstError) {
    await rollback();
    return { error: firstError };
  }

  const rows = uploads
    .filter((u): u is Uploaded => !!u)
    .map((u) => ({
      post_id: postId,
      storage_path: u.path,
      sort_order: u.sortOrder,
    }));
  const { error: imgRowErr } = await supabase.from("post_images").insert(rows);
  if (imgRowErr) {
    await rollback();
    return { error: imgRowErr };
  }

  return { error: null };
}
