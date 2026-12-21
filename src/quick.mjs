import {bindType,typeField} from './relationTypes.mjs';
import {esc,icon,no} from './ink.mjs';
import {bindSearch,searchIndex,relations,typing} from './match.mjs';
import {evidence} from './panels.mjs';
import {proofQuote,sheetText,doseNotice} from './clean.mjs';
import {typeLabel} from '../audit/core/relations.mjs';

export function comparisonChoices(v,n){
  const ids=new Set(v.nodes.map(r=>r.n)),related=new Map(),hidden=new Map(),moved=new Map();
  const other=e=>e.a===n?e.b:e.b===n?e.a:null;
  for(const edge of v.comparisons||[])if(other(edge)!=null)related.set(other(edge),edge);
  for(const {before,edge} of v.comparisonEdits||[]){
    if(!before||other(before)==null||related.has(other(before)))continue;
    if(edge)moved.set(other(before),edge);
    else hidden.set(other(before),before);
  }
  const preferred=new Set([...related.keys()].filter(i=>!ids.has(i)));
  function status(i){
    if(related.has(i))return ids.has(i)&&ids.has(n)?'已有对照':'已有对照 · 可入图';
    if(hidden.has(i)||moved.has(i))return '原对照 · 可恢复';
    return ids.has(i)?'图中':'未入图';
  }
  return {ids,related,hidden,moved,preferred,status};
}

