import type { BackgroundSetting } from '../../shared/types'
import { presetRenderTokens, type GradientPresetId, type PresetRenderTokens } from './themePresetRender'

export type { GradientPresetId } from './themePresetRender'

export type ThemeGradientPreset = PresetRenderTokens & {
  id: GradientPresetId
  label: string
  description: string
  light: BackgroundSetting
  dark: BackgroundSetting
  cardBackgroundOpacity: number
  cardTextColor: string
  siteTitleColor: string
}

// Positions, colors and fade distances remain preset data; the CSS layer syntax
// has one owner. The resulting strings match the previously stored backgrounds.
function gradient(spots: Array<{ at: string; color: string; fade: number }>, linear: string): string {
  return [
    ...spots.map((spot) => `radial-gradient(circle at ${spot.at}, ${spot.color}, transparent ${spot.fade}%)`),
    `linear-gradient(${linear})`,
  ].join(', ')
}

const clearTealLightGradient = gradient([
  { at: '16% 12%', color: 'rgba(56, 189, 248, 0.5)', fade: 42 },
  { at: '84% 20%', color: 'rgba(45, 212, 191, 0.44)', fade: 44 },
  { at: '50% 96%', color: 'rgba(125, 211, 252, 0.34)', fade: 48 },
], '135deg, #f0fafe 0%, #e6f6f4 48%, #edf3fb 100%')

const clearTealDarkGradient = gradient([
  { at: '16% 12%', color: 'rgba(34, 211, 238, 0.4)', fade: 46 },
  { at: '84% 22%', color: 'rgba(20, 184, 166, 0.32)', fade: 48 },
  { at: '50% 96%', color: 'rgba(59, 130, 246, 0.28)', fade: 52 },
], '135deg, #04141f 0%, #082431 50%, #0b1c30 100%')

const mistSlateLightGradient = gradient([
  { at: '18% 14%', color: 'rgba(134, 239, 172, 0.4)', fade: 42 },
  { at: '78% 18%', color: 'rgba(147, 197, 253, 0.45)', fade: 44 },
  { at: '60% 94%', color: 'rgba(203, 213, 225, 0.5)', fade: 48 },
], '145deg, #f2f9f4 0%, #e9f2f6 46%, #f2efe9 100%')

const mistSlateDarkGradient = gradient([
  { at: '18% 12%', color: 'rgba(74, 222, 128, 0.28)', fade: 44 },
  { at: '78% 18%', color: 'rgba(56, 189, 248, 0.3)', fade: 46 },
  { at: '58% 94%', color: 'rgba(148, 163, 184, 0.22)', fade: 50 },
], '145deg, #0a1712 0%, #12242e 48%, #1a1f27 100%')

const coralSkyLightGradient = gradient([
  { at: '14% 14%', color: 'rgba(251, 113, 133, 0.4)', fade: 42 },
  { at: '84% 18%', color: 'rgba(56, 189, 248, 0.4)', fade: 44 },
  { at: '50% 96%', color: 'rgba(153, 246, 228, 0.44)', fade: 48 },
], '140deg, #fef4f9 0%, #f0f9ff 50%, #effcf5 100%')

const coralSkyDarkGradient = gradient([
  { at: '16% 14%', color: 'rgba(251, 113, 133, 0.34)', fade: 46 },
  { at: '82% 22%', color: 'rgba(34, 211, 238, 0.3)', fade: 48 },
  { at: '48% 94%', color: 'rgba(16, 185, 129, 0.24)', fade: 52 },
], '140deg, #1d0f1a 0%, #131b2e 52%, #071a22 100%')

const sageGraphiteLightGradient = gradient([
  { at: '18% 14%', color: 'rgba(163, 230, 53, 0.32)', fade: 42 },
  { at: '78% 20%', color: 'rgba(45, 212, 191, 0.32)', fade: 44 },
  { at: '60% 94%', color: 'rgba(203, 213, 225, 0.52)', fade: 50 },
], '145deg, #f3faf1 0%, #eaf4ee 46%, #f0f3f8 100%')

