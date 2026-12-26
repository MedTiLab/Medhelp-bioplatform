import {resources,packagedMcp} from './desktop-client.mjs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {mcpConfig} from '../app/mcp/config.mjs';
import assert from 'node:assert/strict';
export async function connectMcp(origin){
  const client=new Client({name:'page-test',version:'1'});
  const port=new URL(origin).port;
  await client.connect(new StdioClientTransport(resources?packagedMcp(port):mcpConfig(port).mcpServers.bioplatform));
  const tools=await client.listTools();
  assert.deepEqual(tools.tools.map(t=>t.name).sort(),[
    'list_pages','open_tool','see_page','read_content','read_page','list_actions','run_action',
    'operate','give_files','draw_figure','export_figure','read_figure','find_icons','plot_table',
    'read_data','list_operations','call_operation','wait_for_page'
  ].sort());
  const call=async(name,args={})=>{
    const result=await client.callTool({name,arguments:args});
    return JSON.parse(result.content[0].text);
  };
  return {call,close:()=>client.close()};
}
