import {colors,openBox} from './panels.mjs';
import {$,esc,no,icon,dot} from './ink.mjs';
import {bindSearch,searchIndex,typing} from './match.mjs';

export function editArea({zone,rows,lib,zones,selection,save}){
  const selected=new Set(zone?.members??selection),available=new Set(rows.map(r=>r.n));
  const owners=new Map();
  for(const z of zones)if(z.id!==zone?.id)for(const n of z.members)owners.set(n,z.name);
  const search=searchIndex(rows),padding=zone?.padding??0;
  const style=Object.entries(colors).map(([color,label])=>`<label><input type="radio" name="color" value="${color}" ${color===(zone?.color||'jade')?'checked':''}>${dot(color)}${label}</label>`).join('');
  openBox(zone?'编辑区域':'新建区域',`<div class="area-editor">
    <label class="area-name">区域名称<input required name="name" autocomplete="off" maxlength="64" value="${esc(zone?.name)}" placeholder="输入名称"></label>
    <fieldset><legend>颜色</legend>${style}</fieldset>
    <label class="area-padding">边距<input type="range" name="padding" min="0" max="200" step="1" value="${padding}"><output>${padding}</output></label>
    <div class="area-tools"><strong id="areaCount" aria-live="polite"></strong><button type="button" id="areaOnly" aria-pressed="false">只看已选</button><button type="button" id="areaClear">清空选择</button></div>
    <label class="area-query">${icon('search')}<input id="areaFind" aria-label="查找区域成员" placeholder="查本图方名、别名或方号" type="search" autocomplete="off"></label>
    <div id="areaList" role="group" aria-label="区域成员"></div>
    <small id="areaInfo"></small></div>`,zone?'保存区域':'创建区域','',({name,color,padding})=>{
      name=name.trim();if(!name)throw Error('请填写区域名称');
      if(!selected.size)throw Error('请至少选择一首方剂');
      const props={name,color,padding:Number(padding)};
      if(zone)save({type:'zoneUpdate',id:zone.id,patch:{...props,members:[...selected]}});
      else save({type:'zoneCreate',...props,ids:[...selected]});
    });
  const list=$('#areaList'),find=$('#areaFind'),only=$('#areaOnly'),range=$('#aux [name=padding]');
  let onlySelected=false;
  function status(){
    $('#areaCount').textContent=`已选 ${selected.size} 方`;
    $('#areaClear').disabled=!selected.size;
    const moved=[...selected].filter(n=>owners.has(n));
    $('#areaInfo').textContent=moved.length?`${moved.length} 方将从原区域移入，方剂和关系不变。`:'区域跟随所选方剂，不改变位置和连线。';
  }
  function update(){
    let records=find.value.trim()?search(find.value):[...[...selected].map(n=>lib.get(n)).filter(Boolean),...rows.filter(r=>!selected.has(r.n))];
    if(onlySelected)records=records.filter(r=>selected.has(r.n));
    list.innerHTML=records.map(r=>`<label><input type="checkbox" value="${r.n}" ${selected.has(r.n)?'checked':''}><small>${no(r.n)}</small><span>${esc(r.name)}</span>${owners.has(r.n)?`<small>在${esc(owners.get(r.n))}</small>`:!available.has(r.n)?'<small>暂不在此图</small>':''}</label>`).join('')||'<small class="empty">没有匹配的方剂</small>';
    list.scrollTop=0;status();
  }
  range.oninput=()=>range.nextElementSibling.value=range.value;
  const live=bindSearch(find,update);
  list.onchange=e=>{
    if(live.sync())return;
    const id=Number(e.target.value);
    if(e.target.checked)selected.add(id);else selected.delete(id);
    if(onlySelected&&!e.target.checked)e.target.closest('label').remove();
    status();
  };
  only.onclick=()=>{onlySelected=!onlySelected;only.setAttribute('aria-pressed',onlySelected);update()};
  $('#areaClear').onclick=()=>{selected.clear();onlySelected=false;only.setAttribute('aria-pressed',false);update()};
  $('#aux form').onkeydown=e=>{
    if(live.composing||typing(e)||e.key!=='Enter')return;
    if(e.ctrlKey||e.metaKey){e.preventDefault();$('#accept').click()}
    else if(e.target===find){e.preventDefault();list.querySelector('input')?.click();find.select()}
  };
  update();
}
