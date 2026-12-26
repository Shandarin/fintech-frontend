import { protectedRequest } from './identity';

export async function streamChat(conversation:string,text:string,signal:AbortSignal,append:(s:string)=>void) {
  const res=await protectedRequest('/api/v1/assistant/chat',{
    method:'POST',signal,headers:{'Content-Type':'application/json',Accept:'text/event-stream'},
    body:JSON.stringify({conversation,text})
  });
  if(!res.ok || !res.body)throw Error(res.status===429?'助手忙，请稍后重试。':res.status===503?'对话服务未配置或暂不可用。':'无法访问助手，请检查登录和权限。');
  const reader=res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer='';
  try {
    while(true){
      const {value,done}=await reader.read();
      if(done)throw Error('对话中断，请重试。');
      buffer+=value;
      const events=buffer.split(/\r?\n\r?\n/);
      buffer=events.pop()!;
      for(const event of events){
        const name=event.match(/^event: *(.*)$/m)?.[1];
        const data=event.match(/^data: *(.*)$/m)?.[1]??'';
        if(name==='done')return;
        if(name==='failure')throw Error(data==='AI_BUDGET_EXHAUSTED'?'今日 AI 额度已用完。':'对话服务暂不可用，请重试。');
        if(name==='token')append(JSON.parse(data));
      }
    }
  } finally {await reader.cancel().catch(()=>{});}
}
