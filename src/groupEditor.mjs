import {projectDirectory} from '../families/directory.mjs';
import {esc,icon,no} from './ink.mjs';
import {bindSearch,groupSearch,searchIndex,typing} from './match.mjs';
import './groupEditor.css';

const empty = text => `<p class="ge-empty">${esc(text)}</p>`;
const key = text => text.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const search = (id,label,placeholder) => `<label class="ge-search">${icon('search')}<input type="search" id="${id}" aria-label="${label}" placeholder="${placeholder}" autocomplete="off"></label>`;
const action = (cmd,glyph,text,title=text,disabled=false) => `<button data-ge="${cmd}" title="${esc(title)}" aria-label="${esc(title)}" ${disabled?'disabled':''}>${glyph?icon(glyph):''}${text}</button>`;
const same = (a,b) => a?.label===b.label && a.ids.length===b.ids.length && a.ids.every((n,i)=>n===b.ids[i]);
const snapshot = ({id,label,ids},deleted=false) => ({id,label:label.trim(),ids:[...ids],deleted});

export function openGroupEditor({families,index,lib,settings,save,done,initialId,member}) {
  const rows=[...lib.values()], original=new Map(families.map(g=>[g.id,g]));
  const lookup=searchIndex(rows),groupsFor=groupSearch(rows);
  const entries=new Map((settings?.entries||[]).map(g=>[g.id,g]));
  const originalIds=new Set(entries.keys());
  let order=[...settings?.order||[]];
  const value=()=>entries.size||order.length?{entries:[...entries.values()],order}:null;
  const before=JSON.stringify(value());
  const project=()=>projectDirectory(families,index,lib,value());
  let dir=project(), current, trash=false, fresh=false, matches=[],memberSearch;
  const carried=lib.get(member);
  const repeated=new Set(), names=new Set();
  for(const {name} of rows){if(names.has(name))repeated.add(name);names.add(name)}

  const box=document.createElement('dialog');
  box.id='groupEditor';box.setAttribute('aria-labelledby','geTitle');
  box.innerHTML=`<header class="ge-head">
    <h2 id="geTitle">整理方群</h2><small>只改分组，不改方剂和关系。</small>
    ${action('new','add','新建方群','新建方群',!rows.length)}${action('close','cross','','关闭')}
    </header>
    <div class="ge-work">
      <section class="ge-catalog" aria-label="方群目录">
        <div class="ge-tabs"><button data-ge="active"></button><button data-ge="trash"></button></div>
        ${search('geSearch','搜索方群','群名、方名或方号')}
        <div id="geGroups" class="ge-scroll"></div>
      </section>
      <section class="ge-detail" aria-label="编辑方群">
        ${action('catalog','back','方群目录')}
        <div id="geSheet"></div>
      </section>
    </div>
    <div id="geWarning" role="alert" hidden></div>
    <footer class="ge-foot">${action('reset','history','重置全部')}
      <small id="geStatus" role="status"></small>${action('cancel','','取消')}
      <button class="primary" data-ge="save">保存整理</button>
    </footer>`;
  const $=sel=>box.querySelector(sel), cmd=name=>$(`[data-ge="${name}"]`);
  const list=$('#geGroups'), filter=$('#geSearch'), sheet=$('#geSheet');
  const selected=()=>list.querySelector('[aria-pressed=true]');
  const warn=message=>{const el=$('#geWarning');el.hidden=!message;el.textContent=message};
  function status(message='') {
    warn('');
    const dirty=fresh || JSON.stringify(value())!==before || (!trash&&current&&!current.label.trim());
    box.dataset.dirty=String(!!dirty);
    cmd('save').disabled=!dirty;
    cmd('reset').disabled=!value()&&!fresh;
    $('#geStatus').textContent=message||(dirty?'尚未保存':'');
  }

  function groupRows(groups,query,attribute) {
    const term=key(query),found=groupsFor(groups,term);
    const seen=new Set(), duplicates=new Set();
    for(const g of groups){
      const name=key(g.label);
      if(seen.has(name))duplicates.add(name);
      seen.add(name);
    }
    return found.map(({g,n})=>{
      const note=term&&n!==g.root?`含 ${no(n)} ${lib.get(n).name}`:g.custom?`自建 ${g.id.slice(6)}`:duplicates.has(key(g.label))?`原方号 ${no(g.root)}`:g.modified?'已整理':'';
      return `<button ${attribute}="${esc(g.id)}" aria-pressed="${current?.id===g.id}"><span>${esc(g.label)}${note?`<small>${esc(note)}</small>`:''}</span><small>${g.ids.length} 方</small></button>`;
    }).join('');
  }
  function renderList(reveal=false) {
    const q=filter.value.trim();
    list.innerHTML=groupRows(trash?dir.hidden:dir.all,q,'data-ge-group')||empty(q?'没有匹配的方群':trash?'没有已删除的方群':rows.length?'点「新建方群」开始。':'请先添加方剂。');
    cmd('active').textContent=`方群 ${q&&!trash?list.querySelectorAll('button').length:dir.all.length}`;
    cmd('trash').textContent=`已删除 ${dir.hidden.length}`;
    cmd('active').setAttribute('aria-pressed',!trash);
    cmd('trash').setAttribute('aria-pressed',trash);
    if(reveal)selected()?.scrollIntoView({block:'nearest'});
  }

  // 与底本相同的原组仍随工程自动更新，不把它固定为快照。
  function record(group,deleted=false) {
    const entry=snapshot(group,deleted);
    if(!deleted&&same(original.get(entry.id),entry))entries.delete(entry.id);
    else entries.set(entry.id,entry);
  }
  function valid() {
    if(!current||trash)return true;
    if(!current.label.trim()){warn('请填写方群名称。');$('#geName').focus();return false}
    if(!current.ids.length){warn('请至少加入一方。');pane('add');$('#geFind').focus();return false}
    return true;
  }
  function update(message='') {
    const creating=fresh;
    if(current.label.trim()&&current.ids.length){
      record(current);fresh=false;dir=project();
    }
    renderList(creating&&!fresh);status(message);tools();
  }
  function tools() {
    const pos=dir.main.findIndex(g=>g.id===current.id);
    cmd('up').disabled=pos<=0;
    cmd('down').disabled=pos<0||pos===dir.main.length-1;
    cmd('top').disabled=fresh||pos===0;
    cmd('merge').disabled=fresh||dir.all.length<2;
    cmd('revert').hidden=!original.has(current.id)||!entries.has(current.id);
    cmd('delete').textContent=fresh?'放弃新建':'删除方群';
    $('#gePosition').textContent=fresh?'新建方群':`第 ${pos+1} 位`;
  }
  function pane(which) {
    sheet.dataset.pane=which;
    for(const name of ['members','add'])cmd(name)?.setAttribute('aria-pressed',which===name);
  }
  function show(id,deleted=false,message='') {
    trash=deleted;fresh=false;
    const groups=trash?dir.hidden:dir.all;
    const group=groups.find(g=>g.id===id)||groups[0];
    current=group?snapshot(group,trash):null;
    renderList(true);renderSheet();status(message);
  }
  function renderSheet() {
    memberSearch=null;
    box.dataset.view=current?'detail':'list';
    if(document.documentElement.classList.contains('phone'))$('.ge-detail').scrollTop=0;
    if(!current){sheet.innerHTML=empty(trash?'没有已删除的方群。':rows.length?'新建方群，加入要一起研读的方剂。':'方库为空，请先添加方剂。');return}
    if(trash){
      sheet.innerHTML=`<div class="ge-name"><h3>${esc(current.label)}</h3>${action('restore','undo','恢复方群')}</div>
        <div class="ge-column"><h3>群内方剂 · ${current.ids.length}</h3><div class="ge-scroll" id="geMembers"></div></div>`;
      renderMembers();return;
    }
    sheet.innerHTML=`<div class="ge-name"><label for="geName">方群名称</label>
      <input id="geName" maxlength="128" autocomplete="off" placeholder="输入群名" value="${esc(current.label)}"></div>
      <div class="ge-order"><small id="gePosition"></small>${action('top','','置顶')}${action('up','down','上移')}${action('down','down','下移')}</div>
      ${carried?`<div class="ge-carry"><span>${no(member)}　${esc(carried.name)}</span><button data-ge="carry"></button></div>`:''}
      <div class="ge-tabs ge-switch"><button data-ge="members"></button>${action('add','add','添加方剂')}</div>
      <div class="ge-columns">
        <section class="ge-column ge-members"><h3 id="geCount"></h3><div class="ge-scroll" id="geMembers"></div></section>
        <section class="ge-column ge-add"><h3>添加方剂</h3>${search('geFind','查找要添加的方剂','方名、别名或方号，逗号分隔')}
          <div class="ge-batch" hidden><small></small><button data-ge="batch"></button></div>
          <div class="ge-scroll" id="geResults"></div>
        </section>
      </div>
      <div class="ge-actions">${action('merge','chain','归入其他方群')}${action('revert','','恢复原组')}<button data-ge="delete"></button></div>`;
    pane(fresh?'add':'members');tools();renderMembers();renderMatches();
    $('#geName').oninput=e=>{current.label=e.target.value;update()};
    memberSearch=bindSearch($('#geFind'),()=>{renderMatches();$('#geResults').scrollTop=0});
  }
  function renderMembers() {
    const {ids}=current;
    $('#geMembers').innerHTML=ids.map((n,i)=>{
      const name=lib.get(n)?.name||'未命名方剂';
      return `<div class="ge-row" data-ge-row="${n}"><small>${no(n)}</small><span>${esc(name)}</span>
        ${trash?'':action('earlier','down','',`上移 ${name}`,!i)+action('later','down','',`下移 ${name}`,i===ids.length-1)+action('remove','cross','',ids.length===1?'至少保留一方':`移除 ${name}`,ids.length===1&&!fresh)}</div>`;
    }).join('')||empty('点选方剂加入本群。');
    if(trash)return;
    $('#geCount').textContent=`群内方剂 · ${ids.length}`;
    cmd('members').textContent=`群内 ${ids.length} 方`;
    if(carried){cmd('carry').disabled=ids.includes(member);cmd('carry').textContent=ids.includes(member)?'已在群内':'加入本群'}
  }
  function renderMatches() {
    const input=$('#geFind').value.trim(), chosen=new Set(current.ids);
    const terms=[...new Set(input.split(/[,，;；、]+/).map(key).filter(Boolean))];
    // 多项录入时只取指定方号，不能把「3，205」扩展成所有 3 开头的方剂。
    const searchTerm=q=>{
      if(terms.length===1)return lookup(q);
      if(/^\d+$/.test(q))return lib.has(+q)?[lib.get(+q)]:[];
      const hits=lookup(q),exact=hits.filter(r=>[r.name,...r.aliases||[]].some(name=>key(name)===q));
      return exact.length?exact:hits;
    };
    matches=terms.length?[...new Set(terms.flatMap(searchTerm))]:rows;
    const available=matches.filter(r=>!chosen.has(r.n));
    const batch=$('.ge-batch');batch.hidden=!terms.length||matches.length<2||(terms.length===1&&/^\d+$/.test(terms[0]));
    batch.querySelector('small').textContent=`匹配 ${matches.length} 方`;
    cmd('batch').disabled=!available.length;
    cmd('batch').textContent=available.length?`全部加入 ${available.length} 方`:'均已加入';
    const results=$('#geResults');
    results.innerHTML=matches.map(r=>{
      const inGroup=chosen.has(r.n);
      const note=r.aliases?.length?`又名 ${r.aliases.join('、')}`:repeated.has(r.name)?r.comp:'';
      return `<button data-ge-add="${r.n}" ${inGroup?'disabled':''} title="${esc([no(r.n),r.name,r.comp].filter(Boolean).join(' · '))}">
        <small>${no(r.n)}</small><span>${esc(r.name)}${note?`<small>${esc(note)}</small>`:''}</span>${inGroup?'<small>已加入</small>':icon('add')}</button>`;
    }).join('')||empty('没有匹配的方剂，请换个方名或方号。');
  }
  function add(ids) {
    const count=current.ids.length;
    current.ids=[...new Set([...current.ids,...ids])];
    update(`已加入 ${current.ids.length-count} 方`);renderMembers();renderMatches();
    $('#geMembers').scrollTop=$('#geMembers').scrollHeight;
  }
  function moveGroup(direction) {
    const ids=dir.main.map(g=>g.id), pos=ids.indexOf(current.id), others=ids.filter(id=>id!==current.id);
    const to=direction==='top'?0:pos+(direction==='up'?-1:1);
    // 只写入排到目标位置所需的前缀，否则次要方群也会进入主列表。
    order=order.filter(id=>id!==current.id);
    for(const id of others.slice(0,to))if(!order.includes(id))order.push(id);
    const prev=others[to-1];
    order.splice(prev?order.indexOf(prev)+1:0,0,current.id);
    clearFilter();dir=project();renderList(true);tools();status();
  }

  function confirmChange(mode) {
    const merge=mode==='merge';
    const prompt=document.createElement('dialog');
    prompt.id='geConfirm';prompt.setAttribute('aria-labelledby','geQuestion');
    prompt.innerHTML=`<h2 id="geQuestion">${merge?'归入其他方群':'重置全部方群？'}</h2>
      ${merge?`<p>将「${esc(current.label)}」的 ${current.ids.length} 方归入：</p>
        ${search('geTargetSearch','搜索目标方群','群名、方名或方号')}<div class="ge-scroll" id="geTargets"></div>`:''}
      <p role="status">${merge?'合并时自动去重，原群移入「已删除」。':'自建方群与整理记录将被清除，恢复原有方群和顺序。'}</p>
      <footer class="ge-foot"><button data-ge="back">取消</button><button class="primary" data-ge="confirm" ${merge?'disabled':''}>${merge?'确认归入':'确认重置'}</button></footer>`;
    let target,targetSearch;
    const confirm=prompt.querySelector('[data-ge=confirm]');
    if(merge){
      if(document.documentElement.classList.contains('phone'))prompt.querySelector('[data-ge=back]').autofocus=true;
      const targets=dir.all.filter(g=>g.id!==current.id);
      const items=prompt.querySelector('#geTargets'), find=prompt.querySelector('input'), hint=prompt.querySelector('[role=status]');
      const render=()=>{
        target=null;confirm.disabled=true;hint.textContent='合并时自动去重，原群移入「已删除」。';
        items.innerHTML=groupRows(targets,find.value,'data-ge-target')||empty('没有匹配的方群。');items.scrollTop=0;
      };
      targetSearch=bindSearch(find,render);render();
      find.onkeydown=e=>{if(!typing(e)&&!e.repeat&&e.key==='Enter')items.querySelector('button')?.click()};
      items.onclick=e=>{
        const b=e.target.closest('button');if(!b||targetSearch.sync())return;
        items.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed',false);b.setAttribute('aria-pressed',true);
        target=targets.find(g=>g.id===b.dataset.geTarget);confirm.disabled=false;
        const total=new Set([...target.ids,...current.ids]).size;
        hint.textContent=`「${target.label}」合并后 ${total} 方，重复 ${target.ids.length+current.ids.length-total} 方。原群移入「已删除」。`;
      };
    }
    prompt.querySelector('[data-ge=back]').onclick=()=>prompt.close();
    confirm.onclick=()=>{
      if(merge&&(targetSearch.sync()||targetSearch.composing||!target))return;
      prompt.close();clearFilter();
      if(merge){
        record({...target,ids:[...new Set([...target.ids,...current.ids])]});record(current,true);
      }else{entries.clear();order=[]}
      dir=project();show(target?.id,false,merge?'已归入，原群移至已删除':'已恢复原有方群');
    };
    prompt.onclose=()=>prompt.remove();document.body.append(prompt);prompt.showModal();
  }

  const groupFilter=bindSearch(filter,()=>{renderList();list.scrollTop=0});
  function clearFilter(){filter.value='';groupFilter.reset()}
  box.onkeydown=e=>{
    if(typing(e)||e.repeat||e.key!=='Enter')return;
    if(e.target===filter)list.querySelector('button')?.click();
    else if(e.target.id==='geFind'){
      const first=$('#geResults button');
      if(first&&!first.disabled&&e.target.value.trim()){first.click();e.target.select()}
    }else if(e.target.id==='geName'){pane('add');$('#geFind').focus()}
  };
  box.onclick=e=>{
    const b=e.target.closest('button');if(!b||b.disabled)return;
    const {ge,geGroup,geAdd}=b.dataset;
    if(geGroup&&groupFilter.sync()||(geAdd||ge==='batch')&&memberSearch?.sync())return;
    if(ge==='close'||ge==='cancel'){box.close();return}
    if(ge==='reset'){confirmChange('reset');return}
    if(ge==='members'||ge==='add'){
      pane(ge);
      if(ge==='add'){
        if(document.documentElement.classList.contains('phone'))$('#geFind').scrollIntoView({block:'nearest'});
        else $('#geFind').focus();
      }
      return;
    }
    if(ge==='carry'||geAdd){add([geAdd?Number(geAdd):member]);return}
    if(ge==='batch'){add(matches.map(r=>r.n));return}
    const row=b.closest('[data-ge-row]');
    if(row){
      const n=Number(row.dataset.geRow),ids=current.ids,pos=ids.indexOf(n);
      ids.splice(pos,1);
      if(ge!=='remove')ids.splice(pos+(ge==='earlier'?-1:1),0,n);
      update();renderMembers();
      if(ge==='remove')renderMatches();
      else $(`[data-ge-row="${n}"]`)?.scrollIntoView({block:'nearest'});
      return;
    }
    if(ge==='revert'||(ge==='delete'&&fresh)){
      entries.delete(current.id);dir=project();clearFilter();show(current.id);return;
    }
    if(!valid())return;
    if(geGroup){show(geGroup,trash);return}
    if(ge==='catalog'){box.dataset.view='list';selected()?.scrollIntoView({block:'nearest'});return}
    if(ge==='active'||ge==='trash'){
      clearFilter();show(null,ge==='trash');box.dataset.view='list';list.scrollTop=0;return;
    }
    if(ge==='new'){
      let i=1;while(entries.has(`group:${i}`)||originalIds.has(`group:${i}`))i++;
      current={id:`group:${i}`,label:'',ids:carried?[member]:[]};fresh=true;trash=false;
      clearFilter();renderList();renderSheet();status();$('#geName').focus();return;
    }
    if(ge==='merge'){confirmChange('merge');return}
    if(ge==='delete'||ge==='restore'){
      const deleted=ge==='delete';record(current,deleted);clearFilter();dir=project();
      show(current.id,deleted,deleted?'已移入「已删除」':'已恢复方群');return;
    }
    if(['top','up','down'].includes(ge)){moveGroup(ge);return}
    if(ge==='save'){
      try{save(value())}catch(error){warn(error?.message||'未能保存，请重试。');return}
      box.close();
    }
  };
  box.onclose=()=>{box.remove();done()};
  document.body.append(box);
  show(initialId,dir.hidden.some(g=>g.id===initialId));
  if(!initialId&&!carried)box.dataset.view='list';
  box.showModal();selected()?.scrollIntoView({block:'nearest'});
}