const sageGraphiteDarkGradient = gradient([
  { at: '18% 14%', color: 'rgba(132, 204, 22, 0.26)', fade: 44 },
  { at: '78% 22%', color: 'rgba(45, 212, 191, 0.26)', fade: 48 },
  { at: '58% 94%', color: 'rgba(148, 163, 184, 0.2)', fade: 52 },
], '145deg, #0c150e 0%, #16211d 48%, #191d2a 100%')

const lumenAmberLightGradient = gradient([
  { at: '16% 14%', color: 'rgba(252, 211, 77, 0.46)', fade: 42 },
  { at: '84% 18%', color: 'rgba(125, 211, 252, 0.38)', fade: 44 },
  { at: '54% 94%', color: 'rgba(249, 168, 212, 0.26)', fade: 48 },
], '145deg, #fffaf0 0%, #f2f9ff 50%, #f7fbef 100%')

const lumenAmberDarkGradient = gradient([
  { at: '16% 14%', color: 'rgba(245, 158, 11, 0.32)', fade: 46 },
  { at: '84% 20%', color: 'rgba(14, 165, 233, 0.28)', fade: 48 },
  { at: '56% 94%', color: 'rgba(244, 63, 94, 0.2)', fade: 52 },
], '145deg, #1c1408 0%, #17222e 50%, #1d1a14 100%')

const emberNightLightGradient = gradient([
  { at: '16% 14%', color: 'rgba(248, 113, 113, 0.34)', fade: 42 },
  { at: '82% 20%', color: 'rgba(45, 212, 191, 0.34)', fade: 44 },
  { at: '56% 94%', color: 'rgba(253, 186, 116, 0.3)', fade: 48 },
], '145deg, #fdf6f4 0%, #eff8f7 48%, #fdf3ec 100%')

const emberNightDarkGradient = gradient([
  { at: '16% 14%', color: 'rgba(248, 113, 113, 0.36)', fade: 46 },
  { at: '82% 22%', color: 'rgba(45, 212, 191, 0.3)', fade: 48 },
  { at: '54% 94%', color: 'rgba(251, 191, 36, 0.2)', fade: 52 },
], '145deg, #1e0d10 0%, #14202a 50%, #081619 100%')

const violetDawnLightGradient = gradient([
  { at: '16% 12%', color: 'rgba(196, 181, 253, 0.55)', fade: 44 },
  { at: '84% 18%', color: 'rgba(244, 114, 182, 0.36)', fade: 44 },
  { at: '54% 96%', color: 'rgba(165, 213, 252, 0.44)', fade: 50 },
], '145deg, #faf8ff 0%, #f2edfe 48%, #f6f4ff 100%')

const violetDawnDarkGradient = gradient([
  { at: '16% 12%', color: 'rgba(167, 139, 250, 0.42)', fade: 46 },
  { at: '84% 20%', color: 'rgba(236, 72, 153, 0.28)', fade: 48 },
  { at: '54% 96%', color: 'rgba(56, 189, 248, 0.24)', fade: 52 },
], '145deg, #150f2b 0%, #201640 50%, #131a33 100%')

const oceanDepthsLightGradient = gradient([
  { at: '16% 12%', color: 'rgba(56, 189, 248, 0.5)', fade: 44 },
  { at: '84% 18%', color: 'rgba(45, 212, 191, 0.42)', fade: 46 },
  { at: '52% 96%', color: 'rgba(147, 197, 253, 0.46)', fade: 50 },
], '145deg, #eff9ff 0%, #e7f5fe 46%, #e9f9f8 100%')

const oceanDepthsDarkGradient = gradient([
  { at: '16% 12%', color: 'rgba(14, 165, 233, 0.44)', fade: 48 },
  { at: '84% 20%', color: 'rgba(20, 184, 166, 0.32)', fade: 48 },
  { at: '52% 96%', color: 'rgba(59, 130, 246, 0.3)', fade: 54 },
], '145deg, #041828 0%, #06304a 50%, #0a2038 100%')

