// 只有 APK 自带的本地站点能启用系统文件接口。普通 HTML 沿用浏览器下载。
export const native = location.origin==='https://appassets.androidplatform.net' && typeof window.JingfangAndroid?.save==='function';
export function saveDocument(name,text){
  if(!native)throw Error('系统文档服务不可用');
  const id=crypto.randomUUID();
  return new Promise((resolve,reject)=>{
    const dispose=()=>window.removeEventListener('jf-native-save',done);
    function done({detail}){
      if(detail?.id!==id)return;
      dispose();
      if(detail.status==='error')reject(Error(detail.message||'写入失败，请选择其他文件夹。'));
      else resolve(detail.status==='ok');
    }
    addEventListener('jf-native-save',done);
    try{window.JingfangAndroid.save(id,name,text)}catch(e){dispose();reject(e)}
  });
}

let database;
function open(){
  if(!database)database=new Promise((resolve,reject)=>{
    const request=indexedDB.open('jingfang-workspace',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('workspace');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  return database;
}
export async function draft(op,data){
  const db=await open();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('workspace',op==='read'?'readonly':'readwrite');
    const store=tx.objectStore('workspace');
    const request=op==='read'?store.get('current'):store.put(data,'current');
    tx.oncomplete=()=>resolve(request.result);
    tx.onabort=()=>reject(tx.error);
  });
}
