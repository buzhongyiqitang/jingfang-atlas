import {bindType,typeField,relationCommand} from './relationTypes.mjs';
import {$,esc,icon,no} from './ink.mjs';
import {bindSearch,searchIndex,typing} from './match.mjs';
import {sheetText,proofQuote,personalSource} from './clean.mjs';
import './editor.css';

function invalid(input,message){
  input.setAttribute('aria-invalid','true');
  input.focus();
  throw Error(message);
}

function editor(kind,title,body,action,reset){
  const panel=$('#formPanel');
  panel.innerHTML=`<form data-editor="${kind}" autocomplete="off" novalidate>
    <div class="ed-head"><h2 id="formTitle">${title}</h2>
      <button type="button" class="dismiss" aria-label="关闭窗口">${icon('cross')}</button></div>
    <div class="ed-body">${body}</div>
    <p class="formError" role="alert" hidden></p>
    <div class="ed-foot">${reset?`<button type="button" data-reset>${icon('undo')}恢复原关系</button>`:''}
      <button type="button" class="dismiss">取消</button>
      <button type="submit" class="save" aria-keyshortcuts="Control+Enter Meta+Enter">${icon('check')}${action}</button></div>
  </form>`;
  const form=panel.querySelector('form'),error=form.querySelector('.formError');
  let busy=false;
  function clearError(){
    error.hidden=true;
    form.querySelector('[aria-invalid]')?.removeAttribute('aria-invalid');
  }
  async function commit(fn){
    if(busy||!panel.open)return;
    clearError();
    busy=true;
    form.setAttribute('aria-busy','true');
    try{
      const result=fn();
      if(result?.then)await result;
      if(form.isConnected)panel.close();
    }catch(err){
      error.textContent=err?.message||String(err);
      error.hidden=false;
    }finally{
      busy=false;
      form.removeAttribute('aria-busy');
    }
  }
  form.addEventListener('input',clearError);
  for(const button of form.querySelectorAll('.dismiss'))button.onclick=()=>{if(!busy)panel.close()};
  if(reset)form.querySelector('[data-reset]').onclick=()=>commit(reset);
  form.onkeydown=e=>{
    if(typing(e)||e.defaultPrevented)return;
    if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){
      e.preventDefault();if(!e.repeat)form.requestSubmit();
    }else if(e.key==='Escape'&&busy)e.preventDefault();
  };
  function show(focus,save){
    form.onsubmit=e=>{e.preventDefault();commit(save)};
    const input=form.elements.namedItem(focus)||form.querySelector('input');
    const phone=document.documentElement.classList.contains('phone');
    input.autofocus=!phone;
    panel.setAttribute('aria-labelledby','formTitle');
    panel.showModal();
    if(!phone||input.tagName==='SELECT')input.focus();
    if(!phone||kind==='sheet')input.scrollIntoView({block:'nearest'});
  }
  return {form,show};
}

const fields={name:'方名',aliases:'别名',comp:'组成',original:'原文',note:'个人批注',root:'方干',eye:'方眼',pattern:'病属',force:'方势',method:'法度',analysis:'方解'};
const area=(key,rows,hint='')=>`<label class="ed-${key}">${fields[key]}<textarea rows="${rows}" name="${key}" placeholder="${hint}"></textarea></label>`;

export function editSheet({row,note='',level=null,autoLevel,focus='name',save}){
  const auto=Number.isInteger(autoLevel)&&autoLevel>=0?`自动 · 第 ${autoLevel+1} 层`:'自动';
  const levels=Array.from({length:12},(_,i)=>`<option value="${i}">第 ${i+1} 层</option>`).join('');
  const {form,show}=editor('sheet',row?'编辑方笺':'新建方剂',`
    <div class="ed-id">
      <label>方名<input name="name" required placeholder="输入方名"></label>
      <label>别名<input name="aliases" placeholder="多个别名用顿号分隔"></label>
      <label>星轨层级<select name="level"><option value="">${auto}</option>${levels}</select></label>
    </div>
    ${area('comp',2,'药味、用量与炮制')}
    <div class="ed-reading">${area('original',5,'录入原文')}${area('note',5,'写下心得或待查线索')}</div>
    <div class="ed-section">${icon('book')}方义</div>
    <div class="ed-pair">${area('root',2)}${area('eye',2)}${area('pattern',2)}${area('force',2)}</div>
    ${area('method',2)}${area('analysis',6)}`,row?'保存方笺':'新建方剂');
  const controls=form.elements,initial={};
  controls.level.value=level??'';
  for(const key of Object.keys(fields)){
    const text=key==='note'?note:key==='aliases'?(row?.aliases||[]).join('、'):sheetText(row,key);
    controls[key].value=text;
    // Compare the displayed value, not source annotations or CRLF normalized by the browser.
    initial[key]=controls[key].value;
  }
  show(focus,()=>{
    const patch={};
    if(!controls.name.value.trim())invalid(controls.name,'请填写方名。');
    for(const key of Object.keys(fields)){
      const input=controls[key],text=input.value;
      if(text===initial[key]||key==='note')continue;
      if(key==='aliases'){
        const aliases=text.split(/[、，,；;\n]/).map(t=>t.trim()).filter(Boolean);
        if(aliases.length>32||aliases.some(t=>t.length>128))invalid(input,'别名最多 32 个，每个不超过 128 字符。');
        if(JSON.stringify(aliases)!==JSON.stringify(row?.aliases||[]))patch.aliases=aliases;
      }else if(key!=='name'||text.trim()!==initial.name)patch[key]=key==='name'?text.trim():text;
    }
    return save({type:'editSheet',n:row?.n??null,patch,note:controls.note.value===initial.note?note:controls.note.value,
      level:controls.level.value===''?null:Number(controls.level.value)});
  });
}

