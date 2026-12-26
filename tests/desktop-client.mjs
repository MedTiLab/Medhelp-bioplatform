import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {resolve,join} from 'node:path';
import {createInterface} from 'node:readline';

export const resources=process.env.BP_TEST_APP&&resolve(process.env.BP_TEST_APP,'Contents/Resources');
export const executable=resources?join(resources,'../Helpers/node'):process.execPath;
export const packagedMcp=port=>({command:executable,args:[join(resources,'app/mcp/server.mjs')],env:{BP_PORT:String(port)}});
export async function desktopPreview(port){
  const child=spawn(executable,[join(resources,'app/desktop/server.mjs')],{
    cwd:resources,env:{HOME:process.env.HOME,PATH:'/usr/bin:/bin',LANG:'zh_CN.UTF-8',
      TMPDIR:process.env.TMPDIR,BP_RESOURCES:resources,PORT:String(port)},
    stdio:['ignore','pipe','inherit','ipc']
  });
  const lines=createInterface({input:child.stdout});
  const exited=once(child,'exit');
  try{
    const reported=await Promise.race([
      once(lines,'line',{signal:AbortSignal.timeout(20000)}).then(([line])=>JSON.parse(line)),
      exited.then(()=>{throw Error('桌面服务未能启动');})
    ]);
    if(reported.port!==port||!reported.ready)throw Error('桌面服务端口不匹配');
  }catch(error){child.kill();throw error;}
  return {async close(){
    if(child.connected)child.disconnect();
    const [code]=await exited;
    if(code!==0)throw Error('桌面服务异常退出');
  }};
}
