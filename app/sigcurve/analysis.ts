import {z} from 'zod/v4';
import {AnalysisSpecSchema, type AnalysisResult, type AnalysisSpec, type DataTable} from '@sigcurve/stat-core';
import {listSelectableColumns} from '@sigcurve/web/components/modals/AnalyzeAndTableModals';

import {analyze,methods,oneWay,paired,variables} from './operationSchemas';
type Params=z.infer<typeof analyze>;
const includes=(items:readonly string[],key:string)=>items.includes(key);

export function availableMethods(t:DataTable) {
  const count=listSelectableColumns(t,'correlation').length;
  return methods[t.kind].filter(method=>{
    if (includes(variables,method)||includes(paired,method)||includes(oneWay,method)||method==='roc') return count>=2;
    if (method==='fisher_exact'&&t.kind==='contingency') return t.columns.length===2&&t.rowLabels.length===2;
    if (method==='nested_t'&&t.kind==='nested') return t.groups.length===2;
    return true;
  });
}

export function analysisSpec(t:DataTable,params:Params):AnalysisSpec {
  const {method,tail,alpha=0.05,hypotheticalMean,columns}=params;
  if (!includes(availableMethods(t),method)) throw Error('当前表的类型或列数不支持此方法。请先查看可用方法。');
  const allowed=(...fields:(keyof Params)[])=>{
    const bad=Object.keys(params).find(k=>k!=='method'&&!includes(fields,k));
    if (bad) throw Error(method+' 不支持参数 '+bad+'。');
  };
  const cols=listSelectableColumns(t,'correlation');
  const all=includes(variables,method)?cols:listSelectableColumns(t);
  const ids=columns?columns.map(index=>cols[index-1]?.id):all.map(c=>c.id);
  if (columns&&(new Set(ids).size!==ids.length||ids.some(id=>!all.some(c=>c.id===id))))
    throw Error('请按分析列编号选择有效且不重复的列。');
  const columnIds=columns?ids:undefined;
  if ((method==='roc'||includes(paired,method))&&ids.length!==2)
    throw Error('请明确指定两个分析列编号。');
  if ((includes(oneWay,method)||includes(variables,method))&&ids.length<2)
    throw Error('此方法至少需要两列。');
  const postHoc=params.postHoc?{method:params.postHoc,alpha,family:t.kind==='grouped'?'within_rows' as const:'all_pairs' as const}:undefined;
  if (postHoc) {
    const rank=method==='kruskal_wallis'||method==='friedman';
    if (rank!==(postHoc.method==='dunn')) throw Error('秩检验的事后比较请使用 Dunn。');
    if (postHoc.method==='games_howell'&&method!=='welch_anova'&&method!=='brown_forsythe')
      throw Error('Games–Howell 需要不等方差方差分析。');
    if (postHoc.method==='tukey'&&(method==='welch_anova'||method==='brown_forsythe'))
      throw Error('不等方差分析不适用 Tukey。');
  }
  let spec:AnalysisSpec;
  switch (method) {
    case 'descriptive':
      allowed('alpha','columns');
      spec={kind:method,columnIds,alpha,ciLevel:1-alpha};
      break;
    case 'assumptions':
      allowed('alpha','columns');
      spec={kind:method,columnIds,alpha};
      break;
    case 'rout': case 'grubbs':
      if(method==='rout')allowed('columns','qPercent');
      else allowed('columns','alpha');
      spec={kind:'outliers',method,columnIds,autoExclude:false,...(method==='rout'?{qPercent:params.qPercent??1}:{alpha})};
      break;
    case 'one_sample_t': case 'one_sample_wilcoxon':
      allowed('alpha','columns','tail','hypotheticalMean');
      if (hypotheticalMean===undefined) throw Error('单样本检验需要指定假设值 hypotheticalMean。');
      spec={kind:'one_sample_test',method:method==='one_sample_t'?method:'wilcoxon_signed_rank',hypotheticalMean,tail,columnIds,alpha};
      break;
    case 'student_t': case 'welch_t': case 'paired_t': case 'ratio_paired_t': case 'mann_whitney': case 'wilcoxon_signed_rank':
      allowed('alpha','columns','tail');
      spec={kind:'two_sample_test',method,alpha,tail,groupAId:ids[0],groupBId:ids[1]};
      break;
    case 'roc':
      allowed('alpha','columns');
      spec={kind:'roc',alpha,controlColumnId:ids[0],caseColumnId:ids[1],seMethod:'delong',direction:'auto'};
      break;
    case 'one_way_anova': case 'welch_anova': case 'brown_forsythe': case 'rm_one_way': case 'kruskal_wallis': case 'friedman':
      allowed('alpha','columns','postHoc');
      spec={kind:'one_way_anova',method:method==='one_way_anova'?'ordinary':method==='welch_anova'?'welch':method,columnIds,postHoc,alpha};
      break;
    case 'two_way_anova': case 'rm_row': case 'rm_column': case 'rm_both':
      allowed('alpha','postHoc');
      spec={kind:'two_way_anova',method:method==='two_way_anova'?'ordinary_type3':method,postHoc,alpha};
      break;
    case 'reml_mixed':
      allowed('alpha','postHoc');
      spec={kind:'reml_mixed',design:'two_way_rm_row',dfMethod:'satterthwaite',postHoc,alpha};
      break;
    case 'nested_t': case 'nested_one_way_anova':
      allowed('alpha','postHoc');
      spec={kind:'nested_model',method,postHoc,alpha};
      break;
    case 'fisher_exact': case 'chi_square': case 'chi_square_trend':
      allowed('alpha');
      spec={kind:'contingency',method,alpha};
      break;
    case 'log_rank': case 'gehan_breslow_wilcoxon': case 'log_rank_trend':
      allowed('alpha');
      spec={kind:'survival',comparisonTest:method,alpha};
      break;
    case 'pearson': case 'spearman': case 'kendall':
      allowed('alpha','columns','fdrAdjust');
      spec={kind:'correlation',columnIds,method,alpha,fdrAdjust:params.fdrAdjust??true};
      break;
    case 'pca':
      allowed('columns','standardize','maxComponents');
      if (params.maxComponents&&params.maxComponents>ids.length) throw Error('主成分个数不能超过所选变量数。');
      spec={kind:'pca',columnIds,standardize:params.standardize??true,maxComponents:params.maxComponents};
      break;
    default:
      allowed('alpha','columns','weighting','ciMethod','robustLoss');
      spec={kind:'nonlinear_regression',equationId:method,seriesIds:columnIds,alpha,
        ciMethod:params.ciMethod??'profile_likelihood',weighting:params.weighting??'none',robustLoss:params.robustLoss??'none'};
  }
  // Remove absent optional fields. SigCurve's persisted workspace must remain valid JSON.
  return AnalysisSpecSchema.parse(JSON.parse(JSON.stringify(spec)));
}

