import { updateCachedFootprint, invalidateFootprints } from "../lib/footprintsCache";
import { PhotoGallery } from "./PhotoGallery";
import { requestPhotoPermission } from '../privacy/permissions';
import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { warmFootprints } from '../lib/warmFootprints';
import { footprintsCacheGeneration } from '../lib/footprintsCache';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Text } from "./Paper";
import * as ImagePicker from 'expo-image-picker';
import { Image } from './CachedImage';
import { supabase } from '../lib/supabase';
import {
  addComment,
  createPostWithImages,
  deleteComment,
  deletePost,
  loadEnrichedPosts,
  FEED_PAGE_SIZE,
  toggleLike,
  type EnrichedPost,
  type PostVisibility,
} from '../lib/footprintsApi';
import type { ProfileHeroPrefetch } from '../lib/profileApi';
import { ModerationActionsModal } from './ModerationActionsModal';
import { getFootprintsCache, getStaleFootprintsCache, setFootprintsCache } from '../lib/footprintsCache';
import { Chips, Masthead } from './FootprintsUi';
import { C } from '../lib/theme';

type Props = {
  userId: string;
  initialScope?: "feed" | "mine";
  onBack: () => void;
  /** 点击他人/自己头像昵称 → 打开个人主页（自带 hero 快照秒显抬头区） */
  onOpenUserProfile?: (targetUserId: string, hero: ProfileHeroPrefetch) => void;
  openCompose?: boolean;
  initialBody?: string;
  onPlan?: () => void;
  onComposeOpened?: () => void;
};


