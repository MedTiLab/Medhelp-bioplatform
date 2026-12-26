import {z} from 'zod/v4';
import type {ToolOperation} from '../shared/bridge';

import {statsPlotMethods} from './plotMethods.ts';

const basic=['descriptive','assumptions','rout','grubbs'] as const;
export const paired=['student_t','welch_t','paired_t','ratio_paired_t','mann_whitney','wilcoxon_signed_rank'] as const;
export const oneWay=['one_way_anova','welch_anova','brown_forsythe','kruskal_wallis','rm_one_way','friedman'] as const;
export const variables=['pearson','spearman','kendall','pca'] as const;
const fits=['linear','quadratic','cubic','deming','passing_bablok','one_phase_decay','two_phase_decay',
  'one_phase_association','exponential_growth','log_inhibitor_4pl','log_agonist_4pl','asymmetric_5pl','michaelis_menten'] as const;
const comparisons=['one_sample_t','one_sample_wilcoxon',...paired,'roc',...oneWay] as const;
export const methods={
  column:[...basic,...comparisons,...variables],
  multiple_variables:[...basic,...comparisons.filter(m=>m!=='rm_one_way'&&m!=='friedman'),...variables],
  xy:[...basic,...variables,...fits],
  grouped:[...basic,'two_way_anova','rm_row','rm_column','rm_both','reml_mixed'],
  nested:[...basic,'nested_t','nested_one_way_anova'],
  contingency:['fisher_exact','chi_square','chi_square_trend'],
  survival:['log_rank','gehan_breslow_wilcoxon','log_rank_trend'],
  parts_of_whole:['descriptive'],
} as const;
type Method = (typeof methods)[keyof typeof methods][number];

export const analyze=z.strictObject({
  method:z.enum([...new Set(Object.values(methods).flat())] as Method[]),
  columns:z.array(z.int().positive()).min(1).max(64).optional().describe('分析列从 1 起，按 analysisColumns 顺序。XY 的 X 列只用于相关和 PCA。'),
  alpha:z.number().gt(0).lt(1).optional(),
  tail:z.enum(['two_sided','greater','less']).optional(),
  hypotheticalMean:z.number().optional(),
  postHoc:z.enum(['tukey','games_howell','dunn','bonferroni','sidak','holm_sidak']).optional(),
  qPercent:z.number().gt(0).max(50).optional().describe('ROUT 的 Q 百分数'),
  fdrAdjust:z.boolean().optional(),
  standardize:z.boolean().optional(),
  maxComponents:z.int().positive().max(64).optional(),
  weighting:z.enum(['none','1/Y','1/Y2','1/X','1/X2','1/SD2']).optional(),
  ciMethod:z.enum(['profile_likelihood','asymptotic']).optional(),
  robustLoss:z.enum(['none','huber','lorentzian','tukey']).optional(),
});

export const csv=z.strictObject({
  table:z.string().min(3).max(3000000),
  name:z.string().min(1).max(120).regex(/\S/).optional(),
  chart:z.enum(['bar','line','scatter','heatmap']).optional(),
});

const label=z.string().min(1).max(200).regex(/\S/);
export const cell=z.union([z.number(),z.null(),label]);
const rows=z.array(z.array(cell).min(1).max(64)).min(1).max(500);
export const create=z.strictObject({
  name:label,kind:z.enum(['column','xy','multiple_variables','grouped','nested','contingency','survival']).optional(),
  columns:z.array(label).min(1).max(64), rows,
  replicates:z.int().min(1).max(6).optional().describe('XY、分组表或嵌套表中每组的重复列数。默认 1。'),
});
export const selection=z.strictObject({analysis:label.optional()});
export const results=selection.extend({format:z.enum(['text','json']).optional()});
export const selectTable=z.strictObject({table:label});
export const append=z.strictObject({rows});
export const edit=z.strictObject({row:z.int().positive(),column:z.int().positive(),value:cell});
export const read=z.strictObject({start:z.int().positive().optional(),count:z.int().min(1).max(50).optional()});
export const readData=z.strictObject({table:label.optional()});
const operation=(name:string,description:string,schema:z.ZodObject,readOnly=false):ToolOperation=>{
  const {$schema,...inputSchema}=z.toJSONSchema(schema,{target:'draft-7'});
  return {name,description,inputSchema,...(readOnly?{readOnly}: {})};
};
export const operations=[
  operation('stats_plot_table','用带列名的 CSV 或制表符分隔的数值表新建表和图。首列为文本时按分类标签画柱状图。bar 画柱状图，line 和 scatter 首列为 X，heatmap 会计算 Pearson 相关。',csv),
  operation('stats_read_data','按表名或 ID 读取数据、关联分析和结果、Methods 及图形。省略 table 时读取当前表。',readData,true),
  operation('stats_create_table','新建表，保留原表。columns 是列名，rows 逐行填数字，空值用 null。默认 column。XY 首列为 X。grouped、contingency 首列为行名。XY、grouped 和 nested 每组填一个列名和 replicates 个值。nested 每个子列是独立样本，行是重复观测。survival 每组填一个列名，值为时间和事件 0/1。',create),
  operation('stats_select_table','按表名或 ID 切换表。重名时请用 ID。',selectTable),
  operation('stats_read_rows','按网格顺序读取当前表原始数据。从第 start 行开始，默认第 1 行。',read,true),
  operation('stats_append_rows','在当前表末尾追加行，按网格列顺序填写，缺失用 null。保留原记录。',append),
  operation('stats_set_cell','替换当前表中已有单元格。行、列从 1 起，含行名列和展开的重复列。用 null 清空数值。',edit),
  operation('stats_analyze','在当前表新增统计分析，保留已有结果。按 availableMethods 选方法。两组比较须指定列或恰有两组。单样本检验请给 hypotheticalMean。',analyze),
  operation('stats_results','读取指定分析的结果摘要。analysis 为名称或 ID，默认当前分析。format 可选 text 或 json。',results,true),
  operation('stats_methods','读取 SigCurve 原文 Methods。analysis 为名称或 ID，默认当前分析。',selection,true),
  ...statsPlotMethods,
];
