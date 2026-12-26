import type {CopilotRun,NativeCopilot} from '../shared/bridge';
import {findHost} from '../shared/bridge';
import {applyMcpDocSync,docStore,studio,openDocInNewTab} from '@figsmith/web/state/studio';
import {encodeCanonical,parseStrict} from '@figsmith/web/scene/canonical';
import {validateDoc} from '@figsmith/web/scene/validate';
import {emptyDoc,makeText,insertEdits} from '@figsmith/web/scene/factory';
import {applyEdits} from '@figsmith/web/scene/store';
import type {Pathway} from '../shared/pathway';
import {creditFor,ensureIconSvg,hydrateWebCatalog,retainPlacedIconSvg} from '@figsmith/web/catalog/catalog';
import type {CopilotPromptRequest,CopilotPromptResponse,CopilotProvidersReport} from '@figsmith/web/bridge/platform';
import {read} from './draw';
import {completeConnectors,placeLabels} from './pathwayLabels';

type Report=CopilotProvidersReport&{available:boolean};
async function call<T>(payload:unknown,signal?:AbortSignal):Promise<T>{
  const response=await fetch('/__bp/figsmith/copilot',{method:'POST',signal,credentials:'omit',redirect:'error',
    headers:{'Content-Type':'application/json','X-BP-Action':'copilot'},body:JSON.stringify(payload)});
  const result=await response.json().catch(()=>null);
  if(!response.ok||!result)throw Error(result?.error||'FigSmith Copilot 服务未启动。');
  return result;
}
export function detectNative(signal?:AbortSignal){
  return call<Report>({op:'detect',privacyTier:studio.get().privacyTier},signal);
}
let submit:Parameters<NativeCopilot['listen']>[0]|undefined;
export function submitDrawer(request:CopilotPromptRequest){
  if(!submit||!submit(request.prompt,prepareRun(request)))return false;
  studio.set({aiDrawerOpen:false});
  return true;
}

// The native editor, not the CLI transcript, decides whether the returned
// document is a valid figure. Reject stale, empty, or wrong-tab changes.
function prepareRun(request:CopilotPromptRequest):CopilotRun{
  const before=studio.get(),doc=docStore.doc,revision=docStore.rev;
  return {
    label:'FigSmith Copilot · '+(request.provider==='codex'?'Codex CLI':'Claude Code'),
    async execute(signal,access,sharePage){
      const check=()=>{
        signal.throwIfAborted();
        const now=studio.get();
        if(before.activeTabId!==now.activeTabId||docStore.doc!==doc||revision!==docStore.rev||
          before.privacyTier!==now.privacyTier||!findHost()||window.frameElement?.hasAttribute('inert'))
          throw Error('画板、工具或隐私设置已变化，未应用 Copilot 的修改。');
      };
      check();
      const attach=sharePage&&before.hasActiveDoc&&before.view==='studio';
      const result=await call<CopilotPromptResponse>({op:'run',access,sharePage,
        request:{...request,privacyTier:before.privacyTier,hasImageAttachment:/data:image\//i.test(request.prompt),
          ...(attach?{activeDocJson:encodeCanonical(doc),activeDocRev:revision}:{})}},signal);
      check();
      const changes=result.modifiedDocs??[];
      if(changes.length!==1)throw Error(changes.length?'Copilot 返回了多个画板，未覆盖当前项目。':'Copilot 没有返回可编辑的图，原画板未改动。');
      const [ev]=changes;
      const parsed=validateDoc(parseStrict(ev.docJson));
      if(parsed.documentId!==ev.documentId||!Object.keys(parsed.nodes).length||
        (ev.created?studio.get().tabs.some(t=>t.snapshot.doc.documentId===ev.documentId)
          :!attach||ev.documentId!==doc.documentId||ev.rev<=revision))
        throw Error('Copilot 返回了空图或不同的文档，原图未改动。');
      await loadIcons(parsed);
      check();
      if(!applyMcpDocSync(ev,'copilot-'+crypto.randomUUID())||docStore.doc.documentId!==ev.documentId)
        throw Error('FigSmith 无法加载返回的画板。');
      if(request.mode==='animate')studio.set({motionDockOpen:true});
      const current=docStore.doc;
      const text='FigSmith Copilot 已'+(ev.created?'新建':'更新')+'「'+current.title+'」，共 '+Object.keys(current.nodes).length+' 个可编辑对象。';
      const preview=await read({picture:true}).catch(()=>undefined);
      return {text,picture:preview&&'picture' in preview?preview.picture:undefined,
        details:{provider:result.provider,tool:ev.tool,revision:ev.rev,objects:Object.keys(current.nodes).length}};
    }
  };
}

export const figureCopilot:NativeCopilot={
  listen(fn){submit=fn;return ()=>{if(submit===fn)submit=undefined;};}
};

async function loadIcons(doc:typeof docStore.doc){
  await hydrateWebCatalog();
  const icons=Object.values(doc.nodes).flatMap(n=>n.type==='icon'?[n.iconId]:[]);
  for(const icon of new Set(icons)){
    const svg=await ensureIconSvg(icon);
    if(!svg)throw Error('缺少图标 '+icon+'，原图未改动。');
    retainPlacedIconSvg(icon,svg);
  }
}

// Compose with the same native command as FigSmith Copilot. A new figure
// never replaces an existing tab. Commit in one step for native undo.
export async function composePathway(plan:Pathway,cancelled?:()=>boolean){
  const before=studio.get(),doc=docStore.doc,revision=docStore.rev;
  const {docJson}=await call<{docJson:string}>({op:'pathway',plan});
  const parsed=validateDoc(parseStrict(docJson));
  if(parsed.title!==plan.title||!Object.keys(parsed.nodes).length)throw Error('FigSmith 没有返回完整的通路图。');
  await loadIcons(parsed);
  const heading=makeText(parsed,[5,7],parsed.title,12);
  heading.name='Title';
  heading.runs[0].bold=true;
  heading.runs[0].ink='#173C54';
  const draft=completeConnectors(applyEdits(parsed,insertEdits(parsed,heading),creditFor),plan);
  const warnings=placeLabels(draft);
  const figure=validateDoc(draft);
  if(cancelled?.()||window.frameElement?.hasAttribute('inert')||before.activeTabId!==studio.get().activeTabId||docStore.doc!==doc||revision!==docStore.rev)
    throw Error('已停止或画板已变化，未修改原图。');
  const base=emptyDoc(figure.documentId,figure.journalPreset,figure.artboard.heightMm,figure.title);
  openDocInNewTab(base,{fileName:figure.title+'.figsmith',saveState:'new',mode:'pathway'});
  docStore.commitReplace(figure,'compose_pathway_scaffold');
  const result=await read({picture:true});
  if(!('picture' in result)||!('objects' in result)||result.documentId!==figure.documentId||
      result.objects.filter(o=>o.type==='connector').length!==plan.edges.length)
    throw Error('FigSmith 回读的连线与计划不符，请检查当前画板。');
  return {...result,warnings,message:'已画好「'+result.title+'」，含 '+plan.nodes.length+' 个节点和 '+plan.edges.length+' 条连线。'+(warnings.length?'以下标注可能和连线重叠。'+warnings.join('、'):'图标和文字可以继续修改。')};
}
