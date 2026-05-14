import { useCallback, type Dispatch } from 'react';
import { Alert } from 'react-native';
import { supabase } from '../../lib/supabase';
import { mapLoginError, mapRegisterError, ensureProfile } from '../../lib/authErrors';
import { clearHubCache } from '../../lib/hubCache';
import { clearMatchesCache } from '../../lib/matchesCache';
import { clearMessagesCache } from '../../lib/messagesCache';
import { prewarmSavedPlans, getStaleSavedPlans, clearSavedPlansCache } from '../../lib/savedPlansCache';
import type { NavigationAction } from '../../navigation/navigationReducer';
import type { AuthedScreen } from '../../navigation/types';
import type { AuthFormMode } from './useAuthForm';

export function useAuthActions(input: {
  email: string;
  password: string;
  displayName: string;
  authUserId: string | null;
  setMode: (m: AuthFormMode) => void;
  setFormError: (v: string | null) => void;
  setLoading: (v: boolean) => void;
  setPassword: (v: string) => void;
  setDisplayName: (v: string) => void;
  navigateTo: (s: AuthedScreen) => void;
  dispatch: Dispatch<NavigationAction>;
  resetNavigationForLogout: () => void;
}) {
  const {
    email,
    password,
    displayName,
    authUserId,
    setMode,
    setFormError,
    setLoading,
    setPassword,
    setDisplayName,
    navigateTo,
    dispatch,
    resetNavigationForLogout,
  } = input;

  const handleRegister = useCallback(async () => {
    setFormError(null);
    if (!email || !password) {
      setFormError('请填写邮箱和密码');
      return;
    }
    const name = (displayName.trim() || email.split('@')[0]) as string;
    setLoading(true);
    try {
      const { data: authData, error: authError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { user_name: name } },
      });
      if (authError) {
        const mapped = mapRegisterError(authError);
        setFormError(`${mapped.title}：${mapped.message}`);
        return;
      }
      const uid = authData.user?.id;
      const session = authData.session;
      if (uid && session) {
        const { error: pErr } = await supabase
          .from('profiles')
          .upsert([{ id: uid, user_name: name }], { onConflict: 'id' });
        if (pErr) {
          setFormError(`资料保存失败：${pErr.message}`);
          return;
        }
      }
      setFormError(null);
      if (uid && !session) {
        Alert.alert('请查收邮件', '账号已创建。验证邮箱后登录一次，即可自动补全资料。');
      } else {
        Alert.alert('注册成功', '你可以继续使用应用，或重新登录。');
      }
      setPassword('');
      setDisplayName('');
      setMode('login');
    } catch (e: unknown) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [email, password, displayName, setFormError, setLoading, setPassword, setDisplayName, setMode]);

  const handleLogin = useCallback(async () => {
    setFormError(null);
    if (!email || !password) {
      setFormError('请填写邮箱和密码');
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        const mapped = mapLoginError(error);
        setFormError(`${mapped.title}：${mapped.message}`);
        return;
      }
      const uid = data.user?.id;
      if (!uid) {
        setFormError('登录失败：未返回用户信息，请重试。');
        return;
      }
      const metaName = (data.user?.user_metadata as { user_name?: string } | undefined)?.user_name;
      const fallbackName = metaName || email.split('@')[0];
      const { error: pErr } = await ensureProfile(uid, fallbackName);
      if (pErr) {
        setFormError(`资料同步失败：${pErr.message}`);
        return;
      }
      setFormError(null);
      setPassword('');
      navigateTo('hub');
    } catch (e: unknown) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [email, password, setFormError, setLoading, setPassword, navigateTo]);

  const openSavedPlans = useCallback(async () => {
    if (!authUserId) return;
    const cached = getStaleSavedPlans(authUserId);
    if (cached) {
      dispatch({ type: 'setSavedPlans', plans: cached });
      navigateTo('savedPlans');
      prewarmSavedPlans(authUserId, { force: true })
        .then((plans) => dispatch({ type: 'setSavedPlans', plans }))
        .catch(() => {});
      return;
    }
    const plans = await prewarmSavedPlans(authUserId);
    dispatch({ type: 'setSavedPlans', plans });
    navigateTo('savedPlans');
  }, [authUserId, dispatch, navigateTo]);

  const handleLogout = useCallback(async () => {
    setLoading(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) Alert.alert('退出失败', error.message);
      else {
        setFormError(null);
        dispatch({ type: 'setSettingsOpen', open: false });
        resetNavigationForLogout();
        navigateTo('hub');
        clearHubCache();
        clearMatchesCache();
        clearMessagesCache();
        clearSavedPlansCache();
      }
    } finally {
      setLoading(false);
    }
  }, [setLoading, setFormError, dispatch, resetNavigationForLogout, navigateTo]);

  /**
   * 应用内账号删除（Apple 5.1.1(v) 强制）。
   * 二次确认后调 Edge Function `delete-account`，成功后等同 logout 清缓存 + 回登录页。
   */
  const handleDeleteAccount = useCallback(async () => {
    return new Promise<void>((resolve) => {
      Alert.alert(
        '确认注销账号？',
        '注销后将永久删除你的资料、计划、打卡、动态、聊天记录与匹配，且无法恢复。',
        [
          { text: '取消', style: 'cancel', onPress: () => resolve() },
          {
            text: '永久注销',
            style: 'destructive',
            onPress: async () => {
              setLoading(true);
              try {
                const { error } = await supabase.functions.invoke('delete-account');
                if (error) {
                  Alert.alert('注销失败', error.message || '请稍后重试');
                  return;
                }
                // 成功后服务端 session 已被吊销，但本地 storage 还留着，主动 signOut 一次清干净
                await supabase.auth.signOut().catch(() => {});
                setFormError(null);
                dispatch({ type: 'setSettingsOpen', open: false });
                resetNavigationForLogout();
                navigateTo('hub');
                clearHubCache();
                clearMatchesCache();
                clearMessagesCache();
                clearSavedPlansCache();
                Alert.alert('账号已注销', '你的所有数据已删除，感谢一路相伴。');
              } finally {
                setLoading(false);
                resolve();
              }
            },
          },
        ],
      );
    });
  }, [setLoading, setFormError, dispatch, resetNavigationForLogout, navigateTo]);

  return { handleRegister, handleLogin, handleLogout, handleDeleteAccount, openSavedPlans };
}