function confirmAction(title: string, message: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n${message}`)) {
      onConfirm();
    }
  } else {
    Alert.alert(title, message, [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: onConfirm },
    ]);
  }
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return iso;
  }
}

type PostCardProps = {
  item: EnrichedPost;
  currentUserId: string;
  /** 这条帖子当前是否处于"正在评论"状态（底部输入框的目标） */
  commentActive: boolean;
  onOpenUserProfile?: Props['onOpenUserProfile'];
  onToggleLike: (post: EnrichedPost) => void;
  onStartComment: (postId: string, replyToName?: string) => void;
  onDeleteComment: (commentId: string) => void;
  onDeletePost: (postId: string) => void;
  onModerate: (post: EnrichedPost) => void;
};

/**
 * 单条帖子。React.memo：评论输入抽到了列表底部单一输入框，
 * 输入每个字不再改整份 posts 状态 → 其它卡片不会跟着重渲染。
 */
const PostCard = memo(function PostCard({
  item,
  currentUserId,
  commentActive,
  onOpenUserProfile,
  onToggleLike,
  onStartComment,
  onDeleteComment,
  onDeletePost,
  onModerate,
}: PostCardProps) {
  const name = item.author_name || item.author_id.slice(0, 6);
  const isOwn = item.author_id === currentUserId;

  return (
    <View style={[styles.postCard, commentActive && styles.postCardActive]}>
      <View style={styles.postHead}>
        <Pressable
          disabled={!onOpenUserProfile}
          onPress={() =>
            onOpenUserProfile?.(item.author_id, {
              user_name: item.author_name,
              avatar_url: item.author_avatar_url,
              bio: item.author_bio,
              visibility: item.author_visibility,
            })}
          style={({ pressed }) => [styles.postHeadUser, pressed && styles.pressed]}
          hitSlop={4}
        >
          <View style={styles.avatar}>
            {item.author_avatar_url ? (
              <Image source={{ uri: item.author_avatar_url }} style={styles.avatarImg} contentFit="cover" />
            ) : (
              <Text style={styles.avatarText}>{name.slice(0, 1).toUpperCase()}</Text>
            )}
          </View>
          <View style={styles.postHeadText}>
            <Text style={styles.authorName}>{name}</Text>
            <Text style={styles.timeText}>{formatTime(item.created_at)}{isOwn ? item.visibility === "private" ? " · 仅自己可见" : item.visibility === "profile" ? " · 个人主页可见" : " · 公开" : ""}</Text>
          </View>
        </Pressable>
        {isOwn ? (
          <Pressable
            onPress={() => onDeletePost(item.id)}
            style={({ pressed }) => [styles.deletePostBtn, pressed && styles.pressed]}
          >
            <Text style={styles.deletePostText}>删除</Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={() => onModerate(item)}
            hitSlop={10}
            accessibilityLabel="举报或屏蔽该用户"
            style={({ pressed }) => [styles.moreBtn, pressed && styles.pressed]}
          >
            <Text style={styles.moreBtnText}>⋯</Text>
          </Pressable>
        )}
      </View>
      {item.body ? <Text style={styles.postBody}>{item.body}</Text> : null}
      {item.imageUrls.length > 0 && <PhotoGallery urls={item.imageUrls}/>}
      <View style={styles.actionRow}>
        <Pressable
          onPress={() => onToggleLike(item)}
          hitSlop={6}
          style={({ pressed }) => [styles.likeBtn, pressed && styles.pressed]}
        >
          <Text style={styles.likeIcon}>{item.likedByMe ? '♥' : '♡'}</Text>
          <Text style={[styles.likeCount, styles.likeCountPad]}>{item.likeCount}</Text>
        </Pressable>
        <Pressable
          onPress={() => onStartComment(item.id)}
          hitSlop={6}
          style={({ pressed }) => [styles.commentBtn, pressed && styles.pressed]}
        >
          <Text style={styles.commentBtnText}>💬 {item.comments.length > 0 ? item.comments.length : '评论'}</Text>
        </Pressable>
      </View>
      {item.comments.length > 0 ? (
        <View style={styles.commentBlock}>
          {item.comments.map((c) => {
            const cName = c.author_name || '用户';
            const isMyComment = c.user_id === currentUserId;
            return (
              <View key={c.id} style={styles.commentRow}>
                <Pressable
                  onPress={() => onStartComment(item.id, cName)}
                  style={styles.commentContentWrap}
                >
                  <Text style={styles.commentLine}>
                    <Text style={styles.commentAuthor}>{cName}：</Text>
                    {c.body}
                  </Text>
                </Pressable>
                {isMyComment ? (
                  <Pressable
                    onPress={() => onDeleteComment(c.id)}
                    hitSlop={8}
                    style={({ pressed }) => [styles.deleteCommentBtn, pressed && styles.pressed]}
                  >
                    <Text style={styles.deleteCommentText}>删除</Text>
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
});

export function FootprintsScreen(props: Props) {
  const [scope, setScope] = useState<"feed" | "mine">(props.initialScope || "mine");
  return <FootprintsFeed key={`${props.userId}:${scope}`} {...props} scope={scope} onScopeChange={setScope} />;
}
function FootprintsFeed({ userId, onBack, onOpenUserProfile, openCompose = false, initialBody, onPlan, onComposeOpened, scope, onScopeChange }: Props & { scope: "feed" | "mine"; onScopeChange: (s: "feed" | "mine") => void }) {
  const cachedAtMount = getStaleFootprintsCache(userId, scope);
  const [posts, setPosts] = useState<EnrichedPost[]>(cachedAtMount ?? []);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const requestBusy = useRef(false);
  const alive = useRef(true);
  const generation = footprintsCacheGeneration();
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const [firstLoading, setFirstLoading] = useState(!cachedAtMount);
  const [composeOpen, setComposeOpen] = useState(false);
  const [visibility, setVisibility] = useState<PostVisibility>('private');
  const [composeBody, setComposeBody] = useState('');
  const [composeUris, setComposeUris] = useState<string[]>([]);
  const [publishing, setPublishing] = useState(false);
  /** 底部单一评论输入框：目标帖子 + 可选的"回复 xx" + 草稿 */
  const [commentTarget, setCommentTarget] = useState<{ postId: string; replyTo?: string } | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentSending, setCommentSending] = useState(false);
  const commentInputRef = useRef<TextInput>(null);
  /** 当前正在被「⋯」操作的帖子（控制 ModerationActionsModal 显示） */
  const [moderationTarget, setModerationTarget] = useState<EnrichedPost | null>(null);
  /** 点赞 in-flight 锁：快速双击不会第二次 insert 撞唯一约束 */
  const likeInflightRef = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    if (requestBusy.current) return;
    requestBusy.current = true;
    setLoadError('');
    try {
      const list = await warmFootprints(supabase, userId, scope, true);
      if (!alive.current || generation !== footprintsCacheGeneration()) return;
      setPosts(list);
      setHasMore(list.length === FEED_PAGE_SIZE);
      setFootprintsCache(userId, scope, list);
    } catch { if (alive.current) setLoadError('动态暂时未能加载，请检查网络后重试。'); }
    finally { requestBusy.current = false; }
  }, [userId, scope, generation]);
  const loadMore = async () => {
    if (requestBusy.current || !hasMore || !posts.length) return;
    requestBusy.current = true;
    setLoadingMore(true);
    setLoadError('');
    try {
      const {posts: list,error} = await loadEnrichedPosts(supabase,userId,scope,undefined,posts[posts.length-1]);
      if (!alive.current || generation !== footprintsCacheGeneration()) return;
      if (error) throw error;
      const known = new Set(posts.map(p => p.id));
      const next = [...posts,...list.filter(p => !known.has(p.id))];
      setPosts(next); setHasMore(list.length === FEED_PAGE_SIZE);
      setFootprintsCache(userId,scope,next);
    } catch { setLoadError('加载更多失败，请重试。'); }
    finally { requestBusy.current = false; setLoadingMore(false); }
  };

  useEffect(() => {
    if (!openCompose) return;
    if (initialBody) setComposeBody(initialBody);
    setVisibility('private');
    setComposeOpen(true);
    onComposeOpened?.();
  }, [openCompose, initialBody, onComposeOpened]);

  useEffect(() => {
    let alive = true;
    const fresh = getFootprintsCache(userId, scope);
    const cached = fresh ?? getStaleFootprintsCache(userId, scope);
    if (cached) {
      setPosts(cached);
      setHasMore(cached.length >= FEED_PAGE_SIZE);
      setFirstLoading(false);
    } else {
      setPosts([]);
      setFirstLoading(true);
    }
    if (fresh) return;
    (async () => {
      setRefreshing(!cached);
      await load();
      if (alive) {
        setFirstLoading(false);
        setRefreshing(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [load, userId, scope]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  /** 点赞：先改本地（乐观），再请求；失败回滚；同一帖子请求中时忽略重复点击 */
  const onToggleLike = useCallback(async (post: EnrichedPost) => {
    if (likeInflightRef.current.has(post.id)) return;
    likeInflightRef.current.add(post.id);
    const wasLiked = post.likedByMe;
    const apply = (liked: boolean) => {
      updateCachedFootprint(userId,post.id,p => p.likedByMe === liked ? p : {...p,likedByMe:liked,likeCount:Math.max(0,p.likeCount+(liked?1:-1))});
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id && p.likedByMe !== liked
            ? { ...p, likedByMe: liked, likeCount: Math.max(0, p.likeCount + (liked ? 1 : -1)) }
            : p,
        ),
      );
    };
    apply(!wasLiked);
    try {
      const { error } = await toggleLike(supabase, post.id, userId, wasLiked);
      if (error) {
        apply(wasLiked);
        Alert.alert('操作失败', error.message || String(error));
      }
    } finally {
      likeInflightRef.current.delete(post.id);
    }
  }, [userId]);

  const onStartComment = useCallback((postId: string, replyTo?: string) => {
    setCommentTarget({ postId, replyTo });
    setCommentDraft(replyTo ? `回复 ${replyTo}：` : '');
    setTimeout(() => commentInputRef.current?.focus(), 50);
  }, []);

  const cancelComment = useCallback(() => {
    setCommentTarget(null);
    setCommentDraft('');
  }, []);

  async function onSendComment() {
    if (!commentTarget || commentSending) return;
    const t = commentDraft.trim();
    if (!t) return;
    setCommentSending(true);
    try {
      const postId = commentTarget.postId;
      const { error, comment } = await addComment(supabase, postId, userId, t);
      if (error) {
        Alert.alert('评论失败', error.message || String(error));
        return;
      }
      cancelComment();
      if (comment) {
        const update = (p: EnrichedPost) => ({...p, comments:[...p.comments.filter(c => c.id !== comment.id),comment]});
        setPosts(previous => previous.map(p => p.id === postId ? update(p) : p));
        updateCachedFootprint(userId,postId,update);
      }
    } finally {
      setCommentSending(false);
    }
  }

  const onDeleteComment = useCallback((commentId: string) => {
    confirmAction('删除评论', '确定要删除这条评论吗？', async () => {
      const { error } = await deleteComment(supabase, commentId);
      if (error) {
        Alert.alert('删除失败', error.message || String(error));
        return;
      }
      setPosts(previous => previous.map(p => {
        const next={...p,comments:p.comments.filter(c => c.id !== commentId)};
        updateCachedFootprint(userId,p.id,() => next); return next;
      }));
    });
  }, [userId]);

  const onDeletePost = useCallback((postId: string) => {
    confirmAction('删除动态', '确定要删除这条动态吗？删除后不可恢复。', async () => {
      const { error } = await deletePost(supabase, postId, userId);
      if (error) {
        Alert.alert('删除失败', error.message || String(error));
        return;
      }
      updateCachedFootprint(userId,postId,() => null);
      setPosts(previous => previous.filter(p => p.id !== postId));
    });
  }, [userId]);

  const onModerate = useCallback((post: EnrichedPost) => setModerationTarget(post), []);

  async function pickImages() {
    const { status } = await requestPhotoPermission();
    if (status !== 'granted') {
      Alert.alert('需要相册权限', '请在系统设置中允许访问相册。');
      return;
    }
    const left = 9 - composeUris.length;
    if (left <= 0) return;
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: Platform.OS !== 'web',
      selectionLimit: left,
      quality: 0.85,
    });
    if (r.canceled || !r.assets?.length) return;
    const next = [...composeUris, ...r.assets.map((a) => a.uri)].slice(0, 9);
    setComposeUris(next);
  }

  function removeComposeImage(index: number) {
    setComposeUris((prev) => prev.filter((_, i) => i !== index));
  }

  async function publish() {
    if (publishing) return;
    setPublishing(true);
    try {
      const { error } = await createPostWithImages(supabase, userId, composeBody, composeUris, visibility);
      if (error) {
        Alert.alert('发布失败', error.message || String(error));
        return;
      }
      invalidateFootprints(userId);
      setComposeOpen(false);
      setComposeBody('');
      setComposeUris([]);
      await load();
      Alert.alert('已保存', visibility === 'private' ? '这条足迹仅自己可见。' : '这条足迹已发布到全部足迹。');
    } finally {
      setPublishing(false);
    }
  }

  const renderPost = useCallback(({ item }: { item: EnrichedPost }) => (
    <PostCard
      item={item}
      currentUserId={userId}
      commentActive={commentTarget?.postId === item.id}
      onOpenUserProfile={onOpenUserProfile}
      onToggleLike={onToggleLike}
      onStartComment={onStartComment}
      onDeleteComment={onDeleteComment}
      onDeletePost={onDeletePost}
      onModerate={onModerate}
    />
  ), [userId, commentTarget?.postId, onOpenUserProfile, onToggleLike, onStartComment, onDeleteComment, onDeletePost, onModerate]);

  const commentTargetPost = commentTarget ? posts.find((p) => p.id === commentTarget.postId) : null;

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.topBar}>
        <Pressable onPress={onBack} style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
          <Text style={styles.backText}>{'<'}</Text>
        </Pressable>
        <Text style={styles.topTitle}>{scope === "mine" ? "我的记录" : "看看大家"}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="记录一次出门" onPress={() => { setVisibility('private'); setComposeOpen(true); }} style={({ pressed }) => [styles.composeFab, pressed && styles.pressed]}>
          <Text style={styles.composeFabText}>记录</Text>
        </Pressable>
      </View>

      <View style={{ paddingHorizontal: 16, paddingBottom: 12, gap: 8 }}>
        <Masthead section="生活记录 · 足迹副刊" />
        <Text style={{ fontSize: 24, color: C.text }}>把出门，留成回忆。</Text>
        <Chips values={["我的记录", "看看大家"]} selected={scope === "mine" ? "我的记录" : "看看大家"} onSelect={v => onScopeChange(v === "我的记录" ? "mine" : "feed")} />
        <Text style={{ color: C.muted, fontSize: 12 }}>{scope === "mine" ? "照片、地点与心情，按自己的节奏记录。" : "大家主动公开的出游记录。"}</Text>
      </View>
      {moderationTarget ? (
        <ModerationActionsModal
          visible={!!moderationTarget}
          currentUserId={userId}
          targetUserId={moderationTarget.author_id}
          targetName={moderationTarget.author_name || '该用户'}
          reportTarget={{ type: 'post', id: moderationTarget.id }}
          onClose={() => setModerationTarget(null)}
          onBlocked={() => {
            // 屏蔽后立即从列表移除
            const blockedAuthor = moderationTarget.author_id;
            setModerationTarget(null);
            setPosts((prev) => prev.filter((p) => p.author_id !== blockedAuthor));
          }}
          onReported={() => setModerationTarget(null)}
        />
      ) : null}

      <FlatList
        data={posts}
        keyExtractor={(p) => p.id}
        renderItem={renderPost}
        extraData={commentTarget?.postId}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        removeClippedSubviews={Platform.OS === 'android'}
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={7}
        onEndReached={() => { if (!loadError) void loadMore(); }}
        onEndReachedThreshold={0.4}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.primary} />}
        ListFooterComponent={hasMore && posts.length > 0 ? <Pressable onPress={() => { void loadMore(); }} disabled={loadingMore} style={{padding:20,alignItems:'center'}}><Text style={{color:C.primary}}>{loadingMore ? '正在加载…' : '加载更多动态'}</Text></Pressable> : null}
        ListHeaderComponent={<View>
          {!!loadError && <Pressable onPress={onRefresh} style={{padding:16}}><Text style={{color:C.danger}}>{loadError} 点击重新加载</Text></Pressable>}
          {firstLoading ? (
            <View style={styles.loadingHint}>
              <ActivityIndicator size="small" color={C.primary} />
              <Text style={styles.loadingHintText}>正在刷新动态…</Text>
            </View>
          ) : null}
        </View>}
        ListEmptyComponent={
          firstLoading || loadError ? null : <View style={{ padding: 24, gap: 16 }}><Text style={styles.empty}>{scope === 'mine' ? '还没有出游记录，先安排附近两小时，或记下刚刚走过的地方。' : '这里还没有公开记录，先去发现自己的附近。'}</Text>{onPlan && <Pressable accessibilityRole="button" onPress={onPlan}><Text style={{ color: C.primary, textAlign: 'center' }}>安排一次出门 →</Text></Pressable>}</View>
        }
      />

      {/* 底部单一评论输入框：只在用户点了某条的"评论"或某条评论后出现 */}
      {commentTarget ? (
        <View style={styles.commentBar}>
          <View style={styles.commentBarHead}>
            <Text style={styles.commentBarHint} numberOfLines={1}>
              {commentTarget.replyTo
                ? `回复 ${commentTarget.replyTo}`
                : `评论 ${commentTargetPost?.author_name || '这条动态'}`}
            </Text>
            <Pressable onPress={cancelComment} hitSlop={8}>
              <Text style={styles.replyHintCancel}>取消</Text>
            </Pressable>
          </View>
          <View style={styles.commentInputRow}>
            <TextInput
              ref={commentInputRef}
              style={styles.commentInput}
              placeholder="写一条评论…"
              placeholderTextColor={C.muted}
              value={commentDraft}
              onChangeText={setCommentDraft}
              onSubmitEditing={onSendComment}
              returnKeyType="send"
              editable={!commentSending}
              maxLength={300}
            />
            <Pressable onPress={onSendComment} disabled={commentSending} style={styles.sendCommentBtn}>
              {commentSending
                ? <ActivityIndicator size="small" color={C.primary} />
                : <Text style={styles.sendCommentText}>发送</Text>}
            </Pressable>
          </View>
        </View>
      ) : null}

      <Modal visible={composeOpen} animationType="slide" transparent onRequestClose={() => !publishing && setComposeOpen(false)}>
        <KeyboardAvoidingView style={styles.modalRoot} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => !publishing && setComposeOpen(false)} />
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>记录一次出门</Text>
              <Pressable onPress={() => !publishing && setComposeOpen(false)} hitSlop={12}>
                <Text style={styles.modalClose}>✕</Text>
              </Pressable>
            </View>
            <Text style={styles.modalSub}>文字与图片至少填一项 · 最多 9 张图</Text>
            <Chips values={["公开到全部足迹", "仅自己可见"]} selected={visibility === "private" ? "仅自己可见" : "公开到全部足迹"} onSelect={v => { if (!publishing) setVisibility(v === "仅自己可见" ? "private" : "public"); }} />
            <TextInput
              style={styles.composeInput}
              placeholder="今天去了哪里？想记录什么？"
              placeholderTextColor={C.muted}
              multiline
              value={composeBody}
              onChangeText={setComposeBody}
              editable={!publishing}
            />
            <ScrollView horizontal style={styles.thumbRow} showsHorizontalScrollIndicator={false}>
              {composeUris.map((uri, idx) => (
                <View key={uri} style={styles.thumbWrap}>
                  <Image source={{ uri }} style={styles.thumb} />
                  <Pressable
                    onPress={() => removeComposeImage(idx)}
                    style={({ pressed }) => [styles.thumbRemoveBtn, pressed && styles.pressed]}
                    hitSlop={4}
                  >
                    <Text style={styles.thumbRemoveText}>✕</Text>
                  </Pressable>
                </View>
              ))}
            </ScrollView>
            <Pressable onPress={pickImages} disabled={publishing} style={styles.addImgBtn}>
              <Text style={styles.addImgText}>＋ 添加图片</Text>
            </Pressable>
            <Pressable
              onPress={publish}
              disabled={publishing}
              style={({ pressed }) => [styles.publishBtn, (pressed || publishing) && styles.pressed]}
            >
              {publishing ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.publishBtnText}>发布</Text>
              )}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "transparent",
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  backBtn: { paddingVertical: 6, paddingRight: 8 },
  backText: { fontSize: 16, fontWeight: '600', color: C.primary },
  topTitle: { fontSize: 18, fontWeight: '700', color: C.text },
  composeFab: {
    backgroundColor: C.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
  },
  composeFabText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  listContent: { paddingBottom: 32 },
  loadingHint: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  loadingHintText: { fontSize: 12, color: C.muted },
  empty: { textAlign: 'center', color: C.muted, marginTop: 40, paddingHorizontal: 20, lineHeight: 22 },
  postCard: {
    backgroundColor: C.card,
    borderRadius: 3,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: C.border,
  },
  postCardActive: { borderColor: C.primary },
  postHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  postHeadUser: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 3,
    backgroundColor: C.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: 40, height: 40, borderRadius: 3 },
  avatarText: { fontSize: 16, fontWeight: '700', color: C.primary },
  postHeadText: { marginLeft: 10, flex: 1 },
  authorName: { fontSize: 16, fontWeight: '700', color: C.text },
  timeText: { fontSize: 12, color: C.muted, marginTop: 2 },
  deletePostBtn: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.dangerBorder,
    backgroundColor: C.dangerBg,
  },
  deletePostText: { fontSize: 12, fontWeight: '600', color: C.danger },
  moreBtn: { paddingHorizontal: 8, paddingVertical: 2 },
  moreBtnText: { fontSize: 22, color: C.muted, fontWeight: '700', lineHeight: 22 },
  postBody: { fontSize: 15, lineHeight: 22, color: C.text, marginBottom: 8 },
  imgRow: { marginBottom: 8, maxHeight: 160 },
  postImg: { width: 140, height: 140, borderRadius: 10, marginRight: 8, backgroundColor: C.inputBg },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 18, marginBottom: 8 },
  likeBtn: { flexDirection: 'row', alignItems: 'center' },
  likeIcon: { fontSize: 18, color: C.primary },
  likeCount: { fontSize: 14, color: C.muted, fontWeight: '600' },
  likeCountPad: { marginLeft: 6 },
  commentBtn: { flexDirection: 'row', alignItems: 'center' },
  commentBtnText: { fontSize: 14, color: C.muted, fontWeight: '600' },
  commentBlock: {
    backgroundColor: C.inputBg,
    borderRadius: 10,
    padding: 10,
    marginBottom: 4,
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 4,
  },
  commentContentWrap: {
    flex: 1,
  },
  commentLine: { fontSize: 14, color: C.text, lineHeight: 20 },
  commentAuthor: { fontWeight: '600', color: C.primary },
  deleteCommentBtn: {
    marginLeft: 8,
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  deleteCommentText: { fontSize: 12, color: C.danger },
  replyHintCancel: { fontSize: 12, fontWeight: '600', color: C.primary, paddingHorizontal: 6 },
  commentBar: {
    borderTopWidth: 1,
    borderTopColor: C.border,
    backgroundColor: C.card,
    paddingTop: 8,
    paddingBottom: Platform.OS === 'ios' ? 10 : 8,
    marginHorizontal: -16,
    paddingHorizontal: 16,
  },
  commentBarHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  commentBarHint: { fontSize: 12, color: C.muted, flex: 1 },
  commentInputRow: { flexDirection: 'row', alignItems: 'center' },
  commentInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: Platform.OS === 'ios' ? 10 : 6,
    fontSize: 14,
    color: C.text,
    backgroundColor: '#fff',
  },
  sendCommentBtn: { paddingVertical: 8, paddingHorizontal: 10, marginLeft: 8, minWidth: 48, alignItems: 'center' },
  sendCommentText: { color: C.primary, fontWeight: '700', fontSize: 14 },
  pressed: { opacity: 0.88 },
  modalRoot: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.35)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: C.modal,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    maxHeight: '92%',
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  modalTitle: { fontSize: 18, fontWeight: '700', color: C.text },
  modalClose: { fontSize: 20, color: C.muted },
  modalSub: { fontSize: 12, color: C.muted, marginBottom: 12 },
  composeInput: {
    minHeight: 100,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    padding: 12,
    fontSize: 15,
    textAlignVertical: 'top',
    color: C.text,
    marginBottom: 10,
  },
  thumbRow: { maxHeight: 92, marginBottom: 10 },
  thumbWrap: {
    width: 80,
    height: 80,
    marginRight: 8,
    position: 'relative',
  },
  thumb: { width: 80, height: 80, borderRadius: 8 },
  thumbRemoveBtn: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbRemoveText: { color: '#fff', fontSize: 12, fontWeight: '700', lineHeight: 14 },
  addImgBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.border,
    marginBottom: 14,
  },
  addImgText: { color: C.primary, fontWeight: '600' },
  publishBtn: {
    backgroundColor: C.primary,
    borderRadius: 3,
    paddingVertical: 14,
    alignItems: 'center',
  },
  publishBtnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
