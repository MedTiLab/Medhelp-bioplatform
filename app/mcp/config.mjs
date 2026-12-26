import {join} from 'node:path';

export function mcpConfig(port) {
  const value=Number(port);
  if(!Number.isInteger(value)||value<=0||value>65535)throw Error('BP_PORT 无效');
  return {mcpServers:{bioplatform:{
    command:process.execPath,args:[join(import.meta.dirname,'server.mjs')],env:{BP_PORT:String(value)}
  }}};
}

if(import.meta.main)console.log(JSON.stringify(mcpConfig(process.env.BP_PORT||5281),null,2));
