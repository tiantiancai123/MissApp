import { PhotoGallery } from "../components/PhotoGallery";
import React, { useEffect, useState, useRef } from 'react';
import { ActivityIndicator, InteractionManager, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../components/Paper";
import { Image } from '../components/CachedImage';
import { supabase } from '../lib/supabase';
import { loadProfile, profileFromHeroPrefetch, type Profile, type ProfileHeroPrefetch } from '../lib/profileApi';
import { loadEnrichedPosts, FEED_PAGE_SIZE, type EnrichedPost } from '../lib/footprintsApi';
import { loadRecentPlacesForUser, type RecentPlace } from '../lib/checkinApi';
import { ModerationActionsModal } from '../components/ModerationActionsModal';
import { isUserBlocked, loadBlockersOfMe } from '../lib/moderationApi';
import { C } from '../lib/theme';

type Props = {
  userId: string;
  currentUserId?: string;
  onBack: () => void;
  onEditProfile?: () => void;
  onPublishFootprint?: () => void;
  onSendMessage?: () => void;
  /** Feed 等处点进来的资料快照 → 抬头区瞬时渲染，再等下方 Tab 数据 */
  initialHero?: ProfileHeroPrefetch | null;
};

export function UserProfileScreen({ userId, currentUserId, onBack, onEditProfile, onPublishFootprint, onSendMessage, initialHero }: Props) {
  const [profile, setProfile] = useState<Profile | null>(() => profileFromHeroPrefetch(userId, initialHero));
  const [places, setPlaces] = useState<RecentPlace[]>([]);
  const [posts, setPosts] = useState<EnrichedPost[]>([]);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [moreLoading, setMoreLoading] = useState(false);
  const [postError, setPostError] = useState("");
  const moreLock = useRef(false);
  const profileId = useRef(userId); profileId.current = userId;
  const [extrasLoading, setExtrasLoading] = useState(true);

  const [tab, setTab] = useState<'places' | 'posts'>('places');
  const [moderationOpen, setModerationOpen] = useState(false);
  const [blockedByRelation, setBlockedByRelation] = useState(false);

  const isSelf = !!currentUserId && currentUserId === userId;
  const showModerationEntry = !!currentUserId && currentUserId !== userId;

  useEffect(() => {
    let alive = true;
    const task = InteractionManager.runAfterInteractions(() => {
      (async () => {
        setExtrasLoading(true);
        try {
          const viewerId = currentUserId || userId;
          if (currentUserId && currentUserId !== userId) {
            const [iBlockedThem, blockers] = await Promise.all([
              isUserBlocked(supabase, currentUserId, userId),
              loadBlockersOfMe(supabase, currentUserId),
            ]);
            if (!alive) return;
            const blocked = iBlockedThem || blockers.has(userId);
            setBlockedByRelation(blocked);
            if (blocked) {
              const { profile: p } = await loadProfile(supabase, userId);
              if (!alive) return;
              setProfile(p);
              setPlaces([]);
              setPosts([]);
              return;
            }
          } else {
            setBlockedByRelation(false);
          }
          // 近 7 天足迹走 SECURITY DEFINER RPC：服务端做隐身/屏蔽过滤，只回地点名不回坐标
          const [{ profile: p }, { places: recent }, { posts: userPosts }] = await Promise.all([
            loadProfile(supabase, userId),
            loadRecentPlacesForUser(supabase, userId, { days: 7, limit: 20 }),
            loadEnrichedPosts(supabase, viewerId, 'user', userId),
          ]);
          if (!alive) return;

          setProfile(p);
          setPlaces(recent);
          setPosts(userPosts); setHasMorePosts(userPosts.length === FEED_PAGE_SIZE);
        } finally {
          if (alive) setExtrasLoading(false);
        }
      })();
    });
    return () => { alive = false; task.cancel(); };
  }, [userId, currentUserId]);

  async function loadMorePosts() {
    if (moreLock.current || !hasMorePosts || !posts.length) return;
    moreLock.current = true; setMoreLoading(true); setPostError("");
    try {
      const result = await loadEnrichedPosts(supabase,currentUserId || userId,'user',userId,posts[posts.length-1]);
      if (profileId.current !== userId) return;
      if (result.error) throw result.error;
      setPosts(previous => [...previous,...result.posts.filter(p => !previous.some(old => old.id === p.id))]);
      setHasMorePosts(result.posts.length === FEED_PAGE_SIZE);
    } catch { if (profileId.current === userId) setPostError("加载失败，请重试。"); }
    finally { moreLock.current = false; if (profileId.current === userId) setMoreLoading(false); }
  }
  const hidden = profile?.visibility === 'hidden';
  const contentHidden = hidden || blockedByRelation;

  return (
    <View style={styles.root}>
      {showModerationEntry && currentUserId ? (
        <ModerationActionsModal
          visible={moderationOpen}
          currentUserId={currentUserId}
          targetUserId={userId}
          targetName={profile?.user_name || '该用户'}
          reportTarget={{ type: 'user', id: userId }}
          onClose={() => setModerationOpen(false)}
          onBlocked={onBack}
        />
      ) : null}

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.cover}>
          <View style={styles.topBar}>
            <Pressable onPress={onBack} hitSlop={8} style={({ pressed }) => [styles.navBtn, pressed && styles.pressed]}>
              <Text style={styles.backText}>{'<'}</Text>
            </Pressable>
            <Text style={styles.title}>个人主页</Text>
            {showModerationEntry ? (
              <Pressable
                onPress={() => setModerationOpen(true)}
                hitSlop={10}
                accessibilityLabel="举报或拉黑该用户"
                style={({ pressed }) => [styles.navBtn, styles.navBtnRight, pressed && styles.pressed]}
              >
                <Text style={styles.moreBtnText}>...</Text>
              </Pressable>
            ) : (
              <View style={styles.navBtn} />
            )}
          </View>
        </View>

        <View style={styles.hero}>
          {profile?.avatar_url ? (
            <Image fullSize source={{ uri: profile.avatar_url }} style={styles.avatarImg} />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Text style={styles.avatarPlaceholderText}>
                {(profile?.user_name || '?').slice(0, 1).toUpperCase()}
              </Text>
            </View>
          )}
          <Text style={styles.name}>{profile?.user_name || '用户'}</Text>
          {profile?.bio ? <Text style={styles.bio}>{profile.bio}</Text> : <Text style={styles.bioMuted}>{isSelf ? '写一句签名，让朋友更了解你～' : '这个人还没写签名～'}</Text>}
          <View style={styles.profileMetaRow}>
            <Text style={styles.profileMetaChip}>IP属地：{profile?.ip_location || '暂未设置'}</Text>
            {hidden ? <Text style={styles.profileMetaChip}>隐身模式</Text> : null}
          </View>
          {isSelf ? (
            <View style={styles.heroActionRow}>
              <Pressable onPress={onEditProfile} disabled={!onEditProfile} style={({ pressed }) => [styles.heroActionBtn, pressed && styles.pressed, !onEditProfile && { opacity: 0.5 }]}>
                <Text style={styles.heroActionText}>编辑资料</Text>
              </Pressable>
              <Pressable onPress={onPublishFootprint} disabled={!onPublishFootprint} style={({ pressed }) => [styles.heroActionBtnPrimary, pressed && styles.pressed, !onPublishFootprint && { opacity: 0.5 }]}>
                <Text style={styles.heroActionTextPrimary}>发布足迹</Text>
              </Pressable>
            </View>
          ) : onSendMessage ? (
            <Pressable onPress={onSendMessage} style={({ pressed }) => [styles.messageBtn, pressed && styles.pressed]}>
              <Text style={styles.messageBtnText}>发消息</Text>
            </Pressable>
          ) : null}
        </View>

        {contentHidden ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>{blockedByRelation ? '你们当前无法查看彼此主页内容' : '对方处于隐身模式，主页内容不可见 🙈'}</Text>
          </View>
        ) : (
          <>
            <View style={styles.tabBar}>
              <Pressable onPress={() => setTab('posts')} style={[styles.tab, tab === 'posts' && styles.tabActive]}>
                <Text style={[styles.tabText, tab === 'posts' && styles.tabTextActive]}>瞬间 {posts.length}{hasMorePosts ? "+" : ""}</Text>
              </Pressable>
              <Pressable onPress={() => setTab('places')} style={[styles.tab, tab === 'places' && styles.tabActive]}>
                <Text style={[styles.tabText, tab === 'places' && styles.tabTextActive]}>共同足迹 {places.length}</Text>
              </Pressable>
            </View>

            {extrasLoading ? (
              <View style={styles.tabLoading}>
                <ActivityIndicator color={C.primary} />
                <Text style={styles.tabLoadingText}>加载中…</Text>
              </View>
            ) : tab === 'places' ? (
              places.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>{isSelf ? '你最近还没有打卡记录' : '对方最近还没有打卡记录'}</Text>
                </View>
              ) : (
                places.map((p, i) => (
                  <View key={i} style={styles.placeRow}>
                    <View style={styles.placeDot} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.placeName}>{p.place_name}</Text>
                      <Text style={styles.placeTime}>
                        {new Date(p.checked_at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      </Text>
                    </View>
                  </View>
                ))
              )
            ) : (
              posts.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>{isSelf ? '你还没有发布足迹' : '对方还没有发过朋友圈'}</Text>
                </View>
              ) : (
                posts.map((p) => (
                  <View key={p.id} style={styles.postCard}>
                    <Text style={styles.postTime}>
                      {new Date(p.created_at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </Text>
                    {p.body ? <Text style={styles.postBody}>{p.body}</Text> : null}
                    {p.imageUrls.length > 0 && <PhotoGallery urls={p.imageUrls}/>}
                    <View style={styles.postFooter}>
                      <Text style={styles.postFooterText}>❤️ {p.likeCount}</Text>
                      <Text style={styles.postFooterText}>💬 {p.comments.length}</Text>
                    </View>
                  </View>
                ))
              )
            )}
            {tab === "posts" && hasMorePosts && <Pressable disabled={moreLoading} onPress={() => { void loadMorePosts(); }} style={{padding:20,alignItems:"center"}}><Text>{postError || (moreLoading ? "正在加载…" : "查看更多足迹")}</Text></Pressable>}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "transparent" },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  cover: { height: 132, backgroundColor: C.primaryLight, borderBottomWidth: 1, borderColor: C.border, marginBottom: 14 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 18 },
  navBtn: { width: 50, height: 44, justifyContent: 'center' },
  navBtnRight: { alignItems: 'flex-end' },
  backText: { fontSize: 24, fontWeight: '900', color: C.primary },
  title: { fontSize: 18, fontWeight: '900', color: C.text },
  scrollContent: { paddingHorizontal: 18, paddingBottom: 40, paddingTop: 0 },
  hero: { alignItems: 'center', marginBottom: 20, backgroundColor: C.card, borderRadius: 3, borderWidth: 1, borderColor: C.border, padding: 22 },
  avatarImg: { width: 104, height: 104, borderRadius: 52, backgroundColor: C.avatarBg, marginBottom: 12, borderWidth: 4, borderColor: '#fff' },
  avatarPlaceholder: { width: 104, height: 104, borderRadius: 52, backgroundColor: C.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: 12, borderWidth: 4, borderColor: '#fff' },
  avatarPlaceholderText: { fontSize: 36, color: C.primary, fontWeight: '700' },
  name: { fontSize: 28, fontWeight: '900', color: C.text },
  bio: { marginTop: 8, fontSize: 14, color: C.text, textAlign: 'center', lineHeight: 20, paddingHorizontal: 20 },
  bioMuted: { marginTop: 8, fontSize: 13, color: C.muted, fontStyle: 'italic' },
  profileMetaRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 12 },
  profileMetaChip: { overflow: 'hidden', borderRadius: 12, backgroundColor: C.primaryBg, paddingHorizontal: 10, paddingVertical: 5, color: C.primary, fontSize: 12, fontWeight: '700' },
  heroActionRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  heroActionBtn: { borderRadius: 3, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, paddingHorizontal: 18, paddingVertical: 10 },
  heroActionText: { color: C.text, fontSize: 13, fontWeight: '800' },
  heroActionBtnPrimary: { borderRadius: 3, backgroundColor: C.primary, paddingHorizontal: 18, paddingVertical: 10 },
  heroActionTextPrimary: { color: '#fff', fontSize: 13, fontWeight: '800' },
  messageBtn: { marginTop: 16, borderRadius: 3, backgroundColor: C.primary, paddingHorizontal: 28, paddingVertical: 10 },
  messageBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },

  tabBar: { flexDirection: 'row', marginBottom: 12, backgroundColor: C.inputBg, borderRadius: 12, padding: 4 },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: 9 },
  tabActive: { backgroundColor: C.card, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2, elevation: 1 },
  tabText: { fontSize: 13, fontWeight: '600', color: C.muted },
  tabTextActive: { color: C.primary },

  tabLoading: { paddingVertical: 28, alignItems: 'center', gap: 8 },
  tabLoadingText: { fontSize: 12, color: C.muted },

  placeRow: { flexDirection: 'row', backgroundColor: C.card, borderRadius: 12, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: C.border, alignItems: 'center', gap: 10 },
  placeDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.primary },
  placeName: { fontSize: 14, fontWeight: '600', color: C.text },
  placeTime: { fontSize: 11, color: C.muted, marginTop: 2 },

  postCard: { backgroundColor: C.card, borderRadius: 3, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: C.border },
  postTime: { fontSize: 11, color: C.muted },
  postBody: { fontSize: 14, color: C.text, lineHeight: 21, marginTop: 6 },
  postImg: { width: 120, height: 120, borderRadius: 10, marginRight: 8, backgroundColor: C.avatarBg },
  postFooter: { flexDirection: 'row', gap: 16, marginTop: 10 },
  postFooterText: { fontSize: 12, color: C.muted, fontWeight: '600' },

  emptyBox: { padding: 20, alignItems: 'center', backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.border },
  emptyText: { fontSize: 13, color: C.muted },
  moreBtnText: { fontSize: 18, color: C.muted, fontWeight: '900', lineHeight: 18 },
  pressed: { opacity: 0.85 },
});