export function quick({v,base,citable=base.edges,n,up=false,target,newLinked=false,finish}){
  const records=new Map(v.catalog.map(r=>[r.n,r])),here=records.get(n);
  const box=document.createElement('dialog');box.id='quick';box.setAttribute('aria-labelledby','qTitle');
  const $=selector=>box.querySelector(selector);
  const phone=()=>document.documentElement.classList.contains('phone');
  box.innerHTML=`<div class="q-head"><div><div class="folio"><b></b>第 ${no(n)} 方　${esc(here.name)}</div><h2 id="qTitle">快速添加关系</h2></div><button id="qClose" aria-label="关闭">${icon('cross')}</button></div>
  <div class="q-directions"><button data-dir="up">添加上游</button><button data-dir="down">添加下游</button><button data-dir="compare">添加对照</button></div>
  <div class="q-work"><div class="q-list"><label class="q-input">${icon('search')}<input id="qFind" aria-label="查找关联方" aria-autocomplete="list" aria-controls="qItems" role="combobox" aria-expanded="true" placeholder="方名、别名或编号" type="search" autocomplete="off"></label><div id="qCount"></div><div id="qItems" role="listbox"></div><button id="qNew">${icon('edit')}新建个人方并关联</button></div>
  <div class="q-form"><div class="link-preview" aria-live="polite"></div>
    <div class="q-types">${typeField(true)}<label><span>关系标签</span><input id="qTag" maxlength="24" placeholder="选填，最多 24 字"></label></div>
    <div id="qFields"></div></div></div>
  <div id="qError" class="warning" role="alert" hidden></div><div class="aux-foot"><label id="qContinue"><input type="checkbox"> 继续为本方添加</label><button id="qCancel">取消</button><button class="primary" id="qSave" disabled>确认添加</button></div>`;
  document.body.append(box);box.showModal();box.addEventListener('close',()=>box.remove(),{once:true});
  const find=$('#qFind'),list=$('#qItems'),fields=$('#qFields'),save=$('#qSave'),err=$('#qError');
  let rel,lookup,index=-1,rows=[],chosen,newItem=false,action,shown=0,compare=false,draft={};
  const type=$('#qType'),tag=$('#qTag'),readType=bindType(box,value=>{
    if(compare!==(value==='对照')){
      compare=value==='对照';
      switchMode();
    }else{
      if($('#qAck'))$('#qAck').checked=false;
      preview();
    }
  });
  const renderMore=through=>{
    const stop=Math.min(rows.length,Math.max(through+1,shown+40));
    if(shown>=stop)return;
    list.insertAdjacentHTML('beforeend',rows.slice(shown,stop).map(r=>`<button type="button" tabindex="-1" role="option" id="opt-${r.n}" data-optn="${r.n}"><span>${esc(r.name)}</span><small>${no(r.n)}　${rel.status(r.n)}</small></button>`).join(''));
    shown=stop;
  };
  list.onscroll=()=>{if(list.scrollTop+list.clientHeight>=list.scrollHeight-120)renderMore(shown)};
  function warn(t){err.textContent=t;err.hidden=!t}
  function preview(){
    const other=newItem?$('#newName')?.value.trim()||'新方':chosen?.name||'选择方剂';
    if(compare){
      $('.link-preview').innerHTML=`<div><strong>${esc(here.name)}</strong></div><small>对照</small><div><strong>${esc(other)}</strong></div>`;
      return;
    }
    const role=rel.related.get(chosen?.n)?.t||rel.hidden.get(chosen?.n)?.t||readType();
    const stem=role?.endsWith('方干');
    $('.link-preview').innerHTML=`<div><small>${stem?esc(role):'上游'}</small><strong>${esc(up?other:here.name)}</strong></div>${stem?'—':icon('arrow')}<div><small>${stem?'使用此方干':'下游'}</small><strong>${esc(up?here.name:other)}</strong></div>`;
  }
  function choose(r,personal=false,keepDraft=false){
    if(index>=shown)renderMore(index);
    list.querySelector('[aria-selected="true"]')?.removeAttribute('aria-selected');
    const b=list.children[index];
    if(!personal&&b){b.setAttribute('aria-selected','true');find.setAttribute('aria-activedescendant',b.id);b.scrollIntoView({block:'nearest'})}else find.removeAttribute('aria-activedescendant');
    if(!keepDraft&&r&&r===chosen)return;
    if(!keepDraft)draft={};
    chosen=r;newItem=personal;warn('');save.disabled=true;save.textContent='确认添加';action='link';fields.innerHTML='';
    tag.value='';tag.parentElement.hidden=true;
    tag.previousElementSibling.textContent=compare?'对照提示':'关系标签';
    $('#qNew').setAttribute('aria-pressed',String(personal));
    $('.q-form').scrollTop=0;preview();
    if(!personal&&!r){fields.innerHTML=`<p class="empty">${rows.length?'请输入方名、别名或编号，或从列表选择方剂。':'没有匹配方剂'}</p>`;return}
    if(personal){
      fields.innerHTML=`<label>新方名<input id="newName" maxlength="128" placeholder="输入方名" value="${esc(find.value.trim().slice(0,128))}"></label><label>组成<input id="newComp" placeholder="选填"></label><label>原文<textarea id="newText" rows="3" maxlength="20000" placeholder="选填"></textarea></label>`;
      $('#newName').oninput=preview;if(!phone())$('#newName').focus();preview();
    }else{
      const existing=rel.related.get(r.n),hidden=rel.hidden.get(r.n);
      const comp=sheetText(r,'comp');
      if(comp)fields.innerHTML=`<div class="mini-comp"><p>${esc(comp)}</p>${/\d/.test(comp)?`<small>${esc(doseNotice)}</small>`:''}</div>`;
      if(existing){
        action=rel.ids.has(r.n)&&rel.ids.has(n)?'locate':'include';
        save.textContent=action==='locate'?(compare?'定位已有对照':'定位已有关系'):(compare?'加入画布并显示对照':'加入画布并显示关系');
        save.disabled=false;
        fields.insertAdjacentHTML('beforeend',`<div class="known">${icon('check')}${esc(typeLabel(existing))}</div>${evidence(existing)}`);return;
      }
      const moved=compare?rel.moved.get(r.n):v.relationEdits.find(x=>x.edge&&x.before?.a===(up?r.n:n)&&x.before.b===(up?n:r.n))?.edge;
      if(moved){
        const item=compare?'对照':'关系';
        action='restore';save.textContent='替换并恢复原'+item;
        const label=[records.get(moved.a).name,records.get(moved.b).name].map(esc).join(compare?' 与 ':moved.t.endsWith('方干')?' — ':' → ');
        fields.insertAdjacentHTML('beforeend',`<p class="warning">原${item}已改为「${label} · ${esc(moved.t)}」。恢复会移除此项修改和个人依据。</p><label class="ack"><input id="qReplace" type="checkbox">确认替换这条个人${item}</label>`);
        $('#qReplace').onchange=e=>{save.disabled=!e.target.checked};return;
      }
      if(!compare&&rel.cycles.has(r.n)){fields.insertAdjacentHTML('beforeend','<p class="warning">该方向会形成回环。可调整方向，或另选“添加对照”。</p>');return}
      if(hidden){action='restore';save.textContent=compare?'恢复原对照':'恢复原关系';save.disabled=false;fields.insertAdjacentHTML('beforeend',compare?'<p>此对照已隐藏，可恢复原记录。</p>':`<p>${esc(typeLabel(hidden))}</p>${evidence(hidden)}`);return}
    }
    tag.parentElement.hidden=false;
    save.disabled=false;
    if(compare){
      fields.insertAdjacentHTML('beforeend','<label>两方异同与依据<textarea id="qText" rows="3" maxlength="20000" placeholder="选填"></textarea></label><label>个人出处<input id="qSrc" maxlength="1024" placeholder="选填"></label>');
      save.textContent=personal?'新建并对照':'保存对照';
      return;
    }
    const child=up?here:personal?null:r,choices=[];
    const addChoice=(label,quote)=>{if(quote?.trim()&&!choices.some(c=>c.quote===quote))choices.push({label,quote})};
    if(child){
      for(const [k,label] of [['original','原文'],['root','方干'],['analysis','方解']])addChoice(label,sheetText(child,k));
      if(!child.user&&!v.tiers?.generic)for(const e of citable)if(e.b===child.n&&records.has(e.a))addChoice(`${records.get(e.a).name} · ${typeLabel(e)}`,proofQuote(e));
    }
    fields.insertAdjacentHTML('beforeend',`${choices.length?`<label>引用子方<select id="qRef">${choices.map((x,i)=>`<option value="${i}">${esc(x.label)}</option>`).join('')}</select></label><textarea aria-label="子方引文" id="qOriginal" rows="3" readonly></textarea>`:''}
    ${choices.length||!child?'<button class="cite" id="qQuote" title="未选文字时引用整段">引用选段</button>':''}
    <label>关系依据<textarea id="qText" rows="2" maxlength="20000" placeholder="选填"></textarea></label><label>个人出处<input id="qSrc" maxlength="1024" placeholder="选填"></label>
    <label class="ack"><input id="qAck" type="checkbox">确认方向</label>`);
    const original=child?$('#qOriginal'):$('#newText');
    if(choices.length){
      const ref=$('#qRef');
      ref.onchange=()=>{original.value=choices[+ref.value].quote};ref.onchange();
    }
    if(original){
      const cite=$('#qQuote');
      if(!child){cite.hidden=true;original.oninput=()=>{cite.hidden=!original.value.trim()}}
      cite.onclick=()=>{const {selectionStart:a,selectionEnd:b,value}=original;$('#qText').value=(a===b?value:value.slice(a,b)).trim();$('#qAck').checked=false};
    }
    save.textContent=personal?'新建并关联':rel.ids.has(r.n)?'保存关系':'入图并建立关系';
  }
  $('.q-form').oninput=e=>{if(e.target!==$('#qAck')&&$('#qAck'))$('#qAck').checked=false};
  function switchMode(){
    rel=null;
    if(live.sync())return;
    for(const s of ['#newName','#newComp','#newText','#qText','#qSrc','#qTag']){
      const input=$(s);
      if(input&&!input.closest('[hidden]'))draft[s]=input.value;
    }
    search(chosen?.n,newItem,true);
    for(const [s,value] of Object.entries(draft))if($(s))$(s).value=value;
    if($('#newText')&&$('#qQuote')&&!up)$('#qQuote').hidden=!$('#newText').value.trim();
    preview();
  }
  function search(id,personal=false,keepDraft=false){
    if(!rel){
      rel=compare?comparisonChoices(v,n):relations(v,base,n,up);
      lookup=searchIndex(v.catalog.filter(r=>r.n!==n),rel.preferred);
    }
    const query=find.value.trim();
    rows=lookup(query);
    index=rows.findIndex(x=>x.n===id);
    if(index<0&&query&&rows.length)index=0;
    list.replaceChildren();list.scrollTop=0;shown=0;renderMore(index);
    $('#qCount').textContent=(!query&&rel.preferred.size?(compare?'已有对照优先 · ':'已有关系优先 · '):'')+rows.length+' 方';
    const mode=compare?'compare':up?'up':'down';
    for(const b of box.querySelectorAll('[data-dir]')){
      const dir=b.dataset.dir;
      b.setAttribute('aria-pressed',String(mode===dir));
      if(dir==='compare')continue;
      b.hidden=compare&&up!==(dir==='up');
      b.textContent=compare?'返回添加关系':dir==='up'?'添加上游':'添加下游';
    }
    $('#qNew').textContent=compare?'新建个人方并对照':'新建个人方并关联';
    choose(personal?null:rows[index],personal,keepDraft);
  }
  if(target)find.value=String(target);
  const live=bindSearch(find,()=>{
    if(!rel)chosen=null;
    if($('#qAck'))$('#qAck').checked=false;
    if($('#qReplace')){$('#qReplace').checked=false;save.disabled=true}
    search();
  });
  find.onkeydown=e=>{
    if(typing(e))return;
    if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)&&rows.length){
      e.preventDefault();
      index=e.key==='Home'?0:e.key==='End'?rows.length-1:e.key==='ArrowDown'?(index+1)%rows.length:index<=0?rows.length-1:index-1;
      choose(rows[index]);
    }else if(e.key==='Enter'){
      e.preventDefault();if(chosen&&!e.repeat)(action==='link'?type:save).focus();
    }
  };
  list.onclick=e=>{const b=e.target.closest('[data-optn]');if(!b||live.sync())return;index=rows.findIndex(x=>x.n===+b.dataset.optn);choose(rows[index])};
  for(const b of box.querySelectorAll('[data-dir]'))b.onclick=()=>{
    if(b.getAttribute('aria-pressed')==='true')return;
    const parallel=b.dataset.dir==='compare';
    if(!parallel)up=b.dataset.dir==='up';
    if(compare!==parallel){type.value=parallel?'对照':'加减';type.dispatchEvent(new Event('change'))}
    else switchMode();
    if(!newItem&&!phone()){find.focus();find.select()}
  };
  $('#qNew').onclick=()=>{live.sync();choose(null,true);if(phone())$('#newName').focus()};
  $('#qClose').onclick=$('#qCancel').onclick=()=>box.close();
  save.onclick=()=>{
    if(live.sync()||live.composing||save.disabled||(!newItem&&(!chosen||rows[index]!==chosen)))return;
    if($('#qReplace')&&!$('#qReplace').checked)return;
    try{
      const m=newItem?0:chosen.n;const [a,b]=up&&!compare?[m,n]:[n,m];
      const data={a,b,action,up:!compare&&up,other:m,compare};
      if(action==='link'){
        const quote=$('#qText').value.trim(),src=$('#qSrc').value.trim(),tag=$('#qTag').value.trim();
        if(newItem){const name=$('#newName').value.trim();if(!name)throw Error('填写新方名后再保存。');data.node={name,original:$('#newText').value.trim(),comp:$('#newComp').value.trim()}}
        if(!compare&&!$('#qAck').checked)throw Error('请确认关系方向。');
        data.edge={a,b,quote,src,t:readType(),...(tag?{tag}:{})};
      }
      const latest=finish(data);if(!$('#qContinue input').checked||action==='locate')box.close();
      else{v=latest;rel=null;for(const row of v.catalog)records.set(row.n,row);find.value='';live.reset();search();if(phone())find.scrollIntoView({block:'nearest'});else find.focus()}
    }catch(e){
      warn(e.message);
      if(phone()){
        if(newItem&&!$('#newName').value.trim())$('#newName').focus();
        else if($('#qAck')&&!$('#qAck').checked)$('#qAck').parentElement.scrollIntoView({block:'nearest'});
      }
    }
  };
  box.onkeydown=e=>{
    if(typing(e)||e.defaultPrevented)return;
    if(e.key==='Escape'){e.preventDefault();box.close()}
    if(e.key==='Enter'&&e.ctrlKey){e.preventDefault();if(!e.repeat)save.click()}
  };
  search(target);
  if(newLinked)choose(null,true);else if(!phone()){find.focus();find.select()}
}
