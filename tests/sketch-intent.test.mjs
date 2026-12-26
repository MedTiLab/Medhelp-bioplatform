import test from 'node:test';
import assert from 'node:assert/strict';
import {isDiagramRequest,diagramPlan} from '../app/shared/diagram.ts';
import {drawingPlan} from '../app/frame/sketchPlan.ts';

test('指定主题的新图进入规划，改字、问答、读取、导出和否定不会自动替换画板',()=>{
  for(const text of ['给我做一个肺癌的机制图。','给我做一个肝癌的机制图。','画一个肺癌','画一张水循环示意图','帮我创建一张观察流程示意图','Draw a diagram of a neuron'])
    assert.ok(isDiagramRequest(text),text);
  for(const text of ['打开示意图','保存这幅机制图','导出示意图','画板上有什么','做了什么','看看机制图','给我解释刚才的流程图',
    '请把“甲→乙”改为“甲→丙”','请勿绘制 A→B','只解释 A→B','这张图的 A→B 表示什么','删除这张机制图','如何画一个肺癌的机制图？','不要画新图','请只读图层']){
    assert.equal(isDiagramRequest(text),false,text);
    assert.equal(drawingPlan(text),undefined,text);
  }
});

test('整图的每一个阶段和路径都需要完整的三段内容',()=>{
  const plan={title:'T',stages:['A|a|T cell','B|b|B cell'],mechanisms:[]};
  assert.deepEqual(diagramPlan.parse(plan),plan);
  for(const bad of ['A|a','A||b','A|a|b|c'])assert.equal(diagramPlan.safeParse({...plan,stages:[...plan.stages,bad]}).success,false);
});