function endpoint(key,label){
  return `<div class="ed-end"><label><span>${label}</span><input name="${key}" role="combobox" required aria-expanded="false" aria-autocomplete="list" aria-controls="ed-list-${key}" placeholder="方名、别名或方号"></label>
    <div id="ed-list-${key}" class="ed-list" role="listbox" aria-label="${label}查找结果" hidden></div></div>`;
}

function picker(input,rows,lookup,selected){
  const list=input.closest('.ed-end').querySelector('.ed-list');
  const label=r=>`${no(r.n)}　${r.name.replace(/[\r\n]/g,'').trim()}`;
  let index=-1,matches=[];
  function close(){
    list.hidden=true;index=-1;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
  }
  function choose(r){
    input.value=r?label(r):'';
    live.reset();
    close();
  }
  function exact(){
    const value=input.value.trim(),id=value.normalize('NFKC');
    if(!value)return [];
    if(/^\d+$/.test(id))return rows.filter(r=>r.n===Number(id));
    const numbered=rows.find(r=>label(r)===value);
    return numbered?[numbered]:rows.filter(r=>r.name===value||r.aliases?.includes(value));
  }
  function resolve(){
    if(live.sync())invalid(input,'检索结果已更新，请核对方剂后再保存。');
    const results=exact();
    if(results.length!==1)invalid(input,results.length?'有同名方，请按方号选定。':'请输入有效方号，或从列表选定方剂。');
    return results[0].n;
  }
  function search(){
    close();
    const query=rows.find(r=>label(r)===input.value)?.name??input.value.trim();
    matches=lookup(query).slice(0,40);
    list.innerHTML=matches.map(r=>`<div id="${list.id}-${r.n}" role="option" data-n="${r.n}"><small>${no(r.n)}</small><span>${esc(r.name)}</span></div>`).join('')||'<p>未找到匹配的方剂</p>';
    list.hidden=false;list.scrollTop=0;
    input.setAttribute('aria-expanded','true');
    if(document.documentElement.classList.contains('phone'))input.scrollIntoView({block:'start',inline:'nearest'});
  }
  input.onfocus=()=>input.select();
  input.onclick=()=>{if(list.hidden)search()};
  const live=bindSearch(input,()=>{
    input.form.elements.convert.checked=false;
    if(input===document.activeElement)search();else close();
  });
  input.onblur=close;
  list.onmousedown=e=>e.preventDefault();
  list.onclick=e=>{
    const item=e.target.closest('[data-n]');
    if(item&&!live.sync()){
      choose(matches.find(r=>r.n===Number(item.dataset.n)));
      input.form.dispatchEvent(new Event('input'));
    }
  };
  input.onkeydown=e=>{
    if(typing(e)||e.ctrlKey||e.metaKey)return;
    if(e.key==='Escape'&&!list.hidden){e.preventDefault();close()}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      if(list.hidden)search();
      if(!matches.length)return;
      list.children[index]?.removeAttribute('aria-selected');
      index=e.key==='ArrowDown'?(index+1)%matches.length:index<=0?matches.length-1:index-1;
      const item=list.children[index];
      item.setAttribute('aria-selected','true');
      input.setAttribute('aria-activedescendant',item.id);
      item.scrollIntoView({block:'nearest'});
    }else if(e.key==='Enter'){
      e.preventDefault();
      if(list.hidden)search();
      const found=exact();
      if(index!==-1)choose(matches[index]);
      else if(found.length===1)choose(found[0]);
      else if(matches.length===1)choose(matches[0]);
      input.form.dispatchEvent(new Event('input'));
    }
  };
  choose(selected);
  return {resolve,reset(){live.reset();close()}};
}

