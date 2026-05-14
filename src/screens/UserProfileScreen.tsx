import React, { useEffect, useState } from 'react';
import { ActivityIndicator, InteractionManager, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from '../components/CachedImage';
import { supabase } from '../lib/supabase';
import { loadProfile, profileFromHeroPrefetch, type Profile, type ProfileHeroPrefetch } from '../lib/profileApi';
import { loadEnrichedPosts, type EnrichedPost } from '../lib/footprintsApi';
import { ModerationActionsModal } from '../components/ModerationActionsModal';
import { C } from '../lib/theme';

type Props = {
  userId: string;
  currentUserId?: string;
  onBack: () => void;
  /** Feed 等处点进来的资料快照 → 抬头区瞬时渲染，再等下方 Tab 数据 */
  initialHero?: ProfileHeroPrefetch | null;
};

type RecentPlace = { place_name: string; checked_at: string };

export function UserProfileScreen({ userId, currentUserId, onBack, initialHero }: Props) {
  const [profile, setProfile] = useState<Profile | null>(() => profileFromHeroPrefetch(userId, initialHero));
  const [places, setPlaces] = useState<RecentPlace[]>([]);
  const [posts, setPosts] = useState<EnrichedPost[]>([]);
  const [extrasLoading, setExtrasLoading] = useState(true);

  const [tab, setTab] = useState<'places' | 'posts'>('places');
  const [moderationOpen, setModerationOpen] = useState(false);

  const showModerationEntry = !!currentUserId && currentUserId !== userId;

  useEffect(() => {
    let alive = true;
    const task = InteractionManager.runAfterInteractions(() => {
      (async () => {
        setExtrasLoading(true);
        try {
          const sevenDaysAgo = new Date();
          sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

          const [{ profile: p }, chkRes, { posts: userPosts }] = await Promise.all([
            loadProfile(supabase, userId),
            supabase
              .from('checkins')
              .select('place_name, checked_at')
              .eq('user_id', userId)
              .not('plan_location_id', 'is', null)
              .gte('checked_at', sevenDaysAgo.toISOString())
              .order('checked_at', { ascending: false })
              .limit(20),
            loadEnrichedPosts(supabase, currentUserId || userId, 'user', userId),
          ]);
          if (!alive) return;

          setProfile(p);
          setPlaces((chkRes.data || []) as RecentPlace[]);
          setPosts(userPosts);
        } finally {
          if (alive) setExtrasLoading(false);
        }
      })();
    });
    return () => { alive = false; task.cancel(); };
  }, [userId, currentUserId]);

  const hidden = profile?.visibility === 'hidden';

  return (
    <View style={styles.root}>
      <View style={styles.topBar}>
        <Pressable onPress={onBack} hitSlop={8} style={({ pressed }) => [pressed && styles.pressed]}>
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <Text style={styles.title}>个人主页</Text>
        {showModerationEntry ? (
          <Pressable
            onPress={() => setModerationOpen(true)}
            hitSlop={10}
            accessibilityLabel="举报或屏蔽该用户"
            style={({ pressed }) => [pressed && styles.pressed, { width: 50, alignItems: 'flex-end' }]}
          >
            <Text style={styles.moreBtnText}>⋯</Text>
          </Pressable>
        ) : (
          <View style={{ width: 50 }} />
        )}
      </View>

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

      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
        <View style={styles.hero}>
          {profile?.avatar_url ? (
            <Image source={{ uri: profile.avatar_url }} style={styles.avatarImg} />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Text style={styles.avatarPlaceholderText}>
                {(profile?.user_name || '?').slice(0, 1).toUpperCase()}
              </Text>
            </View>
          )}
          <Text style={styles.name}>{profile?.user_name || '用户'}</Text>
          {profile?.bio ? <Text style={styles.bio}>{profile.bio}</Text> : <Text style={styles.bioMuted}>这个人还没写签名～</Text>}
        </View>

        {hidden ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>对方处于隐身模式，主页内容不可见 🙈</Text>
          </View>
        ) : (
          <>
            <View style={styles.tabBar}>
              <Pressable onPress={() => setTab('places')} style={[styles.tab, tab === 'places' && styles.tabActive]}>
                <Text style={[styles.tabText, tab === 'places' && styles.tabTextActive]}>去过的地方 ({places.length})</Text>
              </Pressable>
              <Pressable onPress={() => setTab('posts')} style={[styles.tab, tab === 'posts' && styles.tabActive]}>
                <Text style={[styles.tabText, tab === 'posts' && styles.tabTextActive]}>朋友圈 ({posts.length})</Text>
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
                  <Text style={styles.emptyText}>对方最近还没有打卡记录</Text>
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
                  <Text style={styles.emptyText}>对方还没有发过朋友圈</Text>
                </View>
              ) : (
                posts.map((p) => (
                  <View key={p.id} style={styles.postCard}>
                    <Text style={styles.postTime}>
                      {new Date(p.created_at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </Text>
                    {p.body ? <Text style={styles.postBody}>{p.body}</Text> : null}
                    {p.imageUrls.length > 0 && (
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
                        {p.imageUrls.map((url) => (
                          <Image key={url} source={{ uri: url }} style={styles.postImg} />
                        ))}
                      </ScrollView>
                    )}
                    <View style={styles.postFooter}>
                      <Text style={styles.postFooterText}>❤️ {p.likeCount}</Text>
                      <Text style={styles.postFooterText}>💬 {p.comments.length}</Text>
                    </View>
                  </View>
                ))
              )
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16 },
  backText: { fontSize: 16, fontWeight: '600', color: C.primary },
  title: { fontSize: 18, fontWeight: '700', color: C.text },
  hero: { alignItems: 'center', marginBottom: 20 },
  avatarImg: { width: 96, height: 96, borderRadius: 48, backgroundColor: '#F3E8FF', marginBottom: 12 },
  avatarPlaceholder: { width: 96, height: 96, borderRadius: 48, backgroundColor: '#FBCFE8', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  avatarPlaceholderText: { fontSize: 36, color: C.primary, fontWeight: '700' },
  name: { fontSize: 20, fontWeight: '700', color: C.text },
  bio: { marginTop: 8, fontSize: 14, color: C.text, textAlign: 'center', lineHeight: 20, paddingHorizontal: 20 },
  bioMuted: { marginTop: 8, fontSize: 13, color: C.muted, fontStyle: 'italic' },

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

  postCard: { backgroundColor: C.card, borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: C.border },
  postTime: { fontSize: 11, color: C.muted },
  postBody: { fontSize: 14, color: C.text, lineHeight: 21, marginTop: 6 },
  postImg: { width: 120, height: 120, borderRadius: 10, marginRight: 8, backgroundColor: '#F3E8FF' },
  postFooter: { flexDirection: 'row', gap: 16, marginTop: 10 },
  postFooterText: { fontSize: 12, color: C.muted, fontWeight: '600' },

  emptyBox: { padding: 20, alignItems: 'center', backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.border },
  emptyText: { fontSize: 13, color: C.muted },
  moreBtnText: { fontSize: 22, color: C.muted, fontWeight: '700', lineHeight: 22 },
  pressed: { opacity: 0.85 },
});
