import { useState } from 'react';

export type AuthFormMode = 'login' | 'register';

/** 登录/注册表单本地状态（与导航、Session 无关）。 */
export function useAuthForm() {
  const [mode, setMode] = useState<AuthFormMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  return {
    mode,
    setMode,
    email,
    setEmail,
    password,
    setPassword,
    displayName,
    setDisplayName,
    loading,
    setLoading,
    formError,
    setFormError,
  };
}