const auroraBorealisLightGradient = gradient([
  { at: '16% 12%', color: 'rgba(163, 230, 53, 0.4)', fade: 42 },
  { at: '84% 18%', color: 'rgba(45, 212, 191, 0.42)', fade: 44 },
  { at: '54% 96%', color: 'rgba(216, 180, 254, 0.44)', fade: 50 },
], '145deg, #f5fdf2 0%, #eafaf3 48%, #f4f0ff 100%')

const auroraBorealisDarkGradient = gradient([
  { at: '16% 12%', color: 'rgba(132, 204, 22, 0.34)', fade: 46 },
  { at: '84% 18%', color: 'rgba(45, 212, 191, 0.34)', fade: 48 },
  { at: '54% 96%', color: 'rgba(168, 85, 247, 0.3)', fade: 52 },
], '145deg, #06201b 0%, #093231 50%, #1b1638 100%')

const citrusSunsetLightGradient = gradient([
  { at: '16% 12%', color: 'rgba(252, 211, 77, 0.5)', fade: 44 },
  { at: '84% 18%', color: 'rgba(251, 113, 133, 0.4)', fade: 44 },
  { at: '54% 96%', color: 'rgba(254, 215, 170, 0.5)', fade: 50 },
], '145deg, #fffcef 0%, #fff1e0 50%, #fff5ec 100%')

const citrusSunsetDarkGradient = gradient([
  { at: '16% 12%', color: 'rgba(245, 158, 11, 0.38)', fade: 46 },
  { at: '84% 18%', color: 'rgba(244, 63, 94, 0.32)', fade: 48 },
  { at: '54% 96%', color: 'rgba(249, 115, 22, 0.26)', fade: 52 },
], '145deg, #241404 0%, #2e1a0e 50%, #250f0e 100%')

const roseOrbitLightGradient = gradient([
  { at: '16% 12%', color: 'rgba(244, 114, 182, 0.44)', fade: 44 },
  { at: '84% 18%', color: 'rgba(192, 132, 252, 0.4)', fade: 44 },
  { at: '54% 96%', color: 'rgba(253, 186, 116, 0.36)', fade: 50 },
], '145deg, #fef5fb 0%, #fbeffe 48%, #fff4ec 100%')

const roseOrbitDarkGradient = gradient([
  { at: '16% 12%', color: 'rgba(236, 72, 153, 0.38)', fade: 46 },
  { at: '84% 18%', color: 'rgba(168, 85, 247, 0.34)', fade: 48 },
  { at: '54% 96%', color: 'rgba(249, 115, 22, 0.22)', fade: 52 },
], '145deg, #250f22 0%, #301339 50%, #291612 100%')

const indigoNoirLightGradient = gradient([
  { at: '16% 12%', color: 'rgba(129, 140, 248, 0.48)', fade: 44 },
  { at: '84% 18%', color: 'rgba(96, 165, 250, 0.42)', fade: 46 },
  { at: '54% 96%', color: 'rgba(165, 180, 252, 0.44)', fade: 50 },
], '145deg, #f5f7ff 0%, #ecf0ff 48%, #f3f4ff 100%')

const indigoNoirDarkGradient = gradient([
  { at: '16% 12%', color: 'rgba(99, 102, 241, 0.46)', fade: 48 },
  { at: '84% 18%', color: 'rgba(59, 130, 246, 0.34)', fade: 48 },
  { at: '54% 96%', color: 'rgba(139, 92, 246, 0.3)', fade: 54 },
], '145deg, #0d1130 0%, #141c4d 50%, #191638 100%')

