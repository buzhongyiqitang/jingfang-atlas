import {call} from './ipc.mjs';
import {$,esc} from './ink.mjs';

const classicName='经典经方库',blankName='未命名图谱';
const zoneCount=data=>data.zones.length+Object.values(data.boards||{}).reduce((sum,b)=>sum+b.zones.length,0);
const fileName=p=>p.split(/[\\/]/).pop().replace(/\.(jfgraph|json)$/i,'');
export function documents({project,reset,readUI,confirm,alert,toast}){
  const defaultName=project.generic?blankName:classicName;
  let name=defaultName,path='',dirty=false,recent=[],timer,serial=0,pending=Promise.resolve(),busy=false;
  let blocked=false,lastError='',saving=false;
  const mark=()=>{
    const status=$('#saveState');status.classList.toggle('fail',!!lastError);
    status.textContent=lastError|| (saving?'正在保存草稿':dirty?'草稿已保存 · 工程有改动':path?'工程已保存':'本机草稿');
    status.title=lastError||path||'在本机自动恢复，按 Ctrl+S 另存为工程';
    $('#docName').textContent=(dirty?'● ':'')+(project.privateCatalog?'[旧版底本] ':'')+name;
    $('#fileButton').title=(path||name)+' · 文件与最近工程'+(project.privateCatalog?' · 保存会附带原底本，请勿公开分享':'');
  };
  const title=()=>{mark();call('title',{name,dirty}).catch(e=>toast(e.message))};
  function persist(){
    clearTimeout(timer);timer=undefined;
    if(blocked)return Promise.resolve(false);
    const v=++serial;
    const text=JSON.stringify({name,dirty,data:project.dump(),ui:readUI()});
    saving=true;mark();
    pending=pending.then(async()=>{
      try{await call('autosave',{text});lastError='';return true}
      catch(e){lastError='草稿保存失败，请另存工程';toast(e.message);return false}
      finally{if(serial===v){saving=false;mark()}}
    });
    return pending;
  }
  function changed(edit=true){
    if(edit){dirty=true;title()}
    if(blocked)return;
    clearTimeout(timer);timer=setTimeout(persist,350);saving=true;mark();
  }
  function renamed(text){name=text;changed()}
  async function save(as=false){
    const text=JSON.stringify(project.dump());
    const result=await call('save',{text,as:as||!path,name});if(!result)return false;
    path=result.path;name=fileName(path);recent=result.recent;dirty=JSON.stringify(project.dump())!==text;blocked=false;lastError='';title();await persist();
    toast(result.warning||'工程已保存到 '+path);return !dirty;
  }
  async function keep(){
    if(blocked)throw Error('请先另存当前工程，避免覆盖待恢复的草稿。');
    if(!dirty)return true;
    const choice=await confirm('保留当前修改？',`<p>切换工程会替换「${esc(name)}」的本机草稿。请先保存想保留的修改。</p>`,'保存工程','放弃修改');
    return choice===2||choice===1&&await save();
  }
  async function replace(preview,label,{token,imported=false,ui={}}={}){
    if(!await keep())return false;
    const res=token?await call('accept',{token}):null;
    if(!token)await call('new');
    preview.commit();
    path=res?.path||'';name=path?fileName(path):res?label+'（副本）':label;
    if(res?.recent)recent=res.recent;
    dirty=imported;lastError='';
    reset(ui);title();const saved=await persist();
    if(res?.warning)toast(res.warning);
    return saved;
  }
  async function open(item){
    if(!item)return;
    const parsed=JSON.parse(item.text.replace(/^\uFEFF/,''));
    const preview=await project.inspect(parsed);
    const imported=!!preview.legacy||!/\.jfgraph$/i.test(item.path);
    const info=preview.data.workspace;
    const desc=`<p><b>${esc(fileName(item.path))}</b> · ${info.ids.length} 方 · ${zoneCount(preview.data)} 个分区</p>`;
    if(imported){
      const delta=preview.changes.length?`<ol>${preview.changes.map(s=>`<li>${esc(s)}</li>`).join('')}</ol>`:'<p>校验通过，未发现迁移冲突。</p>';
      if(!await confirm('导入'+(preview.legacy?' '+preview.legacy:'')+' 备份',desc+delta+'<p>将作为独立工程打开，不能撤销切换。请另存为新工程。</p>','确认导入'))return;
    }
    const ok=await replace(preview,fileName(item.path),{token:imported?null:item.token,imported,ui:{scope:'all'}});
    if(ok&&imported)toast('已导入个人工作区。按 Ctrl+S 另存新工程。');
    return ok;
  }
  async function execute(fn){
    if(busy)return false;busy=true;
    try{return await fn()}catch(e){await alert('文件操作未完成',e.message);return false}finally{busy=false}
  }
  async function copyLegacyDraft(){
    if(blocked)throw Error('请先另存当前工程，避免覆盖待恢复的草稿。');
    const text=await call('legacyDraft');
    if(!text)return;
    const saved=JSON.parse(text);
    if(saved?.data?.schema!==3)throw Error('这不是兼容的图谱草稿。已另存的工程请用 Ctrl+O 打开。');
    const preview=await project.inspect(saved.data),{data}=preview;
    const label=(typeof saved.name==='string'&&saved.name.trim()||'旧版草稿').slice(0,64);
    const desc=`<p><b>${esc(label)}</b> · ${data.workspace.ids.length} 方 · ${zoneCount(data)} 个分区</p>`;
    if(!await confirm('读取旧版草稿副本',desc+'<p>将替换当前工作区。旧版原件不会改动，副本可以另存为新工程。</p>','读取副本'))return;
    const ui={scope:'all',active:saved.ui?.active,mode:saved.ui?.mode};
    if(await replace(preview,label+'（副本）',{imported:true,ui}))toast('已读取副本。按 Ctrl+S 另存新工程。');
  }
  async function init(){
    const res=await call('init');recent=res.recent||[];
    let prefs={};
    if(res.draft)try{
      const x=JSON.parse(res.draft);(await project.inspect(x.data)).commit();
      name=typeof x.name==='string'?x.name.slice(0,128):project.generic?blankName:classicName;
      dirty=x.dirty===true;prefs=x.ui&&typeof x.ui==='object'?x.ui:{};
    }catch(e){blocked=true;lastError='旧草稿未通过校验，已保护原件';res.warning=lastError+'。请先另存新工程。'+e.message}
    if(res.warning&&!res.draft){blocked=true;lastError='请先另存工程'}
    reset(prefs);title();
    if(res.warning)await alert('恢复提示',res.warning);
    if(res.opening)await execute(()=>open(res.opening));
  }
  async function closing(){
    if(busy){await call('close',{allow:false});return}
    busy=true;
    try{
      const modal=document.querySelector('dialog[open]');
      if(document.querySelector('#groupEditor[open][data-dirty="true"]')){
        document.querySelector('#geStatus').textContent='请先保存整理或取消。';
        await call('close',{allow:false});return;
      }
      if(modal?.querySelector('textarea,input[name]')){
        toast('请先完成或取消当前编辑');await call('close',{allow:false});return;
      }
      if(modal)modal.close();
      let ok=!dirty&&blocked||await persist();
      if(!ok||dirty&&path){
        const decision=await confirm('关闭前保存工程？',`<p>${ok?'本机草稿已保存。下次启动可继续编辑，原工程文件暂未更新。':'本机草稿保存失败，请将当前内容另存为工程。'}</p>`,'保存工程',ok?'仅保留草稿':'放弃修改');
        ok=decision===2||decision===1&&await save();
      }
      await call('close',{allow:!!ok});
    }catch(e){toast(e.message);await call('close',{allow:false})}finally{busy=false}
  }
  return {init,closing,changed,renamed,get name(){return name},get recent(){return recent},
    legacyDraft:()=>execute(copyLegacyDraft),
    save:as=>execute(()=>save(as)),open:index=>execute(async()=>open(await call('open',index==null?{}:{index}))),
    export:()=>execute(async()=>{const out=await call('export',{text:JSON.stringify(project.dump(),null,2),name});if(out)toast('已导出工作区备份')}),
    fresh:()=>execute(()=>replace(project.fresh(),blankName)),
    classic:()=>execute(async()=>project.hasClassic?replace(project.classic(),classicName):open(await call('open')))};
}
