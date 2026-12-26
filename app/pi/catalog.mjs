// Resolve names against local, page-independent declarations. Never send
// descriptions, examples or schemas supplied by a document to a private call.
import {z} from 'zod/v4';
import {figureCommands} from '../figsmith/commands.ts';
import {flowMethods} from '../flowcyto/operationSchemas.ts';
import {operations as stats} from '../sigcurve/operationSchemas.ts';
import {definitions as images} from '../pixelogy/operationSchemas.ts';
import {methods as sketches} from '../biosketcher/operationSchemas.ts';
import {editorMethods} from '../shared/editorMethods.ts';
import {localMethod} from '../shared/scope.ts';
import {nativeOperations} from '../mcp/bridge.mjs';

const catalog=[
  ...Object.values(figureCommands).map(({schema,...command})=>({...command,inputSchema:z.toJSONSchema(schema,{target:'draft-7'})})),
  ...sketches.filter(m=>m.name!=='sketch_diagram'),...stats,...images,...flowMethods,
  ...Object.values(editorMethods).map(m=>m.info)
];
export async function publicMethods(tool,names=[]){
  const selected=new Set(names);
  const available=catalog.filter(op=>localMethod(tool,op.name)&&selected.has(op.name));
  if(names.some(n=>/^(stats|image)_native_/.test(n))){
    const native=await nativeOperations(tool);
    available.push(...native.filter(op=>selected.has(op.name)));
  }
  return available;
}