const terracottaDuneLightGradient = gradient([
  { at: '16% 12%', color: 'rgba(251, 146, 60, 0.42)', fade: 44 },
  { at: '84% 18%', color: 'rgba(217, 119, 6, 0.3)', fade: 46 },
  { at: '54% 96%', color: 'rgba(190, 242, 100, 0.32)', fade: 50 },
], '145deg, #fff8f0 0%, #fdf0e0 50%, #f5f5e6 100%')

const terracottaDuneDarkGradient = gradient([
  { at: '16% 12%', color: 'rgba(234, 88, 12, 0.36)', fade: 46 },
  { at: '84% 18%', color: 'rgba(202, 138, 4, 0.3)', fade: 48 },
  { at: '54% 96%', color: 'rgba(132, 204, 22, 0.2)', fade: 52 },
], '145deg, #281608 0%, #2e2010 50%, #1c2418 100%')

type GradientPresetStyle = {
  lightMask: number
  darkMask: number
  cardBackgroundOpacity: number
}

function createGradientPreset(
  id: GradientPresetId,
  label: string,
  description: string,
  lightValue: string,
  darkValue: string,
  style: GradientPresetStyle,
): ThemeGradientPreset {
  return {
    ...presetRenderTokens[id],
    id,
    label,
    description,
    light: { type: 'gradient', value: lightValue, blur: 0, mask: style.lightMask, maskColor: '#ffffff' },
    dark: { type: 'gradient', value: darkValue, blur: 0, mask: style.darkMask, maskColor: '#000000' },
    cardBackgroundOpacity: style.cardBackgroundOpacity,
    cardTextColor: '',
    siteTitleColor: '',
  }
}

type FlatPresetColors = {
  page: string
  darkPage: string
}

function createFlatPreset(
  id: GradientPresetId,
  label: string,
  description: string,
  colors: FlatPresetColors,
): ThemeGradientPreset {
  return {
    ...presetRenderTokens[id],
    id, label, description,
    light: { type: 'color', value: colors.page, blur: 0, mask: 0, maskColor: '#ffffff' },
    dark: { type: 'color', value: colors.darkPage, blur: 0, mask: 0, maskColor: '#000000' },
    cardBackgroundOpacity: 0.9, cardTextColor: '', siteTitleColor: '',
  }
}

