const url =
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  'https://ddnvnfwszgtcfznrhqyu.supabase.co';
const anonKey =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRkbnZuZndzemd0Y2Z6bnJocXl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ5MzEyOTIsImV4cCI6MjA5MDUwNzI5Mn0.aSKc1oim6ewWZgbcLvgawopxUAtZd6JxO6DSoXKNU3Y';

if (!url || !anonKey) {
  throw new Error(
    '缺少 Supabase 配置：请在 .env 或构建环境中设置 EXPO_PUBLIC_SUPABASE_URL 与 EXPO_PUBLIC_SUPABASE_ANON_KEY',
  );
}

export const SUPABASE_URL = url;
export const SUPABASE_ANON_KEY = anonKey;