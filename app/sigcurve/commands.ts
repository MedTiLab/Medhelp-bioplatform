// SigCurve's own offline command parser, the one behind its native assistant.
import { FILLER } from '../shared/commands';

interface Intent { matched: boolean; actionKind: string; title: string }
let parse: (text: string) => Intent = () => ({ matched: false, actionKind: 'unknown', title: '' }), execute: (text: string) => void = () => {};
export function shareExecutor(parser: (text: string) => any, executor: (text: string) => void) { parse = parser; execute = executor; }

// The parser only reads English, so say the same thing with the words it listens for.
const WORDS: [RegExp, string][] = [
  [/自动分析/g, 'auto analyze'], [/审稿(检查)?/g, 'peer review'], [/检查图|检查.{0,3}图|图.{0,2}检查/g, 'critique figure'], [/分屏/g, 'split view'], [/[深暗]色(模式|主题)?/g, 'dark mode'], [/[浅亮]色(模式|主题)?/g, 'light mode'],
  [/单因素/g, '1-way'], [/[双两二]因素/g, '2-way'], [/重复测量/g, 'repeated measures'], [/嵌套/g, 'nested'], [/方差分析/g, 'anova'], [/比值配对/g, 'ratio paired'], [/非配对|独立样本/g, 'unpaired'], [/配对/g, 'paired'], [/t\s*检验/gi, 't-test'],
  [/卡方(检验)?/g, 'chi-square'], [/生存(曲线|分析)?/g, 'kaplan-meier'], [/相关(性|系数|矩阵)?(分析)?/g, 'pearson'], [/主成分(分析)?/g, 'pca'], [/正态性?(检验)?|方差齐性?/g, 'normality'], [/描述性?统计/g, 'descriptive'], [/异常值|离群[值点]/g, 'outlier'],
  [/剂量反应|量效/g, 'dose-response'], [/米氏方程|酶动力学/g, 'michaelis-menten'], [/单相衰减|半衰期/g, 'one-phase decay'], [/拟合|曲线/g, 'fit'],
  [/配色|颜色/g, 'palette'], [/灰度|灰阶|黑白/g, 'grayscale'], [/色盲|色觉/g, 'colorblind'], [/误差[线棒]/g, 'error bars'], [/置信区间/g, '95% ci'], [/标准误差?/g, 'sem'], [/标准差/g, 'sd'], [/四分位(距|数)?/g, 'iqr'],
  [/显著性(标注|标记|括号|星号)?|星号|括号/g, 'brackets'], [/小提琴/g, 'violin'], [/箱[线式型]/g, 'box plot'], [/云雨/g, 'raincloud'], [/前后对照/g, 'before-after'], [/仅柱[形状]|只[要留]柱[形状]/g, 'bar only'], [/柱[形状]/g, 'bar points'], [/散点/g, 'points mean'],
  [/单栏/g, '1-col'], [/双栏/g, '2-col'], [/导出|导到/g, 'export'], [/不要|隐藏|去掉|关闭|取消/g, 'hide'], [/显示|加上?|开启/g, 'show'],
];

/** A sentence for SigCurve's parser, or null when too much of what was said would be ignored. */
export function understand(text: string): { text: string; intent: Intent } | null {
  let said = text;
  for (const [zh, en] of WORDS) said = said.replace(zh, ` ${en} `);
  const rest = (said.replace(FILLER, '').match(/[\u4e00-\u9fff]/g) ?? []).length, all = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  if (all && rest > all * 0.34) return null;
  said = said.replace(/[\u4e00-\u9fff，。！？、“”]+/g, ' ');
  if (/palette/.test(said)) said = said.replace(/nature(?!\s*npg)/i, 'nature npg').replace(/science(?!\s*aaas)/i, 'science aaas');
  const intent = parse(said.trim());
  return intent.matched && intent.actionKind !== 'unknown' ? { text: said.trim(), intent } : null;
}
export const runIntent = (text: string) => execute(text);