export const gradientPresets: ThemeGradientPreset[] = [
  createFlatPreset('paper-sage', '纸页鼠尾草', '暖白纸张与鼠尾草绿，安静自然。', {
    page: '#e8f0e3', darkPage: '#20261f',
  }),
  createFlatPreset('paper-clay', '温暖陶土', '淡陶土与暖灰，柔和而有人情味。', {
    page: '#f1e2de', darkPage: '#2a211f',
  }),
  createFlatPreset('paper-wheat', '澄澈秋麦', '奶油纸色与麦穗金，温暖但不过亮。', {
    page: '#f2e8d6', darkPage: '#29251d',
  }),
  createFlatPreset('paper-slate', '静谧海岩', '清浅海岩蓝灰，适合长时间浏览。', {
    page: '#e0ebf0', darkPage: '#20272b',
  }),
  createFlatPreset('paper-pine', '森林深处', '低饱和松林绿，沉稳专注。', {
    page: '#e3ecdf', darkPage: '#1d241c',
  }),
  createFlatPreset('paper-sakura', '樱落粉黛', '克制的樱粉与暖灰，轻柔不甜腻。', {
    page: '#f3e1e7', darkPage: '#2b2024',
  }),
  createFlatPreset('paper-lavender', '静谧薰衣', '灰紫与雾白构成的低刺激色系。', {
    page: '#e9e5f3', darkPage: '#25222e',
  }),
  createFlatPreset('paper-indigo', '深海墨蓝', '偏灰的墨蓝背景，清晰理性。', {
    page: '#dbeaff', darkPage: '#1d222a',
  }),
  createFlatPreset('paper-amber', '晨光琥珀', '暖白与柔和琥珀，明亮且舒适。', {
    page: '#f4e6c8', darkPage: '#29241b',
  }),
  createGradientPreset('clear-teal', '清透蓝绿', '清爽的蓝绿冷调，玻璃卡片映出水色高光。', clearTealLightGradient, clearTealDarkGradient, { lightMask: 0.06, darkMask: 0.12, cardBackgroundOpacity: 0.42 }),
  createGradientPreset('mist-slate', '晨雾石青', '石青与浅绿的柔和薄雾，安静而不寡淡。', mistSlateLightGradient, mistSlateDarkGradient, { lightMask: 0.08, darkMask: 0.14, cardBackgroundOpacity: 0.42 }),
  createGradientPreset('coral-sky', '珊瑚晴空', '珊瑚、天空蓝和薄荷绿的轻快组合，明亮有活力。', coralSkyLightGradient, coralSkyDarkGradient, { lightMask: 0.06, darkMask: 0.14, cardBackgroundOpacity: 0.44 }),
  createGradientPreset('sage-graphite', '鼠尾草石墨', '低饱和绿与石墨灰，耐看的日常工作配色。', sageGraphiteLightGradient, sageGraphiteDarkGradient, { lightMask: 0.08, darkMask: 0.14, cardBackgroundOpacity: 0.42 }),
  createGradientPreset('lumen-amber', '琥珀晨光', '琥珀暖光配天空蓝高光，明亮但不刺眼。', lumenAmberLightGradient, lumenAmberDarkGradient, { lightMask: 0.07, darkMask: 0.14, cardBackgroundOpacity: 0.46 }),
  createGradientPreset('ember-night', '余烬夜航', '余烬红与海松绿对撞，深色模式层次分明。', emberNightLightGradient, emberNightDarkGradient, { lightMask: 0.08, darkMask: 0.13, cardBackgroundOpacity: 0.44 }),
  createGradientPreset('violet-dawn', '紫晶破晓', '薰衣草紫与玫瑰高光，冷暖分明且克制。', violetDawnLightGradient, violetDawnDarkGradient, { lightMask: 0.06, darkMask: 0.12, cardBackgroundOpacity: 0.44 }),
  createGradientPreset('ocean-depths', '深海蔚蓝', '高辨识度的湛蓝与海松绿，像清澈的深海水面。', oceanDepthsLightGradient, oceanDepthsDarkGradient, { lightMask: 0.06, darkMask: 0.12, cardBackgroundOpacity: 0.42 }),
  createGradientPreset('aurora-borealis', '极光苔原', '酸橙、青绿与淡紫的极光层次，玻璃折射感最强。', auroraBorealisLightGradient, auroraBorealisDarkGradient, { lightMask: 0.08, darkMask: 0.13, cardBackgroundOpacity: 0.42 }),
  createGradientPreset('citrus-sunset', '柑橘日落', '琥珀、珊瑚与奶油底色，日落般的暖色选择。', citrusSunsetLightGradient, citrusSunsetDarkGradient, { lightMask: 0.08, darkMask: 0.14, cardBackgroundOpacity: 0.46 }),
  createGradientPreset('rose-orbit', '玫瑰星轨', '洋红、紫罗兰和杏色点光，柔和浪漫。', roseOrbitLightGradient, roseOrbitDarkGradient, { lightMask: 0.07, darkMask: 0.13, cardBackgroundOpacity: 0.44 }),
  createGradientPreset('indigo-noir', '靛蓝秘境', '靛蓝与电光蓝构建冷静有纵深的夜间氛围。', indigoNoirLightGradient, indigoNoirDarkGradient, { lightMask: 0.06, darkMask: 0.12, cardBackgroundOpacity: 0.42 }),
  createGradientPreset('terracotta-dune', '陶土沙丘', '陶土、赭金与苔绿的自然土色，低刺激暖调。', terracottaDuneLightGradient, terracottaDuneDarkGradient, { lightMask: 0.08, darkMask: 0.14, cardBackgroundOpacity: 0.44 }),
]