export function editRelation({edge,lib,save,reset,from,to,compare=false}){
  const first=edge?.a??from?.n??from,last=edge?.b??to?.n??to;
  const type=edge?.t??(compare?'对照':'加减');
  const {form,show}=editor('relation','',`
    <div class="ed-route">
      ${endpoint('a','甲方')}
      <button type="button" data-reverse>互换</button>
      ${endpoint('b','乙方')}
    </div>
    <div class="ed-meta">${typeField(false,type)}
      <label><span>关系标签</span><input name="tag" maxlength="24" placeholder="选填，最多 24 字"></label>
      <label>个人出处<input name="src" maxlength="1024" placeholder="选填"></label></div>
    ${edge?.types?.length>1?`<p class="ed-original-types">原类型：${esc(edge.types.join(' / '))}</p>`:''}
    <label><span>关系依据</span><textarea name="quote" rows="5" maxlength="20000" placeholder="选填"></textarea></label>
    <label class="ed-convert" hidden><input type="checkbox" name="convert"><span></span></label>`,'保存关系',edge?.custom?reset:null);
  const {a,b,t,tag,quote,src,convert}=form.elements,rows=[...lib.values()];
  const lookup=searchIndex(rows),left=picker(a,rows,lookup,lib.get(first)),right=picker(b,rows,lookup,lib.get(last));
  const reverse=form.querySelector('[data-reverse]'),restore=form.querySelector('[data-reset]');
  if(restore&&type==='对照')restore.lastChild.textContent='恢复原对照';
  function draw(value){
    const parallel=value==='对照',stem=value.endsWith('方干');
    const label=parallel?'对照':'关系';
    form.querySelector('#formTitle').textContent=(edge?'编辑':'新建')+label;
    form.querySelector('.save').lastChild.textContent='保存'+label;
    for(const [input,text] of [[a,parallel?'甲方':stem?'方干':'上游方'],[b,parallel?'乙方':stem?'使用此方干的方剂':'下游方']]){
      input.previousElementSibling.textContent=text;
      input.closest('.ed-end').querySelector('.ed-list').setAttribute('aria-label',text+'查找结果');
    }
    reverse.title=parallel?'互换显示次序，不改变对照':'反转方向';
    reverse.setAttribute('aria-label',reverse.title);
    tag.previousElementSibling.textContent=parallel?'对照提示':'关系标签';
    quote.previousElementSibling.textContent=parallel?'两方异同与依据':'关系依据';
    convert.checked=false;
    convert.parentElement.hidden=!edge||parallel===(type==='对照');
    convert.nextElementSibling.textContent=convert.parentElement.hidden?'':parallel?
      '确认改为对照并移除原关系。要保留原关系，请另选“添加对照”。':
      `确认改为${value}并移除原对照。要保留原对照，请另建关系。`;
  }
  const readType=bindType(form,draw);
  draw(type);
  tag.value=edge?.tag??'';
  quote.value=proofQuote(edge);
  src.value=type==='对照'?edge?.src??'':personalSource(edge);
  const initial=edge&&{a:edge.a,b:edge.b,t:type,tag:tag.value,quote:quote.value,src:src.value};
  form.addEventListener('input',e=>{if(e.target===a||e.target===b||e.target===form)convert.checked=false});
  reverse.onclick=()=>{
    [a.value,b.value]=[b.value,a.value];
    left.reset();right.reset();
    form.dispatchEvent(new Event('input'));
  };
  show(!a.value?'a':!b.value?'b':'quote',()=>{
    const start=left.resolve(),end=right.resolve();
    if(start===end)invalid(b,'请选择两首不同的方剂。');
    if(!t.value)invalid(t,'请选择关系类型。');
    const nextTag=tag.value.trim();
    if(!convert.parentElement.hidden&&!convert.checked)invalid(convert,'请确认改判并移除原记录。');
    const cmd=relationCommand(initial,{a:start,b:end,t:readType(),quote:quote.value,src:src.value,
      ...(nextTag||initial?.tag?{tag:nextTag}:{})},convert.checked);
    if(!cmd)return;
    if(edge?.user||edge?.custom){
      if(quote.value===initial.quote)cmd.edge.quote=edge.quote??'';
      if(src.value===initial.src)cmd.edge.src=personalSource(edge);
    }
    return save(cmd);
  });
}
