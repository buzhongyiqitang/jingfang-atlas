const waiting=new Map();
let sequence=0;
const channel=window.chrome?.webview;
export function bridge(closing){
  if(!channel)throw Error('请从 Windows 桌面程序打开经方图谱。');
  channel.addEventListener('message',({data})=>{
    if(data?.event==='closing'){closing();return}
    const req=waiting.get(data?.id);if(!req)return;
    waiting.delete(data.id);
    clearTimeout(req.timer);
    if(data.ok)req.resolve(data.result);else req.reject(new Error(data.error||'本机文件操作未完成。'));
  });
}
export function call(op,args={}){
  const id=++sequence;
  return new Promise((resolve,reject)=>{
    let timer;
    if(!['save','export','open'].includes(op))timer=setTimeout(()=>{waiting.delete(id);reject(Error('桌面服务未响应，请重试。'))},20000);
    waiting.set(id,{resolve,reject,timer});
    try{channel.postMessage({id,op,...args})}catch(error){waiting.delete(id);clearTimeout(timer);reject(error)}
  });
}
