import type {Client} from '@modelcontextprotocol/sdk/client/index.js';

export type McpEndpoint = {name:string; url:string; enabled:boolean; tool?:string};
export type McpTool = {name:string; description:string; inputSchema:Record<string,unknown>};
export const maxMcpServers = 8;
export const maxMcpTools = 128;

export function validateServer(server:McpEndpoint):McpEndpoint {
  const name=typeof server?.name==='string' ? server.name.trim() : '';
  if (!name || name.length>48 || !/^[\p{L}\p{N}_. -]+$/u.test(name))
    throw Error('服务名称限 48 个字符。可用中文、字母、数字、空格、点、横线和下划线。');
  const raw=typeof server.url==='string' ? server.url.trim() : '';
  const match=/^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):([1-9]\d{0,4})(\/[\w./~-]*)?$/i.exec(raw);
  if (!match || Number(match[2])>65535 || raw.length>512)
    throw Error('请填写本机 HTTP 地址和端口。不要填写密钥、参数或片段。');
  // Preserve the explicit port even if URL normalizes a default port away.
  const url='http://'+match[1].toLowerCase()+':'+match[2]+new URL(raw).pathname;
  return {name,url,enabled:server.enabled===true,...(typeof server.tool==='string'&&server.tool?{tool:server.tool}:{})};
}

class McpError extends Error {}

async function withClient<T>(server:McpEndpoint,signal:AbortSignal,timeout:number,
  use:(client:Client,signal:AbortSignal)=>Promise<T>):Promise<T> {
  const endpoint=validateServer(server);
  if (!endpoint.enabled) throw Error('此 MCP 服务已停用。');
  signal.throwIfAborted();
  const [{Client},{StreamableHTTPClientTransport}]=await Promise.all([
    import('@modelcontextprotocol/sdk/client/index.js'),
    import('@modelcontextprotocol/sdk/client/streamableHttp.js'),
  ]);
  signal.throwIfAborted();
  const limit=AbortSignal.any([signal,AbortSignal.timeout(timeout)]);
  const url=new URL(endpoint.url);
  const transport=new StreamableHTTPClientTransport(url,{
    requestInit:{redirect:'error'},
    async fetch(target,init){
      // The SDK also makes a GET for optional event streams. Apply the same
      // restrictions to every request, not just JSON-RPC POSTs.
      if (String(target)!==url.href) throw new McpError('MCP 请求地址发生变化。');
      const deadline=init?.method==='DELETE' ? AbortSignal.timeout(1000) : limit;
      return fetch(url,{
        ...init,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',
        signal:init?.signal ? AbortSignal.any([deadline,init.signal]) : deadline,
      });
    },
  });
  const client=new Client({name:'medhelp-bioplatform',version:'0.1.0'});
  try {
    await client.connect(transport,{signal:limit});
    return await use(client,limit);
  } catch (error) {
    signal.throwIfAborted();
    if (limit.aborted) throw Error('MCP 等待超时，请先核对服务状态。');
    if (error instanceof McpError) throw error;
    throw Error('MCP 请求失败。请检查服务地址、Streamable HTTP 和浏览器跨域设置。');
  } finally {
    await transport.terminateSession().catch(()=>{});
    await client.close();
  }
}

async function list(client:Client,signal:AbortSignal):Promise<McpTool[]> {
  const tools:McpTool[]=[];
  const names=new Set<string>();
  const cursors=new Set<string>();
  let cursor:string|undefined;
  do {
    const result=await client.listTools(cursor?{cursor}:undefined,{signal});
    for (const {name,description,inputSchema} of result.tools) {
      if (!name.trim() || name.length>128 || names.has(name))
        throw new McpError('MCP 工具名称为空、过长或重复，请检查服务。');
      names.add(name);
      tools.push({name,description:description??'',inputSchema});
      if (tools.length===maxMcpTools) return tools;
    }
    cursor=result.nextCursor;
    if (cursor) {
      if (cursors.has(cursor) || cursors.size>=maxMcpTools) throw new McpError('MCP 工具列表分页异常。');
      cursors.add(cursor);
    }
  } while (cursor);
  return tools;
}

export function discover(server:McpEndpoint,signal:AbortSignal):Promise<McpTool[]> {
  return withClient(server,signal,10000,list);
}

export function callTool(server:McpEndpoint,tool:McpTool,args:Record<string,unknown>,signal:AbortSignal):Promise<string> {
  return withClient(server,signal,45000,async(client,limit)=>{
    // Discover again in this session. Never apply an earlier confirmation to
    // a different tool or to a changed description or input schema.
    const item=(await list(client,limit)).find(t=>t.name===tool.name);
    if (!item || item.description!==tool.description || JSON.stringify(item.inputSchema)!==JSON.stringify(tool.inputSchema))
      throw new McpError('MCP 工具已变化，请重新发送指令。');
    const {AjvJsonSchemaValidator}=await import('@modelcontextprotocol/sdk/validation/ajv');
    const validate=new AjvJsonSchemaValidator().getValidator(item.inputSchema);
    const check=validate(args);
    if (!check.valid) throw new McpError('MCP 参数不符合要求。'+check.errorMessage);
    limit.throwIfAborted();
    const result=await client.callTool({name:item.name,arguments:args},undefined,{signal:limit});
    const parts:string[]=[];
    if (Array.isArray(result.content)) for (const part of result.content) {
      if (part.type==='text') parts.push(part.text);
      if (part.type==='resource' && 'text' in part.resource) parts.push(part.resource.text);
    }
    if (result.structuredContent) {
      const data=JSON.stringify(result.structuredContent);
      if (!parts.includes(data)) parts.push(data);
    }
    const text=parts.join('\n');
    if (result.isError) throw new McpError(text || 'MCP 工具返回错误。');
    return text || 'MCP 工具已返回，未提供文字或结构化结果。';
  });
}
