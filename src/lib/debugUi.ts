/**
 * 调试 UI（🐞 按钮、设置里的「调试日志」）是否可见。
 *
 * 调试日志里有用户实时坐标且可一键 Share，生产包必须隐藏。
 * 只在开发构建（__DEV__）或显式设置 EXPO_PUBLIC_DEBUG_UI=1 的内测包里展示。
 */
export const SHOW_DEBUG_UI: boolean =
  (typeof __DEV__ !== 'undefined' && !!__DEV__) ||
  process.env.EXPO_PUBLIC_DEBUG_UI === '1' ||
  process.env.EXPO_PUBLIC_DEBUG_UI === 'true';
