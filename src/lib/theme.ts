/**
 * 全局共享主题 — 颜色 + 常用间距
 *
 * 之前每个 Screen 文件各自定义 C / colors 对象，硬编码同一套粉色系色值，
 * 改一个色要改 8 个文件。现在统一从 theme.ts 引用，改一处全局生效。
 */

export const C = {
  /** 页面底色（浅粉） */
  bg: '#FFF1F5',
  /** 卡片底色（白） */
  card: '#FFFFFF',
  /** 主色（深粉/玫红） */
  primary: '#DB2777',
  /** 主色深（用于阴影等） */
  primaryDark: '#BE185D',
  /** 正文色（近黑） */
  text: '#1C1917',
  /** 辅助/灰文字 */
  muted: '#8B6B78',
  /** 边框（淡粉） */
  border: '#FBCFE8',
  /** 输入框底色 */
  inputBg: '#FFF5F9',
  /** 占位符文字色 */
  placeholder: '#A89098',
  /** 成功色 */
  success: '#059669',
  /** 成功底色 */
  successBg: '#ECFDF5',
  /** 危险色 */
  danger: '#DC2626',
  /** 危险底色 */
  dangerBg: '#FEF2F2',
} as const;

/** 常用间距快捷值，避免到处 magic number */
export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

/** 登录后主卡片的 bloom 描边色 */
export const CARD_BLOOM_BORDER = '#F9A8D4';
export const CARD_BLOOM_BG = '#FFFBFC';

/** 花朵装饰色 */
export const FLOWER_ACCENT = '#E879A9';