import assert from 'node:assert/strict';

// Playwright's normal page object emulates focus, keeping document.hidden
// false after switching tabs. Use Chrome's default context without that emulation.
export async function openWorkspace(cdp,url,settings) {
  const {targetId}=await cdp.send('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await cdp.send('Target.attachToTarget',{targetId,flatten:false});
  let seq=0;
  const send=async (method,params)=>{
    const id=++seq;
    let handle;
    const response=new Promise(resolve=>{
      handle=event=>{
        if(event.sessionId!==sessionId)return;
        const msg=JSON.parse(event.message);
        if(msg.id===id)resolve(msg);
      };
      cdp.on('Target.receivedMessageFromTarget',handle);
    });
    try {
      await cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method,params})});
      const {result,error}=await response;
      assert.ok(!error,error?.message);
      return result;
    } finally {cdp.off('Target.receivedMessageFromTarget',handle);}
  };
  await send('Page.enable',{});
  await send('Page.addScriptToEvaluateOnNewDocument',{source:`
    if(window===top){
      localStorage.setItem('bioplatform:agent',JSON.stringify(${JSON.stringify(settings)}));
      window.approvals=0;
      new MutationObserver(()=>{
        if(document.querySelector('.bp-mcp-bar .bp-confirm'))window.approvals++;
      }).observe(document,{childList:true,subtree:true});
    }
  `});
  await send('Page.navigate',{url});
  return async fn=>{
    const {result,exceptionDetails}=await send('Runtime.evaluate',{expression:'('+fn.toString()+')()',returnByValue:true});
    assert.ok(!exceptionDetails,exceptionDetails?.exception?.description);
    return result.value;
  };
}
