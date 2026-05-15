import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Image } from './CachedImage';
import { supabase } from '../lib/supabase';
import {
  addComment,
  createPostWithImages,
  deleteComment,
  deletePost,
  loadEnrichedPosts,
  toggleLike,
  type EnrichedPost,
} from '../lib/footprintsApi';
import type { ProfileHeroPrefetch } from '../lib/profileApi';
import { ModerationActionsModal } from './ModerationActionsModal';
import { getFootprintsCache, getStaleFootprintsCache, setFootprintsCache } from '../lib/footprintsCache';
import { C } from '../lib/theme';

type Props = {
  userId: string;
  onBack: () => void;
  /** 点击他人/自己头像昵称 → 打开个人主页（自带 hero 快照秒显抬头区） */
  onOpenUserProfile?: (targetUserId: string, hero: ProfileHeroPrefetch) => void;
  openCompose?: boolean;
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

export function FootprintsScreen({ userId, onBack, onOpenUserProfile, openCompose = false, onComposeOpened }: Props) {
  const [tab, setTab] = useState<'feed' | 'mine'>('feed');
  const cachedAtMount = getStaleFootprintsCache(userId, tab);
  const [posts, setPosts] = useState<EnrichedPost[]>(cachedAtMount ?? []);
  const [refreshing, setRefreshing] = useState(false);
  const [firstLoading, setFirstLoading] = useState(!cachedAtMount);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeBody, setComposeBody] = useState('');
  const [composeUris, setComposeUris] = useState<string[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [commentText, setCommentText] = useState<Record<string, string>>({});
  const [replyTarget, setReplyTarget] = useState<{ postId: string; name: string } | null>(null);
  /** 当前正在被「⋯」操作的帖子（控制 ModerationActionsModal 显示） */
  const [moderationTarget, setModerationTarget] = useState<EnrichedPost | null>(null);

  const load = useCallback(async () => {
    const { posts: list, error } = await loadEnrichedPosts(supabase, userId, tab === 'feed' ? 'feed' : 'mine');
    if (error) {
      Alert.alert('加载失败', (error as Error).message || String(error));
      setPosts([]);
    } else {
      setPosts(list);
      setFootprintsCache(userId, tab, list);
    }
  }, [userId, tab]);

  useEffect(() => {
    if (!openCompose) return;
    setComposeOpen(true);
    onComposeOpened?.();
  }, [openCompose, onComposeOpened]);

  useEffect(() => {
    let alive = true;
    const cached = getFootprintsCache(userId, tab) ?? getStaleFootprintsCache(userId, tab);
    if (cached) {
      setPosts(cached);
      setFirstLoading(false);
    } else {
      setPosts([]);
      setFirstLoading(true);
    }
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
  }, [load, userId, tab]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  async function onToggleLike(post: EnrichedPost) {
    const { error } = await toggleLike(supabase, post.id, userId, post.likedByMe);
    if (error) {
      Alert.alert('操作失败', error.message || String(error));
      return;
    }
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id
          ? {
              ...p,
              likedByMe: !p.likedByMe,
              likeCount: p.likedByMe ? p.likeCount - 1 : p.likeCount + 1,
            }
          : p,
      ),
    );
  }

  function onReply(postId: string, authorName: string) {
    setReplyTarget({ postId, name: authorName });
    setCommentText((m) => ({
      ...m,
      [postId]: `回复 ${authorName}：`,
    }));
  }

  async function onSendComment(postId: string) {
    const t = (commentText[postId] || '').trim();
    if (!t) return;
    const { error } = await addComment(supabase, postId, userId, t);
    if (error) {
      Alert.alert('评论失败', error.message || String(error));
      return;
    }
    setCommentText((m) => ({ ...m, [postId]: '' }));
    setReplyTarget(null);
    await load();
  }

  function onDeleteComment(commentId: string) {
    confirmAction('删除评论', '确定要删除这条评论吗？', async () => {
      const { error } = await deleteComment(supabase, commentId);
      if (error) {
        Alert.alert('删除失败', error.message || String(error));
        return;
      }
      await load();
    });
  }

  function onDeletePost(postId: string) {
    confirmAction('删除动态', '确定要删除这条动态吗？删除后不可恢复。', async () => {
      const { error } = await deletePost(supabase, postId, userId);
      if (error) {
        Alert.alert('删除失败', error.message || String(error));
        return;
      }
      await load();
    });
  }

  async function pickImages() {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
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
    setPublishing(true);
    try {
      const { error } = await createPostWithImages(supabase, userId, composeBody, composeUris);
      if (error) {
        Alert.alert('发布失败', error.message || String(error));
        return;
      }
      setComposeOpen(false);
      setComposeBody('');
      setComposeUris([]);
      await load();
      Alert.alert('已发布', '你的足迹已上线。');
    } finally {
      setPublishing(false);
    }
  }

  function renderPost({ item }: { item: EnrichedPost }) {
    const name = item.author_name || item.author_id.slice(0, 6);
    const draft = commentText[item.id] ?? '';
    const isOwn = item.author_id === userId;

    return (
      <View style={styles.postCard}>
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
              <Text style={styles.timeText}>{formatTime(item.created_at)}</Text>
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
              onPress={() => setModerationTarget(item)}
              hitSlop={10}
              accessibilityLabel="举报或屏蔽该用户"
              style={({ pressed }) => [styles.moreBtn, pressed && styles.pressed]}
            >
              <Text style={styles.moreBtnText}>⋯</Text>
            </Pressable>
          )}
        </View>
        {item.body ? <Text style={styles.postBody}>{item.body}</Text> : null}
        {item.imageUrls.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.imgRow}>
            {item.imageUrls.map((uri) => (
              <Image key={uri} source={{ uri }} style={styles.postImg} contentFit="cover" />
            ))}
          </ScrollView>
        ) : null}
        <View style={styles.actionRow}>
          <Pressable
            onPress={() => onToggleLike(item)}
            style={({ pressed }) => [styles.likeBtn, pressed && styles.pressed]}
          >
            <Text style={styles.likeIcon}>{item.likedByMe ? '♥' : '♡'}</Text>
            <Text style={[styles.likeCount, styles.likeCountPad]}>{item.likeCount}</Text>
          </Pressable>
        </View>
        {item.comments.length > 0 ? (
          <View style={styles.commentBlock}>
            {item.comments.map((c) => {
              const cName = c.author_name || '用户';
              const isMyComment = c.user_id === userId;
              return (
                <View key={c.id} style={styles.commentRow}>
                  <Pressable
                    onPress={() => onReply(item.id, cName)}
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
        {replyTarget?.postId === item.id ? (
          <View style={styles.replyHintRow}>
            <Text style={styles.replyHintText}>回复 {replyTarget.name}</Text>
            <Pressable onPress={() => { setReplyTarget(null); setCommentText((m) => ({ ...m, [item.id]: '' })); }} hitSlop={8}>
              <Text style={styles.replyHintCancel}>取消</Text>
            </Pressable>
          </View>
        ) : null}
        <View style={styles.commentInputRow}>
          <TextInput
            style={styles.commentInput}
            placeholder="写一条评论…"
            placeholderTextColor={C.muted}
            value={draft}
            onChangeText={(t) => setCommentText((m) => ({ ...m, [item.id]: t }))}
          />
          <Pressable onPress={() => onSendComment(item.id)} style={styles.sendCommentBtn}>
            <Text style={styles.sendCommentText}>发送</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.topBar}>
        <Pressable onPress={onBack} style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
          <Text style={styles.backText}>{'<'}</Text>
        </Pressable>
        <Text style={styles.topTitle}>足迹圈</Text>
        <Pressable onPress={() => setComposeOpen(true)} style={({ pressed }) => [styles.composeFab, pressed && styles.pressed]}>
          <Text style={styles.composeFabText}>发布</Text>
        </Pressable>
      </View>

      <Text style={styles.hint}>全站可见 · 记录大家去过的地方</Text>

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
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.primary} />}
        ListHeaderComponent={
          firstLoading ? (
            <View style={styles.loadingHint}>
              <ActivityIndicator size="small" color={C.primary} />
              <Text style={styles.loadingHintText}>正在刷新动态…</Text>
            </View>
          ) : null
        }
        ListEmptyComponent={
          <Text style={styles.empty}>还没有动态，点右上角「发布」记录一条吧。</Text>
        }
      />

      <Modal visible={composeOpen} animationType="slide" transparent onRequestClose={() => setComposeOpen(false)}>
        <View style={styles.modalRoot}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>发布足迹</Text>
              <Pressable onPress={() => setComposeOpen(false)} hitSlop={12}>
                <Text style={styles.modalClose}>✕</Text>
              </Pressable>
            </View>
            <Text style={styles.modalSub}>文字与图片至少填一项 · 最多 9 张图</Text>
            <TextInput
              style={styles.composeInput}
              placeholder="今天去了哪里？想记录什么？"
              placeholderTextColor={C.muted}
              multiline
              value={composeBody}
              onChangeText={setComposeBody}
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
            <Pressable onPress={pickImages} style={styles.addImgBtn}>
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
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bg,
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
  segment: {
    flexDirection: 'row',
    backgroundColor: C.inputBg,
    borderRadius: 14,
    padding: 4,
    marginBottom: 8,
  },
  segItem: { flex: 1, paddingVertical: 10, borderRadius: 11, alignItems: 'center' },
  segItemOn: { backgroundColor: C.card },
  segText: { fontSize: 15, fontWeight: '600', color: C.muted },
  segTextOn: { color: C.primary },
  hint: { fontSize: 12, color: C.muted, marginBottom: 10 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  listContent: { paddingBottom: 32 },
  loadingHint: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  loadingHintText: { fontSize: 12, color: C.muted },
  empty: { textAlign: 'center', color: C.muted, marginTop: 40, paddingHorizontal: 20, lineHeight: 22 },
  postCard: {
    backgroundColor: C.card,
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: C.border,
  },
  postHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  postHeadUser: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FBCFE8',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: 40, height: 40, borderRadius: 20 },
  avatarText: { fontSize: 16, fontWeight: '700', color: C.primary },
  postHeadText: { marginLeft: 10, flex: 1 },
  authorName: { fontSize: 16, fontWeight: '700', color: C.text },
  timeText: { fontSize: 12, color: C.muted, marginTop: 2 },
  deletePostBtn: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
  },
  deletePostText: { fontSize: 12, fontWeight: '600', color: C.danger },
  moreBtn: { paddingHorizontal: 8, paddingVertical: 2 },
  moreBtnText: { fontSize: 22, color: C.muted, fontWeight: '700', lineHeight: 22 },
  postBody: { fontSize: 15, lineHeight: 22, color: C.text, marginBottom: 8 },
  imgRow: { marginBottom: 8, maxHeight: 160 },
  postImg: { width: 140, height: 140, borderRadius: 10, marginRight: 8, backgroundColor: C.inputBg },
  actionRow: { flexDirection: 'row', marginBottom: 8 },
  likeBtn: { flexDirection: 'row', alignItems: 'center' },
  likeIcon: { fontSize: 18, color: C.primary },
  likeCount: { fontSize: 14, color: C.muted, fontWeight: '600' },
  likeCountPad: { marginLeft: 6 },
  commentBlock: {
    backgroundColor: C.inputBg,
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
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
  replyHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
    paddingHorizontal: 4,
    marginBottom: 4,
    backgroundColor: '#FFF5F9',
    borderRadius: 8,
  },
  replyHintText: { fontSize: 12, color: C.muted },
  replyHintCancel: { fontSize: 12, fontWeight: '600', color: C.primary, paddingHorizontal: 6 },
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
  sendCommentBtn: { paddingVertical: 8, paddingHorizontal: 10, marginLeft: 8 },
  sendCommentText: { color: C.primary, fontWeight: '700', fontSize: 14 },
  pressed: { opacity: 0.88 },
  modalRoot: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.35)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: C.card,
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
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  publishBtnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
