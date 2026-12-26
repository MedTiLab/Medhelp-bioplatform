// The renderer has no Node access. Only the loopback service reads local data.
const {app,BrowserWindow,Menu,dialog,shell,session}=require('electron');
const {join}=require('node:path');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const name='Medhelp-bioplatform', port=5282;
const origin='http://127.0.0.1:'+port;
let win,child,closing=false,ready=false;
app.setName(name);
app.setPath('userData',join(app.getPath('appData'),name,'profile'));
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-sync');

function fatal(message){
  if(closing)return;
  closing=true;
  dialog.showErrorBox(name,message);
  app.quit();
}

function boot(){
  return new Promise((resolve,reject)=>{
    const root=process.resourcesPath;
    const env={PATH:'/usr/bin:/bin:/usr/sbin:/sbin',HOME:app.getPath('home'),TMPDIR:app.getPath('temp'),
      LANG:'zh_CN.UTF-8',BP_RESOURCES:root,PORT:String(port)};
    // Own the child that binds the port. Never connect to a pre-existing process.
    child=spawn(join(root,'../Helpers/node'),[join(root,'app/desktop/server.mjs')],
      {cwd:root,env,stdio:['ignore','pipe','pipe','ipc']});
    const timer=setTimeout(()=>reject(Error('本机服务启动超时。请重新打开应用。')),20000);
    let inUse=false;
    child.stderr.on('data',chunk=>{if(chunk.toString().includes('EADDRINUSE'))inUse=true;});
    child.once('error',()=>reject(Error('应用的本机服务未能启动。请检查应用文件。')));
    child.once('exit',()=>{
      clearTimeout(timer);
      if(closing)return;
      if(ready)fatal('本机服务已停止，请重新打开应用。');
      else reject(Error(inUse?'端口 5282 已在使用。请关闭占用该端口的服务后重试。':'无法启动本机服务，请检查应用文件。'));
    });
    createInterface({input:child.stdout}).on('line',line=>{
      try{
        const message=JSON.parse(line);
        if(message.ready===true&&message.port===port){clearTimeout(timer);ready=true;resolve();}
      }catch{}
    });
  });
}

function showWindow(){
  if(win&&!win.isDestroyed()){if(win.isMinimized())win.restore();win.show();win.focus();return;}
  if(!ready||closing)return;
  win=new BrowserWindow({
    title:name,width:1480,height:980,minWidth:840,minHeight:600,show:false,
    backgroundColor:'#fafafa',webPreferences:{contextIsolation:true,sandbox:true,nodeIntegration:false,
      devTools:false,webSecurity:true,webviewTag:false,spellcheck:false}
  });
  win.once('ready-to-show',()=>win.show());
  win.on('closed',()=>{win=undefined;app.quit();});
  win.webContents.on('render-process-gone',()=>fatal('页面进程已停止，请重新打开应用。'));
  win.loadURL(origin+'/').catch(()=>fatal('无法载入首页，请查看本机服务是否可用。'));
}

function external(url){
  let target;
  try{target=new URL(url);}catch{return;}
  if(!['https:','http:'].includes(target.protocol)||target.username||target.password)return;
  if(dialog.showMessageBoxSync({type:'question',buttons:['取消','用浏览器打开'],defaultId:0,cancelId:0,
    message:'是否在浏览器打开此链接？',detail:target.href.slice(0,500)})===1)
    void shell.openExternal(target.href);
}
app.on('web-contents-created',(_,contents)=>{
  const internal=url=>{try{return new URL(url).origin===origin;}catch{return false;}};
  contents.on('will-navigate',(event,url)=>{if(!internal(url)){event.preventDefault();external(url);}});
  contents.setWindowOpenHandler(({url})=>{
    if(internal(url)||url==='about:blank')return {action:'allow',overrideBrowserWindowOptions:{
      webPreferences:{nodeIntegration:false,sandbox:true,contextIsolation:true,webviewTag:false}
    }};
    external(url);return {action:'deny'};
  });
});
app.on('before-quit',()=>{closing=true;if(child&&child.exitCode===null)child.kill('SIGTERM');});
if(!app.requestSingleInstanceLock())app.quit();
else{
  app.on('second-instance',showWindow);
  app.on('activate',showWindow);
  app.whenReady().then(async()=>{
    session.defaultSession.setPermissionRequestHandler((wc,permission,respond)=>{
      respond(['fullscreen','clipboard-sanitized-write'].includes(permission)&&wc.getURL().startsWith(origin+'/'));
    });
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      {label:name,submenu:[{label:'关于 '+name,role:'about'},{type:'separator'},
        {label:'隐藏',role:'hide'},{label:'隐藏其他',role:'hideOthers'},{label:'全部显示',role:'unhide'},
        {type:'separator'},{label:'退出 '+name,role:'quit'}]},
      {label:'编辑',submenu:[{label:'撤销',role:'undo'},{label:'重做',role:'redo'},{type:'separator'},
        {label:'剪切',role:'cut'},{label:'复制',role:'copy'},{label:'粘贴',role:'paste'},{label:'全选',role:'selectAll'}]},
      {label:'视图',submenu:[{label:'实际大小',role:'resetZoom'},{label:'放大',role:'zoomIn'},
        {label:'缩小',role:'zoomOut'},{label:'切换全屏',role:'togglefullscreen'}]},
      {label:'窗口',submenu:[{label:'最小化',role:'minimize'},{label:'缩放',role:'zoom'},{label:'关闭',role:'close'}]},
      {label:'帮助',submenu:[{label:'开源许可',click:()=>{if(win)win.webContents.executeJavaScript("window.open('/licenses/')");}}]}
    ]));
    await boot();
    showWindow();
  }).catch(error=>fatal(error.message));
}
