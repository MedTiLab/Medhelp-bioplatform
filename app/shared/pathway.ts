import {z} from 'zod/v4';
import type {ToolOperation} from './bridge';
import {isDiagramRequest} from './diagram.ts';

// Fixed, public FigSmith symbols. The model never needs a canvas, filesystem
// paths, library queries, or the user's project to compose a new pathway.
export const symbols={
  ligand:'fs_ed_small_molecule', receptor:'niaid_651', protein:'niaid_765',
  adaptor:'niaid_873', dna:'niaid_126', rna:'fs_ed_mrna_transcript', cell:'fs_ed_tumor_cell'
};
const id=z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,23}$/);
const label=z.string().trim().min(1).max(32).regex(/^[^\x00-\x1f]+$/);
const shape=z.strictObject({
  title:label.describe('简明图题，注明具体通路或亚型'),
  nodes:z.array(z.strictObject({
    id:id.describe('本图唯一的英文代号'),label:label.describe('短标注，建议 10 字以内'),
    band:z.enum(['extracellular','membrane','cytoplasm','nucleus']),
    symbol:z.enum(Object.keys(symbols) as [keyof typeof symbols,...(keyof typeof symbols)[]])
  })).min(2).max(16),
  edges:z.array(z.strictObject({from:id,to:id,kind:z.enum(['activation','inhibition','catalysis','transport','binding','bidirectional'])})).min(1).max(24)
});
export const pathwayPlan=shape.refine(({nodes,edges})=>{
  const ids=new Set(nodes.map(n=>n.id));
  return ids.size===nodes.length&&edges.every(e=>ids.has(e.from)&&ids.has(e.to)&&e.from!==e.to)&&
    nodes.every(n=>edges.some(e=>e.from===n.id||e.to===n.id));
},'节点代号需要唯一，每条连线需要对应两个不同的已有节点。');
export type Pathway=z.infer<typeof pathwayPlan>;
const {$schema,...inputSchema}=z.toJSONSchema(shape,{target:'draft-7'});
export const pathwayMethod:ToolOperation={
  name:'figure_pathway',description:'用 FigSmith 原生 compose_pathway_scaffold 创建一张可编辑的机制图。',inputSchema
};
export function isPathwayRequest(text:string){
  return isDiagramRequest(text)&&/机制图|通路图|信号通路|作用机制|分子机制|pathway|mechanism/i.test(text)
    && !/面板|在.+上|加一|补一|改一下|改变|添加|调整|重命名|保留|[\r\n]/.test(text);
}

// Derive the editable graph from this document, including manual label edits.
// Never reconstruct it from chat history or a previous tab's last proposal.
export function currentPathway(page:Record<string,unknown>|undefined){
  if(typeof page?.documentId!=='string'||!page.documentId.startsWith('pathway-')||!Array.isArray(page.objects)||page.more)return;
  const objects=page.objects;
  const bands=objects.filter(o=>o.id.startsWith('c.band.'));
  if(!bands.length)return;
  const nodes=objects.filter(o=>o.type==='icon'&&o.id.startsWith('c.icon.')).map(o=>{
    const id=o.id.slice(7);
    const distance=(b:typeof o)=>Math.abs(b.box[1]+b.box[3]/2-o.box[1]-o.box[3]/2);
    const band=bands.reduce((a,b)=>distance(a)<distance(b)?a:b).id.slice(7);
    const symbol=Object.entries(symbols).find(([,v])=>v===o.icon)?.[0];
    return {id,band,symbol,label:objects.find(t=>t.id==='c.label.'+id)?.text};
  });
  const edges=objects.filter(o=>o.type==='connector').map(o=>({from:o.from.slice(7),to:o.to.slice(7),kind:o.kind}));
  const title=objects.find(o=>o.name==='Title')?.text??page.title;
  return pathwayPlan.safeParse({title,nodes,edges}).data;
}
export function expandRequest(text:string){
  return !/不要|别|不用|不需要|取消|如何|怎么|[?？]/.test(text)&&
    /复杂一?点|更复杂|太简单|丰富一?点|再丰富|更丰富|加.{0,5}分支|细化|再详细|更详细|more (complex|detail)/i.test(text);
}

// The model only supplies additions. Merge and validate locally before a
// single native compose call. Every new branch must touch the existing graph.
export function extension(base:Pathway){
  const extra=z.strictObject({
    nodes:z.array(shape.shape.nodes.element).min(1).max(Math.min(5,16-base.nodes.length)),
    edges:shape.shape.edges.max(Math.min(8,24-base.edges.length))
  });
  const {$schema,...inputSchema}=z.toJSONSchema(extra,{target:'draft-7'});
  const schema=extra.transform(({nodes,edges})=>({
    title:base.title,nodes:base.nodes.concat(nodes),edges:base.edges.concat(edges)
  })).pipe(pathwayPlan).refine(({nodes,edges})=>{
    const connected=new Set(base.nodes.map(n=>n.id));
    for(let i=0;i<nodes.length;i++)for(const {from,to} of edges){
      if(connected.has(from)||connected.has(to)){connected.add(from);connected.add(to);}
    }
    return nodes.length===connected.size&&new Set(edges.map(e=>e.from+'>'+e.to+':'+e.kind)).size===edges.length;
  });
  return {schema,method:{name:pathwayMethod.name,description:'在现有机制图上扩展，仅提交新增的节点和连线。',inputSchema}};
}