// Retain the engine's actual estimates. Keep large per-point arrays out of the
// assistant context, and flag any limited arrays instead of implying completeness.
const detail=new Set(['methodSignature','curvePoints','residuals','qqPoints','scores','loadings','sampleLabels',
  'covarianceMatrix','correlationMatrix','rMatrix','pMatrix','nMatrix','qMatrix','points','steps','riskTable']);
export function compactResult(result:AnalysisResult,limit=8) {
  let truncated=false;
  const json=JSON.stringify(result,(key,value)=>{
    if (detail.has(key))return undefined;
    if (Array.isArray(value)&&value.length>limit){truncated=true;return value.slice(0,limit);}
    return value;
  });
  return {...JSON.parse(json),...(truncated?{truncated:true}:{})};
}

// Use the values from the completed native snapshot, never re-fit or round them here.
export function resultText(r:AnalysisResult) {
  const lines:string[]=[];
  const number=(v:number|null|undefined)=>Number.isFinite(v)?String(v):'不可用';
  const test=(t:{statisticName:string;statistic:number;pValue:number})=>t.statisticName+' = '+number(t.statistic)+'，p = '+number(t.pValue);
  switch (r.kind) {
    case 'descriptive':
      for (const g of r.groups) lines.push(g.groupName+'（n = '+g.n+'）\n均值 '+number(g.mean)+'，SD '+number(g.sd)+'，SEM '+number(g.sem)+'，中位数 '+number(g.median));
      break;
    case 'two_sample_test':
      lines.push(r.groupAName+' 与 '+r.groupBName+'（n = '+r.nA+'、'+r.nB+'）',test(r),r.differenceLabel+' = '+number(r.difference));
      break;
    case 'one_sample_test':
      for (const g of r.results) lines.push(g.groupName+' · '+test(g));
      break;
    case 'one_way_anova': lines.push(test(r.omnibus));break;
    case 'two_way_anova':
      for (const g of r.effects) if (g.pValue!==undefined) lines.push(g.label+' · F = '+number(g.f)+'，p = '+number(g.pValue));
      break;
    case 'assumptions':
      for (const g of r.perGroup) {
        const tests=[['Shapiro-Wilk',g.shapiroWilk],['D’Agostino-Pearson',g.dagostinoPearson],['Anderson-Darling',g.andersonDarling]] as const;
        lines.push(g.groupName+'（n = '+g.n+'）'+tests.flatMap(([label,t])=>t?[label+' p = '+number(t.pValue)]:[]).join('，'));
      }
      for (const [label,t] of Object.entries(r.homoscedasticity??{})) if(t)lines.push(label+' · p = '+number(t.pValue));
      break;
    case 'outliers':
      for (const g of r.perGroup) lines.push(g.groupName+' · 标记 '+g.detected.filter(p=>p.flagged).length+' 个点，未自动排除。');
      break;
    case 'correlation':
      for (const p of r.pairs) lines.push(p.varAName+'、'+p.varBName+' · 相关系数 '+number(p.r)+'，p = '+number(p.pValue));
      break;
    case 'pca': lines.push('各主成分的方差解释比例为 '+r.varianceExplained.map(number).join('、'));break;
    case 'nonlinear_regression':
      for (const f of r.fits) lines.push(f.seriesName+' · '+(f.converged?'R² = '+number(f.rSquared)+'\n'+f.parameters.map(p=>p.name+' = '+number(p.value)).join('，'):'没有收敛。'));
      break;
    case 'nested_model': lines.push(test(r.fixedEffect),'ICC = '+number(r.icc));break;
    case 'reml_mixed':
      if (!r.converged)lines.push('没有收敛。');
      for (const e of r.fixedEffects) lines.push(e.source+' · F = '+number(e.f)+'，p = '+number(e.pValue));
      break;
    case 'contingency': lines.push('n = '+r.totalN+'，p = '+number(r.pValue));break;
    case 'survival':
      for (const c of r.curves)lines.push(c.armName+' · 事件 '+c.nEvents+'，中位生存时间 '+number(c.medianSurvival));
      if (r.comparison)lines.push(r.comparison.test+' · p = '+number(r.comparison.pValue));
      break;
    case 'roc':
      for (const c of r.curves)lines.push(c.name+' · AUC = '+number(c.auc)+'，p = '+number(c.pValue));
      break;
  }
  if ('postHoc' in r&&r.postHoc) for (const c of r.postHoc.comparisons)
    lines.push(c.groupAName+' 与 '+c.groupBName+' · '+r.postHoc.method+' '+(c.isQValue?'q':'校正 p')+' = '+number(c.adjustedPValue));
  if (!lines.length)return '当前分析没有可报告的结果。';
  return [...lines.slice(0,10),...(lines.length>10?['这里只显示部分结果，完整内容见统计结果页。']:[])].join('\n');
}
