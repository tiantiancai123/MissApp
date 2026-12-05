/** 全局视觉主题：旧报纸：泛黄纸底、炭黑油墨与褪色砖红。 */
export const C = {
  bg: '#F2E8D3',
  card: 'rgba(255,250,237,0.90)',
  // Sheets need a solid surface so text on the underlying page cannot show through.
  modal: '#FFF8E9',
  navBg: '#FFFFFF',
  navText: '#111111',
  navActive: '#111111',
  navActiveBg: 'transparent',
  primary: '#713342',
  primaryDark: '#50232F',
  text: '#30291F',
  muted: '#726453',
  border: '#B8A78A',
  inputBg: 'rgba(235,222,197,0.48)',
  placeholder: '#8D7D68',
  success: '#587B66',
  successBg: '#EDF3EA',
  danger: '#B45151',
  dangerBg: '#FCEFED',
  primaryLight: '#EAD5D3',
  primaryBg: '#F0E1DB',
  avatarBg: '#DCCBAA',
  skeletonBg: '#E7DCC4',
  dangerBorder: '#EBCBC5',
  dangerText: '#973F43',
  successBorder: '#CBDCCB',
  successDark: '#47654F',
  successTagBg: '#DFEADC',
  peach: '#EADBC0',
  sage: '#DDDCC4',
} as const;

export const SPACING = {
  xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32,
} as const;
export const CARD_BLOOM_BORDER = C.border;
export const CARD_BLOOM_BG = C.card;
export const FLOWER_ACCENT = C.primary;

export const PAPER_SERIF = "serif";
