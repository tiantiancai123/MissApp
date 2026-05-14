export function validateEnv(env) {
  const required = ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY'];
  const optional = ['SUPABASE_URL', 'SUPABASE_ANON_KEY'];

  const missing = required.filter((name) => !env[name]);
  const legacyPresent = optional.filter((name) => !!env[name]);
  const appEnv = env.EXPO_PUBLIC_APP_ENV || 'development';
  const sentryDsn = env.EXPO_PUBLIC_SENTRY_DSN;
  const warnings = [];

  if (appEnv === 'production' && !sentryDsn) {
    warnings.push('EXPO_PUBLIC_SENTRY_DSN is recommended in production.');
  }
  if (appEnv === 'production' && !env.EXPO_PUBLIC_PRIVACY_POLICY_URL?.trim()) {
    warnings.push('EXPO_PUBLIC_PRIVACY_POLICY_URL is recommended in production (app store review).');
  }
  if (appEnv === 'production' && !env.EXPO_PUBLIC_TERMS_URL?.trim()) {
    warnings.push('EXPO_PUBLIC_TERMS_URL is recommended in production (registration agreement link).');
  }

  const sampleRateRaw = env.EXPO_PUBLIC_SENTRY_TRACES_SAMPLE_RATE;
  if (sampleRateRaw) {
    const n = Number(sampleRateRaw);
    if (!Number.isFinite(n) || n < 0 || n > 1) {
      warnings.push('EXPO_PUBLIC_SENTRY_TRACES_SAMPLE_RATE should be a number between 0 and 1.');
    }
  }

  return {
    ok: missing.length === 0,
    missing,
    legacyPresent,
    warnings,
  };
}

export function runEnvCheck(env, io = console) {
  const result = validateEnv(env);
  if (!result.ok) {
    io.error('Missing required environment variables:');
    for (const name of result.missing) io.error(`- ${name}`);
    io.error('');
    io.error('Set them in your shell, CI secrets, or EAS env before release.');
    return 1;
  }

  if (result.legacyPresent.length > 0) {
    io.warn(
      `Warning: legacy env vars detected (${result.legacyPresent.join(', ')}). Prefer EXPO_PUBLIC_* names.`,
    );
  }
  if (result.warnings.length > 0) {
    for (const warning of result.warnings) io.warn(`Warning: ${warning}`);
  }

  io.log('Environment check passed.');
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const code = runEnvCheck(process.env, console);
  process.exit(code);
}
