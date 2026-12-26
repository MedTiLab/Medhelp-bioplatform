// Exercise the real SigCurve store and worker without a model or user projects.
import assert from 'node:assert/strict';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {startPiFixture} from './pi-fixture.mjs';

const fixture=await startPiFixture();
let browser;
try{
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({viewport:{width:1512,height:950},locale:'zh-CN',serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(15000);
  await page.addInitScript(()=>{
    if(window!==top)return;
    Object.defineProperty(window,'bioplatform',{set(host){
      const attach=host.attach;
      host.attach=function(id,api){
        if(id==='sigcurve')window.stats=api;
        return attach.call(this,id,api);
      };
      Object.defineProperty(window,'bioplatform',{value:host});
    },configurable:true});
  });
  await page.goto(fixture.origin+'/?tool=sigcurve');
  await page.waitForFunction(()=>window.stats?.inspect()?.result);
  const frame=page.frameLocator('iframe:not([inert])');
  const inspect=()=>page.evaluate(()=>window.stats.inspect());
  const request=(name,args={})=>page.evaluate(([name,args])=>window.stats.invoke('stats_'+name,args),[name,args]);
  const invoke=async (name,args={})=>(await request(name,args)).text;
  const entries=await page.evaluate(()=>window.stats.operations());
  assert.equal(new Set(entries.map(t=>t.name)).size,12);
  assert.deepEqual(entries.filter(t=>t.readOnly).map(t=>t.name).sort(),
    ['stats_methods','stats_read_data','stats_read_rows','stats_results']);
  for(const entry of entries){
    assert.equal(entry.inputSchema.type,'object');
    assert.equal(entry.inputSchema.additionalProperties,false);
  }
  const original=await inspect();
  assert.equal(original.result.kind,'nonlinear_regression');
  assert.equal(original.table.kind,'xy');
  const data={name:'Trial 01',columns:['Ctrl','Drug B','Drug C'],rows:[[1,2,5],[2,3,6],[3,4,7],[4,7,10]]};
  await invoke('create_table',data);
  await frame.getByTestId('data-grid').filter({hasText:'Drug B'}).waitFor();
  const created=await inspect();
  assert.deepEqual(created.table.columns,data.columns);
  assert.deepEqual(created.table.rows,data.rows);
  assert.equal(created.tables.length,original.tables.length+1);
  assert.ok(created.availableMethods.includes('welch_t'));
  assert.ok(!created.result);
  for(const [op,args] of [
    ['create_table',data],['create_table',{...data,name:'Other',columns:['X','X','B']}],
    ['append_rows',{rows:[[4,3,1],[2,1]]}],['set_cell',{row:0,column:1,value:9}],
    ['set_cell',{row:2,column:4,value:9}],['set_cell',{row:2,column:2,value:'4.9'}],
    ['analyze',{method:'student_t'}],['analyze',{method:'welch_t',columns:[1,1]}],
    ['analyze',{method:'pca',alpha:0.01}],['analyze',{method:'fisher_exact'}],
    ['analyze',{method:'descriptive',unexpected:true}],['update_plot',{errorBar:'sem'}],
    ['plot_table',{table:'A,B\n1,2\n3,no'}],['plot_table',{table:'A,A\n1,2'}],
    ['plot_table',{table:'A,B\n1,2\n3'}],['plot_table',{table:'A,B\n1,2',name:data.name}],
    ['plot_table',{table:'A\n1\n2',chart:'line'}],['read_data',{table:'Unavailable'}],
  ])await assert.rejects(invoke(op,args));
  assert.deepEqual(await inspect(),created);

  await invoke('append_rows',{rows:[[5,9,null],[6,14,15]]});
  await invoke('set_cell',{row:5,column:3,value:12});
  assert.deepEqual(JSON.parse(await invoke('read_rows',{start:5})).rows,[[5,9,12],[6,14,15]]);
  await invoke('set_cell',{row:1,column:1,value:123});
  assert.equal((await inspect()).table.rows[0][0],123);
  await page.evaluate(()=>window.stats.undo());
  await page.waitForFunction(()=>!window.stats.inspect().computing&&window.stats.inspect().table.rows[0][0]===1);
  const covered=new Set();
  const analyze=async(method,args={})=>{
    await invoke('analyze',{method,...args});
    const s=await inspect();
    assert.ok(s.result&&s.methods,method);
    assert.equal(s.analysis.sourceId,s.table.id);
    assert.equal(s.methods,await invoke('methods'));
    covered.add(method);
    return s;
  };
  const desc=await analyze('descriptive');
  assert.equal(desc.result.groups[0].mean,3.5);
  assert.equal(desc.result.groups[0].n,6);
  await frame.getByTestId('analysis-view').filter({hasText:'Ctrl'}).waitFor();
  const t=await analyze('welch_t',{columns:[1,3],alpha:0.01,tail:'less'});
  assert.equal(t.result.groupBName,'Drug C');
  assert.equal(t.result.alpha,0.01);
  assert.equal(t.result.tail,'less');
  assert.ok(t.result.pValue>=0&&t.result.pValue<=1);
  assert.equal(JSON.parse(await invoke('results',{analysis:desc.analysis.id,format:'json'})).groups[0].mean,3.5);
  assert.ok((await invoke('results')).includes('p = '+t.result.pValue));
  for(const method of ['student_t','paired_t','ratio_paired_t','mann_whitney','wilcoxon_signed_rank','roc'])
    await analyze(method,{columns:[1,2]});
  await analyze('assumptions');
  await analyze('one_sample_t',{hypotheticalMean:2,columns:[1]});
  await analyze('one_sample_wilcoxon',{hypotheticalMean:2,columns:[1]});
  await analyze('grubbs');
  await analyze('rout',{qPercent:2});
  const kw=await analyze('kruskal_wallis',{postHoc:'dunn'});
  assert.equal(kw.result.postHoc.comparisons.length,3);
  await analyze('welch_anova',{postHoc:'games_howell'});
  await analyze('brown_forsythe');
  await analyze('friedman');
  await analyze('rm_one_way');
  const anova=await analyze('one_way_anova',{postHoc:'tukey'});
  assert.equal(anova.result.postHoc.method,'tukey');
  assert.ok(anova.result.omnibus.pValue>=0);
  await invoke('create_plot',{title:'Trial plot',representation:'bar_points_sem',legend:true,yTitle:'Readout'});
  const chart=(await inspect()).plot;
  assert.deepEqual(chart.analysisIds,[anova.analysis.id]);
  assert.equal(chart.errorBar,'sem');
  await invoke('update_plot',{title:'New plot',representation:'violin_points',palette:'viridis',widthMm:108});
  const edited=(await inspect()).plot;
  assert.equal(edited.title,'New plot');
  assert.equal(edited.yTitle,'Readout');
  assert.equal(edited.widthMm,108);
  assert.equal(edited.representation,'violin_points');
  assert.equal(edited.id,chart.id);
  await frame.locator('svg [data-role="violin"]').first().waitFor({state:'attached'});

  await invoke('create_table',{...data,name:'Features',kind:'multiple_variables'});
  const pearson=await analyze('pearson',{fdrAdjust:true});
  assert.equal(pearson.result.pairs.length,3);
  await analyze('spearman');
  await analyze('kendall');
  await analyze('pca',{standardize:true,maxComponents:2});
  await invoke('create_table',{name:'Pairs',kind:'xy',columns:['Time','Response'],rows:[[1,3],[2,5],[3,7.2],[4,9],[5,11]]});
  const fit=await analyze('linear',{ciMethod:'asymptotic'});
  assert.ok(fit.result.fits[0].converged);
  assert.ok(fit.result.fits[0].rSquared>0.99);
  for(const method of ['quadratic','cubic','deming','passing_bablok'])
    await analyze(method,{ciMethod:'asymptotic'});
  await invoke('create_table',{name:'Fit',kind:'xy',columns:['X','Response'],rows:[
    [0.1,1],[0.2,1.5],[0.4,3.1],[0.5,3.8],[0.8,5.4],[1,6.1],[1.4,7.2],[2,7.8],[3,8.2],[4,8.6],
  ]});
  for(const method of ['one_phase_decay','two_phase_decay','one_phase_association','exponential_growth',
    'log_inhibitor_4pl','log_agonist_4pl','asymmetric_5pl','michaelis_menten']){
    const s=await analyze(method,{ciMethod:'asymptotic'});
    assert.equal(s.analysis.spec.equationId,method);
    assert.equal(s.result.fits.length,1);
  }
  await invoke('create_table',{name:'Groups',kind:'grouped',replicates:2,columns:['Phase','A','B'],rows:[['I',1,4,2,5],['II',2,3,5,6],['III',5,4,10,12]]});
  await analyze('two_way_anova');
  for(const method of ['rm_row','rm_column','rm_both','reml_mixed'])await analyze(method);
  await invoke('create_table',{name:'Nested',kind:'nested',replicates:3,columns:['A','B'],
    rows:[[1,3,5,7,9,12],[2,3,6,7,10,13],[2,4,5,8,10,11]]});
  await analyze('nested_t');
  await analyze('nested_one_way_anova');
  await invoke('create_table',{name:'Counts',kind:'contingency',columns:['Status','A','B'],rows:[['I',5,4],['II',3,8]]});
  await assert.rejects(invoke('set_cell',{row:1,column:2,value:1.2}));
  await analyze('fisher_exact');
  await analyze('chi_square');
  await analyze('chi_square_trend');
  await invoke('create_table',{name:'Records',kind:'survival',columns:['A','B'],rows:[[1,1,2,1],[4,1,6,1],[5,0,7,0]]});
  await analyze('log_rank');
  await analyze('gehan_breslow_wilcoxon');
  await analyze('log_rank_trend');
  await invoke('select_table',{table:original.table.id});
  assert.deepEqual((await inspect()).table,original.table);
  await invoke('select_table',{table:data.name});
  assert.equal((await inspect()).table.rowCount,6);
  assert.deepEqual([...covered].sort(),entries.find(e=>e.name==='stats_analyze').inputSchema.properties.method.enum.sort());
  const snapshot=await inspect();
  const first=await request('plot_table',{table:'"Arm, A",Arm B\n1,4\n2,5\n3,NA',chart:'bar'});
  assert.match(first.picture,/^data:image\/png;base64,iVBORw0KGgo/);
  assert.deepEqual(first.details.table.columns,['Arm, A','Arm B']);
  assert.deepEqual(first.details.table.rows,[[1,4],[2,5],[3,null]]);
  assert.equal(first.details.plot.representation,'bar_points_sd');
  const prior=await request('read_data',{table:created.table.id});
  assert.deepEqual(prior.details.table.rows.slice(0,4),data.rows);
  assert.equal(prior.details.analyses.find(a=>a.id===desc.analysis.id).result.groups[0].mean,3.5);
  assert.equal(prior.details.analyses.find(a=>a.id===t.analysis.id).methods,t.methods);
  assert.equal((await inspect()).activeId,first.details.plot.id);
  await page.evaluate(()=>window.stats.undo());
  await page.waitForFunction(id=>!window.stats.inspect().computing&&!window.stats.inspect().plots.some(p=>p.id===id),first.details.plot.id);
  assert.equal((await inspect()).tableCount,snapshot.tableCount);
  assert.equal((await inspect()).plotCount,snapshot.plotCount);
  const grouped=await request('plot_table',{table:'Sample,Ctrl,Value\n样本 α,1,2\n样本 β,3,4'});
  assert.equal(grouped.details.plot.kind,'grouped');
  assert.deepEqual(grouped.details.table.columns,['Sample','Ctrl','Value']);
  assert.deepEqual(grouped.details.table.rows,[['样本 α',1,2],['样本 β',3,4]]);
  await frame.locator('svg text').filter({hasText:'样本 α'}).first().waitFor();
  for(const chart of ['line','scatter','heatmap',undefined]){
    const reply=await request('plot_table',{table:'Time\tResponse\n1\t2\n2\t6\n3\t7\n4\t10',chart});
    assert.equal(reply.details.plot.kind,chart==='heatmap'?'heatmap':'xy');
    assert.match(reply.picture,/^data:image\/png;base64,iVBORw0KGgo/);
    const fresh=(await request('read_data')).details;
    assert.equal(fresh.plots[0].id,reply.details.plot.id);
    assert.equal(fresh.table.id,reply.details.table.id);
    if (chart==='heatmap')assert.equal(fresh.analyses[0].result.kind,'correlation');
  }
  assert.deepEqual(errors,[]);
  console.log('统计原生表格、追加与编辑、撤销、参数校验、'+covered.size+' 种分析、结果、Methods、CSV 作图、读回及选表通过。');
}finally{
  await browser?.close();
  await fixture.close();
}
