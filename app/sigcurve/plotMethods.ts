import {z} from 'zod/v4';
import type {ToolOperation} from '../shared/bridge';

const label=z.string().min(1).max(200).regex(/\S/);
const chart={
  title:z.string().max(200).optional(), xTitle:z.string().max(200).optional(), yTitle:z.string().max(200).optional(),
  representation:z.enum(['points_mean_sd','points_mean_sem','points_median_iqr','bar_points_sd','bar_points_sem',
    'bar_only','box_points','violin_points','raincloud','before_after']).optional(),
  errorBar:z.enum(['sd','sem','ci95','iqr','range','none']).optional(),
  palette:z.enum(['okabe_ito','viridis','nature_npg','science_aaas','lancet','prism_classic','tol_bright','grayscale']).optional(),
  legend:z.boolean().optional(), widthMm:z.number().min(20).max(600).optional(),heightMm:z.number().min(20).max(600).optional(),
  autoBrackets:z.boolean().optional(),showConfidenceBands:z.boolean().optional(),
  xScale:z.enum(['linear','log10','log2','ln']).optional(),yScale:z.enum(['linear','log10','log2','ln']).optional(),
};
export const makePlot=z.strictObject({...chart,name:label.optional(),analysis:label.optional()});
export const updatePlot=z.strictObject({...chart,plot:label.optional()});

export const statsPlotMethods:ToolOperation[]=([
  ['stats_create_plot','按当前表创建新图。可指定图名和同表的分析名称或 ID。',makePlot],
  ['stats_update_plot','修改图形。plot 为名称或 ID，默认当前关联图。只修改明确给出的属性。',updatePlot],
] as const).map(([name,description,schema])=>({name,description,inputSchema:z.toJSONSchema(schema,{target:'draft-7'})}));
