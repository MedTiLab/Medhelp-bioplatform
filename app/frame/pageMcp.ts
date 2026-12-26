import {pageOperations} from './pageOperations';
import {begin,chooserAsked,end,flush,reach,takeChooser,type Errand} from './reach';
import {toolDoc} from './observe';
import {settle} from './hands';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import * as z from 'zod/v4-mini';
import type { Reply, ToolAction, ToolApi, ToolState, ToolOperation } from '../shared/bridge';
import { execute, menu, snapshot, stamp } from './agent';

interface PageAccess {
  tool: string;
  api: ToolApi;
  readonly: boolean;
  signal?: AbortSignal;
  direct: boolean;
  latest: () => ToolState | undefined;
  say: (text: string) => Promise<Reply> | Reply;
}

interface Results {
  read_page: { page: ReturnType<typeof snapshot>; revision: string };
  list_actions: { actions: ToolAction[]; operations: ToolOperation[]; revision: string };
  run_action: Reply;
  call_operation: Reply;
}

// Confirmation may open a new client. Keep only the latest revision per
// mounted tool, without putting document contents into the revision token.
const revisions = new WeakMap<ToolApi, { fingerprint: string; revision: string }>();
const changed = '页面或可用操作已经变化，请重新发送指令。';
const result = (value: Results[keyof Results]) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value) }]
});

// This pair is private to the active page. It never enables external sharing
// and has no access to other tabs, even when the stdio bridge is running.
export async function openPageMcp({ tool, api, readonly, latest, say, signal, direct }: PageAccess) {
  const server = new McpServer({ name: 'bioplatform-page', version: '1.0.0' });
  const client = new Client({ name: 'bioplatform-assistant', version: '1.0.0' });
  const [outgoing, incoming] = InMemoryTransport.createLinkedPair();

  // A direct chat call has no stdio client to receive a saved file. Use
  // the native exporter and offer its original bytes as a browser download.
  async function perform(run:()=>Promise<Reply>,accept=false):Promise<Reply>{
    const win=toolDoc()?.defaultView;
    signal?.throwIfAborted();
    if(!direct||!win||!signal)return run();
    reach(window);reach(win);
    const job:Errand={signal,direct:true,accept,notes:[],files:[]};
    begin(job);
    let reply:Reply;
    try{
      reply=await Promise.race([run(),chooserAsked().then(()=>{
        takeChooser(win);
        throw Error('请把文件拖入页面，或用本机 MCP 的 give_files 指定文件。');
      })]);
      if(latest())await settle(win.document,()=>!!latest()?.busy,2,()=>signal.aborted||!latest());
    }finally{end(job);}
    for(const file of job.files){
      const link=document.createElement('a');
      link.href=URL.createObjectURL(await file.blob);
      link.download=file.name;
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    }
    return {...reply,text:[reply.text,...job.notes].join('\n')};
  }

  function inspect() {
    const state = latest();
    if (!state) throw new Error(changed);
    const page = snapshot(state,api);
    const operations = [...(api.operations?.() ?? []), ...pageOperations.map(o=>o.info)].filter(o=>!readonly||o.readOnly);
    const actions = menu(tool, api, state);
    const fingerprint = JSON.stringify([tool, readonly, stamp(state, page.view), page.details, actions, operations]);
    let entry = revisions.get(api);
    if (entry?.fingerprint !== fingerprint) {
      entry = { fingerprint, revision: crypto.randomUUID() };
      revisions.set(api, entry);
    }
    return { state, page, actions, operations, revision: entry.revision };
  }

  const annotations = { readOnlyHint: true, openWorldHint: false };
  server.registerTool('read_page', { description: '读取当前页面和计算结果', annotations }, () => {
    const { state, revision } = inspect();
    return result({ page:snapshot(state,api,true), revision });
  });
  server.registerTool('list_actions', { description: '列出当前可用操作', annotations }, () => {
    const { actions, operations, revision } = inspect();
    return result({ actions, operations, revision });
  });
  server.registerTool('call_operation', {
      description: '用已确认的参数调用当前工具的方法',
      inputSchema: { name:z.string(), args:z.record(z.string(),z.unknown()), revision:z.string() },
      annotations: { readOnlyHint:false, openWorldHint:false }
    }, async ({ name, args, revision }) => {
      const now = inspect();
      const operation=now.operations.find(o=>o.name===name);
      if(!operation||!operation.readOnly&&(readonly||now.state.busy||now.revision!==revision))throw new Error(changed);
      // Pure reads target the latest snapshot. Only a write consumes a revision.
      if(!operation.readOnly)revisions.delete(api);
      const method=pageOperations.find(o=>o.info.name===name);
      signal?.throwIfAborted();
      const run=async()=>method ? method.invoke(args,()=>!!latest()?.busy,signal)
        : api.invoke!(name,args,()=>!!signal?.aborted||!latest());
      return result(await (operation.readOnly ? run() : perform(run)));
    });
  if (!readonly) {
    server.registerTool('run_action', {
      description: '执行在当前页面确认过的操作',
      inputSchema: { action: z.string().check(z.minLength(1), z.maxLength(512)), revision: z.string() },
      annotations: { readOnlyHint: false, openWorldHint: false }
    }, async ({ action, revision }) => {
      const now = inspect();
      const item = now.actions.find(a => a.id === action);
      if (now.state.busy || now.revision !== revision || !item) throw new Error(changed);
      // Consume this approval before entering the native handler. A transfer
      // may change the active tool while its receipt is still being produced.
      revisions.delete(api);
      // A named transfer explicitly asks to hand this file to another local
      // tool. Keep unrelated native confirmation dialogs closed by default.
      const transfer=/^tool:(?:send-(?:summary|cells|sigcurve|figsmith)|tool-send-figsmith|export\.open_figsmith|figsmith|send)$/.test(item.id);
      return result(await perform(()=>execute(item, api, now.state, say),transfer));
    });
  }

  async function close() {
    await client.close();
    await server.close();
  }

  try {
    await flush();
    await server.connect(incoming);
    await client.connect(outgoing);
    const { tools } = await client.listTools();
    async function call<K extends keyof Results>(name: K, args = {}): Promise<Results[K]> {
      if (!tools.some(t => t.name === name)) throw new Error('当前为只读模式。');
      const response = await client.callTool({ name, arguments: args });
      const first = Array.isArray(response.content) && response.content[0];
      if (first?.type !== 'text') throw new Error('没有收到页面回复。');
      if (response.isError) throw new Error(first.text);
      return JSON.parse(first.text);
    }
    return {
      read: () => call('read_page'),
      actions: () => call('list_actions'),
      run: (action: string, revision: string) => call('run_action', { action, revision }),
      invoke: (name:string,args:Record<string,unknown>,revision:string) => call('call_operation',{name,args,revision}),
      close
    };
  } catch (error) {
    await close();
    throw error;
  }
}
