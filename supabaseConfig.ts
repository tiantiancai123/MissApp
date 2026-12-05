// 香港反向代理（Caddy → ddnvnfwszgtcfznrhqyu.supabase.co）：国内直连 *.supabase.co 会被拦
const SUPABASE_URL_FALLBACK = 'https://api.saoirse.asia';
const SUPABASE_ANON_KEY_FALLBACK = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRkbnZuZndzemd0Y2Z6bnJocXl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ5MzEyOTIsImV4cCI6MjA5MDUwNzI5Mn0.aSKc1oim6ewWZgbcLvgawopxUAtZd6JxO6DSoXKNU3Y';

const env = typeof process !== 'undefined' ? process.env : undefined;

export const SUPABASE_URL =
  env?.EXPO_PUBLIC_SUPABASE_URL?.trim() ||
  env?.SUPABASE_URL?.trim() ||
  SUPABASE_URL_FALLBACK;

export const SUPABASE_ANON_KEY =
  env?.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
  env?.SUPABASE_ANON_KEY?.trim() ||
  SUPABASE_ANON_KEY_FALLBACK;
