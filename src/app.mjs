import './style.css';
import {applyRelationEdits} from '../domain/project.mjs';
import {createLibrary} from './library.mjs';
import {groupCatalog} from '../families/directory.mjs';
import {openGroupEditor} from './groupEditor.mjs';
import {pairView} from './pairView.mjs';
import {arrange,nodeBounds} from '../layout/layout.mjs';
import {mountStage} from '../canvas/stage.mjs';
import {mountLenses} from '../lenses/views.mjs';
import {generations,withLevels,isStep} from '../lenses/generation.mjs';
import {effectiveEdges,stemType,typeLabel} from '../audit/core/relations.mjs';
import {buildFamilies} from '../families/index.mjs';
import {buildCategories} from '../families/categories.mjs';
import {editArea} from './zones.mjs';
import {spatialAreas} from './spatialAreas.mjs';
import {branches} from '../families/branches.mjs';
import {rankPanel,rankGuide} from './tierPanel.mjs';
import {editSheet,editRelation} from './editor.mjs';
import {mountReader} from './reader.mjs';
import {scopeBar,overview,membership,openFamilies,depthPicker} from './scopes.mjs';
import {quick} from './quick.mjs';
import {loadCatalog,documents,connect} from '@host';
import {searchIndex,typing,bindSearch} from './match.mjs';
import {$,esc,icon,flag,btn,dot,shorten,split,no} from './ink.mjs';
import {toast,confirm,openBox,alert,menu,evidence,inspection,types,kind,tint} from './panels.mjs';
import {phoneShell} from './phone.mjs';
import './phone.css';
import './phone-dialogs.css';

async function boot(){
  const project=await createLibrary(await loadCatalog());
  let directory,findMatches,reference,libraryId,sourceGroups=[];
  const defaults=()=>({active:null,preview:null,selected:[],scope:'library',mode:'A',tool:'select',view:'map',tab:'方笺',snap:true,focus:false,showZones:true,side:true,hideLone:false,hideNames:false,excluded:[],lines:'main'});
  let chainSession=0;
  const inspected=()=>s.view==='chain'&&s.preview!=null&&lib.has(s.preview)?s.preview:s.active;
  const s=defaults();let v,lib,onMap,stage,lenses,docs,reader,families=[],anchors=[],categories=[],extent=0;
  const input=$('#query'),hits=$('#hits'),drawer=$('#inspector'),canvas=$('#stage');
  const mobile=phoneShell({get:()=>s,back:()=>trail.length?back():returnToMap(),cancel:()=>stage.cancel(),
    render:fit=>render(fit),closeSearch:()=>endSearch(),edited:()=>docs?.dirty,busy:()=>docs?.busy,
    menu:(list,el)=>menuAt(list,el),action:(key,el)=>actions[key]?.(el),
    current:()=>inspected(),context,help:body=>openBox('触控与阅读',body),toast});
  const family=()=>families.find(g=>g.id===s.scope&&g.kind==='lineage');
  const scopeGroup=()=>families.find(g=>g.id===s.scope)||categories.find(g=>g.id===s.scope);
  const inScope=n=>s.scope==='workspace'?onMap.has(n):s.scope==='library'?lib.has(n):!!scopeGroup()?.ids.includes(n);
  // 全景一旦已有独立布局，即使最后一方重新加入工程，也保留两个可切换的入口。
  const partial=()=>onMap.size!==lib.size||!!v.boards?.library;
  const projectScope=()=>partial()?'workspace':'library';
  const reading=()=>s.scope!==projectScope()||s.view==='chain'&&!onMap.has(s.active);
  const boardKey=()=>s.scope===projectScope()||s.scope.startsWith('class:')?null:s.scope;
  const board=()=>boardKey()?v.boards?.[boardKey()]??{positions:{},zones:[]}:v;
  const pointMap=()=>{const m=visible();return arrange(m.nodes,m.positions||{},s.mode,m)};
  const name=n=>lib.get(n)?.name||'未录方';
  const ids=()=>s.selected.length?s.selected:s.active==null?[]:[s.active];
  const valid=fn=>(...args)=>{try{return fn(...args)}catch(e){toast(e.message)}};
  const regularTip='空白处框选　空格拖动画布　右键拖动连线';
  const tip=t=>$('#tip').textContent=t||regularTip;
  const resize=()=>{if(s.view==='map')stage.fit();else lenses.fit()};
  const zoomLabel=scale=>{const z=$('#scale');if(z)z.textContent=Math.round(scale*100)+'%'};
  const automatic=z=>z?.id.startsWith('auto-')&&!board().zones.some(item=>item.id===z.id);
  function topics(g){
    if(!g||g.category)return [];
    const plan=g.kind==='lineage'?branches(g,g.ids.map(n=>lib.get(n))):
      g.custom?null:project.base.collectionSections?.[Number(g.editId.slice(5))];
    if(!plan)return [];
    const available=new Set(g.ids),tones=['jade','blue','gold','red','ink','blue'];
    return plan.map(({name,members},i)=>({id:'auto-'+(i+1),name,color:tones[i%tones.length],collapsed:false,members:members.filter(n=>available.has(n))})).filter(z=>z.members.length>=2);
  }
  const cachedAreas=new WeakMap();
  function areaPlan(g,current=false){
    if(!g||g.category||g.ids.length<6)return [];
    const nodes=g.ids.map(n=>lib.get(n)),scope=new Set(g.ids);
    const layoutEdges=g.edges??v.allEdges.filter(e=>scope.has(e.a)&&scope.has(e.b));
    const geometry=arrange(nodes,current?board().positions:{},s.mode,{atlas:true,familyRoot:g.root,familyLevels:g.levels,layoutEdges,families:anchors,freeBoard:true});
    return spatialAreas(geometry,g.root,name);
  }
  function sections(){
    const g=scopeGroup(),local=board();
    if(!g||g.category)return [];
    if(local.autoZones)return local.autoZones;
    const previous=cachedAreas.get(g);
    if(previous?.mode===s.mode)return previous.list;
    const list=areaPlan(g);
    cachedAreas.set(g,{mode:s.mode,list});return list;
  }
  function regions(){
    const claimed=new Set(board().zones.flatMap(z=>z.members));
    return sections().map(z=>({...z,members:z.members.filter(n=>inScope(n)&&!claimed.has(n))})).filter(z=>z.members.length>1||board().autoZones);
  }
  const inZone=id=>board().zones.find(z=>z.id===id)||regions().find(z=>z.id===id);
  const members=()=>new Set(board().zones.filter(z=>s.showZones&&z.collapsed).flatMap(z=>z.members));
  function refresh(){
    v=project.view();lib=new Map(v.catalog.map(r=>[r.n,r]));onMap=new Set(v.nodes.map(r=>r.n));
    findMatches=searchIndex(v.catalog,onMap);
    const db=project.base;
    if(libraryId!==project.libraryId){
      libraryId=project.libraryId;
      reference={edges:project.generic?[]:effectiveEdges(db.nodes,db.edges,db)};
    }
    v.originalEdges=project.generic?v.allEdges:effectiveEdges(v.catalog,v.allEdges,db);
    v.allEdges=applyRelationEdits(v.originalEdges,v.relationEdits);
    v.edges=v.allEdges.filter(e=>onMap.has(e.a)&&onMap.has(e.b));
    const computed=generations(v.catalog,v.allEdges,{generic:project.generic});
    v.tiers=withLevels(computed,v.levels);
    anchors=buildFamilies(v.catalog,v.allEdges,computed);
    sourceGroups=buildFamilies(v.catalog,v.allEdges,computed,[],v.allEdges,true);
    directory=groupCatalog(db,sourceGroups,lib,v.groupSettings);
    families=[...sourceGroups,...directory.groups];
    categories=project.generic?[]:buildCategories(v.catalog,v.allEdges,db.classification,db.classRoots);
    if(s.scope==='workspace'&&!partial())s.scope='library';
    const group=scopeGroup();
    if(!group&&!['workspace','library'].includes(s.scope))s.scope=projectScope();
    if(!group?.levels||extent>=group.depth)extent=0;
    const has=n=>s.view==='chain'?lib.has(n):group?group.ids.includes(n):s.scope==='workspace'?onMap.has(n):lib.has(n);
    if(!has(s.active)){s.active=group?.root??group?.ids[0]??(s.scope==='workspace'?v.nodes[0]?.n??null:null);s.selected=s.active==null?[]:[s.active]}
    s.selected=s.selected.filter(has);
    if(s.view!=='chain'||!lib.has(s.preview))s.preview=null;
  }
  function visible(){
    if(s.view==='chain')return {nodes:v.catalog,visible:v.catalog.map(n=>n.n),edges:v.allEdges,layoutEdges:v.allEdges};
    const chosen=scopeGroup(),local=board();
    const nodes=chosen?chosen.ids.filter(n=>!extent||!chosen.levels||chosen.levels.get(n)<=extent).map(n=>lib.get(n)):s.scope==='workspace'?v.nodes:v.catalog;
    const scope=new Set(nodes.map(r=>r.n));
    const layoutEdges=chosen?(family()?.edges??v.allEdges).filter(e=>scope.has(e.a)&&scope.has(e.b)):s.scope==='workspace'?v.edges:v.allEdges;
    const edges=s.view!=='map'||!s.excluded.length?layoutEdges:layoutEdges.filter(e=>!s.excluded.includes(kind(e)));
    const comparisons=s.excluded.includes('compare')?[]:v.comparisons.filter(e=>scope.has(e.a)&&scope.has(e.b)&&
      (chosen?.kind==='collection'||s.lines==='all'||s.active===e.a||s.active===e.b));
    const linked=new Set([...edges,...comparisons].flatMap(e=>[e.a,e.b]));
    const panorama=s.view==='map'&&s.scope==='library';
    return {libraryId,generic:project.generic,atlas:project.generic||s.scope!=='workspace'||nodes.length>52,scope:s.scope,readOnly:false,nodes,layoutEdges,edges,families:anchors,familyLevels:chosen?.levels,
      districts:null,freeBoard:true,comparisons,panorama,lines:s.lines,showZones:s.showZones,labelPins:local.labelPins??{},
      regions:s.view==='map'&&s.showZones&&chosen?regions().map(z=>({...z,members:z.members.filter(n=>scope.has(n))})).filter(z=>z.members.length):[],
      portals:panorama?new Set(sourceGroups.filter(g=>g.ids.length>=5).map(g=>g.root)):null,
      familyRoot:chosen?.root??null,positions:local.positions,zones:local.zones.map(z=>({...z,members:z.members.filter(n=>scope.has(n))})).filter(z=>z.members.length),
      visible:[...scope].filter(n=>s.view!=='map'||!s.hideLone||linked.has(n)||chosen?.root===n)};
  }
  function chooseScope(scope,target){
    const group=families.find(g=>g.id===scope)||categories.find(g=>g.id===scope);
    if(!group&&scope!=='library'&&scope!=='workspace')return;
    if(s.scope!==scope||s.active!==(target??group?.root??group?.ids[0]??null)||s.tab!=='方笺'||s.focus||extent||s.excluded.length||s.hideLone||s.lines!=='main')remember();
    stage.cancel();extent=0;s.preview=null;s.lines=project.generic?'all':'main';
    s.scope=scope==='workspace'?projectScope():scope;
    s.active=target??group?.root??group?.ids[0]??(s.scope==='workspace'?(onMap.has(s.active)?s.active:v.nodes[0]?.n??null):null);
    s.selected=s.active==null?[]:[s.active];
    s.hideLone=false;s.hideNames=false;s.excluded=[];s.focus=false;s.tab='方笺';s.side=true;s.tool='select';s.showZones=true;
    if(s.view==='chain'&&s.active==null)s.view='map';
    mobile.returnToGraph();sheetId=null;render(true);docs.changed(false);
  }
  document.addEventListener('change',e=>{
    if(e.target.matches('[data-wiring]')){remember();s.lines=e.target.value;s.focus=false;render(false);docs.changed(false);return}
    const g=family();if(!g||!e.target.matches('[data-extent]'))return;
    remember();extent=Number(e.target.value);s.active=g.root;s.selected=[g.root];s.tab='方笺';s.focus=false;
    s.hideLone=false;s.excluded=[];render(true);docs.changed(false);
  });
  function pickGroup(){openFamilies(s.view==='orbit'?categories:[],directory.groups,lib,s.scope,chooseScope,id=>organize(id,null,true))}
  function organize(initialId,member,reopen=false){
    const before=project.libraryId;
    openGroupEditor({families:directory.source,index:directory.index,lib,settings:v.groupSettings,initialId,member,
      save:settings=>{
        if(before!==project.libraryId)throw Error('方库已切换，请重新打开。');
        if(JSON.stringify(settings)===JSON.stringify(v.groupSettings))return;
        change({type:'setGroups',settings},'整理方群',true);
      },done:()=>{if(reopen&&before===project.libraryId)pickGroup()}});
  }
  function editOnMap(n){
    if(!onMap.has(n))mutation({type:'include',n});
    remember();s.scope=onMap.size===lib.size?'library':projectScope();extent=0;reveal(n,true,false);
  }
  const trail=[],recent=[];
  let sheetId,stageScope;
  const views={map:'松墨画布',orbit:'星轨层级',chain:'演化链'};
  function pagePosition(){
    const pane=drawer.querySelector('.sheet-content,.atlas-book');
    return {outer:drawer.scrollTop,inner:pane?.scrollTop||0,expanded:[...drawer.querySelectorAll('details')].map(d=>d.open)};
  }
  function putPosition(pos){
    const pane=drawer.querySelector('.sheet-content,.atlas-book');
    if(pos)drawer.querySelectorAll('details').forEach((d,i)=>{if(i<pos.expanded.length)d.open=pos.expanded[i]});
    if(pane)pane.scrollTop=pos?.inner||0;
    drawer.scrollTop=pos?.outer||0;
  }
  function updateBack(){
    const b=$('#goBack'),last=trail.at(-1);
    b.disabled=!last;
    b.title=last?`返回：${last.label}  Alt+←`:'没有更早的浏览记录';
  }
  // Keep navigation independent from the project's undo log. Never clone or restore formula data here.
  function remember(){
    const current=s.active!=null?name(s.active):scopeGroup()?.label||'全库';
    trail.push({label:`${current} · ${views[s.view]}`,state:{...s,selected:[...s.selected],excluded:[...s.excluded]},extent,
      page:pagePosition(),camera:s.view==='map'?stage.camera():null});
    if(trail.length>80)trail.shift();
    updateBack();
  }
  function back(){
    if(document.querySelector('dialog[open]'))return;
    $('#menu').hidden=true;endSearch();stage.cancel();
    while(trail.length){
      const prev=trail.pop(),state=prev.state;
      const group=categories.find(g=>g.id===state.scope)||families.find(g=>g.id===state.scope);
      if(!group&&!['workspace','library'].includes(state.scope))continue;
      const has=n=>state.view==='chain'?lib.has(n):group?group.ids.includes(n):state.scope==='workspace'?onMap.has(n):lib.has(n);
      if(state.active!=null&&!has(state.active))continue;
      Object.assign(s,state,{selected:state.selected.filter(has),tool:'select'});
      if(s.scope==='workspace'&&!partial())s.scope='library';
      extent=group?.levels&&prev.extent<group.depth&&group.levels.get(s.active)<=prev.extent?prev.extent:0;
      if(members().has(s.active))s.showZones=false;
      sheetId=null;render(true);
      if(prev.camera)stage.setCamera(prev.camera);
      putPosition(prev.page);docs.changed(false);break;
    }
    updateBack();
  }
  function sheet(){
    const n=inspected(),id=s.view+'-'+n+'-'+s.tab+'-'+s.scope;
    mobile.sync(n);
    const pos=id===sheetId?pagePosition():null;sheetId=id;
    if(n==null){drawer.innerHTML=overview(v,directory.groups,recent,s.view==='map',project.hasClassic);putPosition(pos);return}
    if(recent[0]!==n){const i=recent.indexOf(n);if(i!==-1)recent.splice(i,1);recent.unshift(n);recent.length=Math.min(recent.length,8)}
    const group=s.view==='chain'?null:scopeGroup();
    drawer.innerHTML=inspection({...s,active:n},{...v,publicEdition:!project.generic&&!project.privateCatalog,zones:s.view==='map'?board().zones:[]},lib);
    const pane=drawer.querySelector('.sheet-content');
    if(s.tab==='关系'){
      const extra=membership(sourceGroups,group,n,lib,directory.groups);
      const ranks=s.view==='orbit'&&!family()?rankPanel(v.tiers,s.active,name):'';
      const slot=pane.querySelector('.quick-row');
      if(slot)slot.insertAdjacentHTML('afterend',ranks+extra);else pane.insertAdjacentHTML('afterbegin',ranks+extra);
    }
    if(!onMap.has(n))pane.insertAdjacentHTML('beforeend',btn('addCurrent','add','加入本工程'));
    putPosition(pos);
  }
  function controls(data){
    updateBack();
    const g=family();
    const rail=$('#origins');
    const parents=g?v.allEdges.filter(e=>e.b===g.root):[];
    rail.hidden=!parents.length;
    rail.innerHTML=parents.length?`<strong>${esc(g.label)}的来路</strong>`+parents.map(e=>`<button data-stem="${e.a}" data-origin="${e.b}" title="查看${esc(typeLabel(e))}依据">${esc(name(e.a))}<small>${esc(typeLabel(e))}</small></button>`).join(''):'';
    const hand=btn('hand','hand','',s.tool==='hand'?'恢复选择模式  H':'平移画布  H',flag(s.tool==='hand')+' aria-keyshortcuts="H"');
    const routes=scopeBar(s.scope,scopeGroup(),onMap.size,lib.size,hand,partial());
    const leads=sourceGroups.find(row=>row.root===s.active&&row!==g);
    const open=leads?`<button class="open-branch" data-scope="${leads.id}" data-target="${s.active}" title="以${esc(leads.label)}为中心，查看 ${leads.ids.length-1} 首衍方">${icon('map')}<span>看衍方</span></button>`:'';
    $('#rangeControls').innerHTML=routes+open;
    const wires=data.panorama?`<select data-wiring aria-label="连线范围"><option value="main">演化关系</option><option value="all" ${s.lines==='all'?'selected':''}>全部关系</option></select>`:'';
    const edits=`${btn('undo','undo','','撤销编辑  Ctrl+Z',project.canUndo()?'':'disabled')}${btn('redo','redo','','重做编辑  Ctrl+Y',project.canRedo()?'':'disabled')}${btn('editTools','edit','编辑','方笺、关系与星轨层级')}`;
    const tool=s.tool==='link'?btn('select','select','结束连线'):'';
    const focus=btn('focus','focus',s.focus?'取消高亮':'高亮当前源流','',flag(s.focus)+(s.active==null?' disabled':''));
    const areas=btn('zones','zone','区域','新建或管理区域  Ctrl+G',' aria-haspopup="menu"');
    $('#extraTools').innerHTML=depthPicker(g,extent)+wires+tool+areas+edits+focus+btn('more','more','','画布选项');
    $('#foot').innerHTML=`<div class="legends">${Object.entries(types).map(([k,t])=>`<button data-kind="${k}" ${flag(!s.excluded.includes(k))} title="切换${t}连线"><i style="--tone:var(--${tint[k]})" class="line-key ${k}"></i>${t}</button>`).join('')}</div><div class="zoom-bar">${btn('out','minus','','缩小')}<button id="scale" data-act="fit" title="适应画布"></button>${btn('in','add','','放大')}${btn('fit','fit','','适应画布  Ctrl+0')}</div>`;
    if(g){
      $('#foot .legends').innerHTML=`<span class="family-key"><i class="line-key" style="--tone:var(--blue)"></i>加减与衍化</span><span class="family-key"><i class="line-key" style="--tone:var(--red)"></i>合方</span>`;
    }
    if(v.comparisons.length)$('#foot .legends').insertAdjacentHTML('beforeend',`<button data-kind="compare" ${flag(!s.excluded.includes('compare'))} title="切换并列对照"><i class="line-key compare"></i>对照</button>`);
    const multi=$('#multi');multi.hidden=s.selected.length<2;
    if(!multi.hidden)multi.innerHTML=`<b>${s.selected.length} 方</b>${btn('zoneNew','zone','圈为区域','圈为区域  Ctrl+G',' class="primary"')}${split}${btn('alignX','alignX','','竖向对齐')}${btn('alignY','alignY','','横向对齐')}${btn('spaceX','spaceX','','水平等距')}${btn('spaceY','spaceY','','垂直等距')}${split}${btn('review','check','复核')}${btn('deselect','cross','','取消选择')}`;
    if(s.view==='map')zoomLabel(stage.camera().s);
    mobile.controls();
  }
  function render(fit=false){
    const map=s.view==='map';
    const data=visible();
    $('#work').classList.toggle('wide',!s.side);drawer.hidden=!s.side;$('#unfold').hidden=s.side;$('#lenses').hidden=map;
    $('.board').classList.toggle('reading',!map);
    for(const b of document.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',String(b.dataset.view===s.view));
    $('#counts').textContent=map?`图面 ${data.visible.length} 方 · ${data.edges.length} 线　/　库内 ${v.catalog.length} 方`:`${scopeGroup()?.label||(s.scope==='library'?'全库总图':'本工程')} · ${data.visible.length} 方`;
    sheet();
    if(map){
      controls(data);canvas.classList.toggle('label-off',s.hideNames);
      const shown=stage.render({...s,phone:mobile.enabled,touchEdit:mobile.editing,sceneVersion:v,reviewed:v.reviewed,...data},{fit});stageScope=s.scope;
      if(data.panorama)$('#counts').textContent=`${data.visible.length} 方 · 显示 ${shown} / ${data.layoutEdges.length} 线`;
      zoomLabel(stage.camera().s);
    }
    else {
      const g=s.view==='chain'?null:family();
      let tiers=v.tiers;
      if(g){
        tiers=generations(data.nodes,data.layoutEdges);
        for(const [n,rank] of tiers.ranks)rank.level=g.levels.get(n);
        for(const e of data.layoutEdges)tiers.roles.set(`${e.a}/${e.b}`,e.t==='合方'?'合方':'演化');
      }
      if(s.view==='chain')$('#counts').textContent=`全库演化链 · ${lib.size} 方 · ${v.allEdges.length} 对关系`;
      lenses.render({libraryId,chainSession,preview:s.preview,generic:project.generic,offsets:v.offsets,comparisons:v.comparisons,kind:s.view,nodes:data.nodes,edges:data.layoutEdges,visible:data.visible,catalog:v.catalog,active:s.active,allEdges:v.allEdges,tiers,scope:s.view==='chain'?'library':s.scope,localFamily:!!g,scopeControls:s.view==='chain'?'':scopeBar(s.scope,scopeGroup(),onMap.size,lib.size,'',partial())+(g?depthPicker(g,extent):'')},{fit});
    }
    tip(!map?'点选方名查看源流，右键编辑方笺或关系':s.tool==='hand'?'拖动画布平移　再点手形或按 H 恢复选择':s.tool==='link'?'先选母方，再选子方　Esc 取消':reading()?'点选方名读方笺　右键编辑':regularTip);
    if(map&&s.tool==='select'&&scopeGroup())tip('拖动节点或区名　双击区名编辑　Ctrl+G 圈区　G 显隐');
    if(map&&s.tool==='select'&&data.panorama)tip(project.generic?'双击空白新建　双击节点编辑　右键拖动连线':'点主方名看衍方　双击圆点编辑　右键拖动连线');
  }
  function returnToMap(){
    const i=trail.findLastIndex(item=>item.state.view==='map');
    if(i<0){setView('map');return}
    trail.length=i+1;back();
  }
  function setView(view){
    if(s.view===view)return;
    if(view==='chain'&&s.active==null){toast('请先点选一首方剂，再查看它的演化链。');return}
    if(view!=='map')remember();
    else {
      const i=trail.findLastIndex(item=>item.state.view==='map');
      if(i>=0){
        const last=trail[i].state;
        trail.length=i+Number(last.scope!==s.scope||last.active!==s.active||last.tab!=='方笺');
      }else trail.length=0;
    }
    if(view==='chain')chainSession++;
    stage.cancel();mobile.returnToGraph();s.view=view;s.preview=null;s.tool='select';s.tab='方笺';s.focus=false;
    if(view==='map'&&scopeGroup()?.kind==='category'){
      const g=families.find(g=>g.kind==='lineage'&&g.root===scopeGroup().root&&g.ids.includes(s.active));
      s.scope=g?.id||'library';
    }
    render(view!=='map'||stageScope!==s.scope);
  }
  function reset(prefs){
    const menuRoot=$('#menu');menuRoot.hidden=true;menuRoot.replaceChildren();menuRoot.onclick=menuRoot.onkeydown=null;
    endSearch();hits.replaceChildren();stage.cancel();Object.assign(s,defaults());extent=0;trail.length=recent.length=0;sheetId=null;
    mobile.returnToGraph();
    if(project.generic)s.lines='all';
    if(typeof prefs.scope==='string')s.scope=prefs.scope.startsWith('class:')?'library':prefs.scope;if(prefs.mode==='B')s.mode='B';
    if(Number.isInteger(prefs.active)){s.active=prefs.active;s.selected=[prefs.active]}
    for(const k of ['snap','showZones','side','hideNames'])if(typeof prefs[k]==='boolean')s[k]=prefs[k];
    refresh();
    if(['all','main'].includes(prefs.lines))s.lines=prefs.lines;
    if(s.scope==='workspace'&&(!Number.isInteger(prefs.active)||!onMap.has(prefs.active))){s.active=onMap.has(3)?3:v.nodes[0]?.n??null;s.selected=s.active==null?[]:[s.active]}
    if(family()){
      if(Number.isInteger(prefs.extent)&&prefs.extent>0&&prefs.extent<family().depth&&family().levels.get(s.active)<=prefs.extent)extent=prefs.extent;
      s.selected=[s.active];
    }
    render(true);
    const c=prefs.camera;if(!family()&&c&&prefs.scope===s.scope&&prefs.free!==false&&[c.x,c.y,c.s].every(Number.isFinite)&&c.s>=0.04&&c.s<=8&&Math.max(Math.abs(c.x),Math.abs(c.y))<1e7)stage.setCamera(c);
  }
  function mutation(cmd,label){const result=project.apply(cmd,label);refresh();docs.changed();return result}
  function change(cmd,label,fit=false){
    const key=boardKey();
    if(key&&['reset','moveMany','zoneCreate','zoneUpdate','zoneRemove','zoneAssign','setAutoZones','labelPin'].includes(cmd.type))cmd={...cmd,board:key};
    const result=mutation(cmd,label);render(fit);return result;
  }
  function reveal(n,fit=false,record=true,highlight=false){
    if(!lib.has(n))return;
    if(record&&(s.active!==n||s.tab!=='方笺'||s.view!=='map'||!s.side||highlight&&!s.focus))remember();
    stage.cancel();s.preview=null;s.selected=[n];s.active=n;s.tab='方笺';s.focus=highlight;s.tool='select';s.hideLone=false;
    if(highlight){s.hideNames=false;s.excluded=[]}
    if(!inScope(n)||scopeGroup()?.kind==='category'){s.scope='library';extent=0;fit=true}
    if(extent&&family()?.levels.get(n)>extent){extent=0;fit=true}
    if(members().has(n))s.showZones=false;
    sheetId=null;s.side=true;s.view='map';mobile.inspect();render(fit);stage.center(n,highlight?1.24:.9);docs.changed(false);
    if(highlight)canvas.querySelector('.node.active')?.classList.add('search-located');
  }
  function select(selected,active,quiet=false){
    if(selected.length<=1&&(active!==s.active||s.tab!=='方笺'||!s.side))remember();
    if(selected.length===1){if(!mobile.enabled||!mobile.editing&&!quiet){s.side=true;mobile.inspect()}sheetId=null}
    s.selected=selected;s.active=active??selected[0]??(s.scope==='library'?null:s.active);s.tab='方笺';if(!selected.length)s.focus=false;
    render(false);docs.changed(false);
  }
  function openDistrict(scope){chooseScope(scope)}
  function move(coords,drop){
    try{change({type:'moveMany',look:s.mode,coords,...(drop?{drop}:{})},`移动 ${Object.keys(coords).length} 方${drop?'并调整分区':''}`)}
    catch(e){render();toast(e.message)}
  }
  function returnToProject(){
    s.scope=projectScope();extent=0;
    s.selected=s.selected.filter(n=>onMap.has(n));
    if(!onMap.has(s.active)){s.active=s.selected[0]??null;s.focus=false;s.tab='方笺'}
    if(!s.active&&s.view==='chain')s.view='map';
  }
  function travel(redo){
    if(redo?project.redo():project.undo()){
      const count=v.nodes.length;refresh();if(v.nodes.length!==count)returnToProject();
      if(s.active==null&&s.view==='chain')s.view='map';
      docs.changed();render(count!==v.nodes.length);toast(redo?'已重做':'已撤销');
    }
  }
  function freePoint(n,up){
    const pts=pointMap(),p=pts.get(n)||pts.values().next().value||{x:0,y:0};
    const boxes=[...pts].map(([i,t])=>nodeBounds(t,name(i)));
    for(let level=1;level<=100;level++)for(const delta of [0,1,-1,2,-2,3,-3]){
      const x=p.x+(up?-1:1)*(200+110*(level-1)),y=p.y+delta*88;
      if(boxes.every(b=>x+160<b.x||x-160>b.x+b.w||y+58<b.y||y-48>b.y+b.h))return{x,y};
    }
    return {x:p.x,y:p.y+1080};
  }
  function associate(n,up,target,where){
    quick({v,base:reference,citable:project.base.edges,n,up,target,newLinked:!!where,finish:({action,other,edge,a,b,node,up,compare})=>{
      const pos=where||freePoint(n,up);let added=other;
      if(action==='link')added=mutation(node?{type:'createLinked',node,edge,look:s.mode,...pos}:{type:compare?'editComparison':'editRelation',before:null,edge},`新增${compare?'对照':'关系'} · ${a?name(a):node.name} ${compare||!isStep(edge)?'与':'→'} ${b?name(b):node.name}`)||other;
      if(action==='restore'){
        if(compare)mutation({type:'resetComparison',a,b});
        else if(v.relationEdits.some(r=>r.before?.a===a&&r.before.b===b))mutation({type:'resetRelation',a,b});
        else mutation({type:'restoreLink',a,b,look:s.mode,...pos});
      }
      if(action==='include'){
        if(onMap.has(n)&&!onMap.has(other))mutation({type:'includeAt',n:other,look:s.mode,...pos});
        else mutation({type:'includeMany',ids:[n,other]});
      }
      if(s.view!=='map'&&action==='locate'){lenses.locate(other);return v}
      if(s.view==='chain'){
        s.preview=n===s.active?null:n;s.tab='关系';s.side=true;render(false);
        toast(compare?'对照已保存':'关系已保存');return v;
      }
      if(compare&&action!=='include'&&action!=='locate'&&!node){
        s.active=n;s.selected=[n];s.tab='关系';s.side=true;render();toast(action==='restore'?'已恢复对照':'对照已保存');return v;
      }
      s.hideLone=false;s.excluded=[];s.view='map';s.tool='select';s.active=n;s.tab='关系';s.selected=[n];s.focus=false;
      s.scope=onMap.has(n)&&onMap.has(added)?projectScope():'library';extent=0;
      if(members().has(added))s.showZones=false;
      render(false);stage.fit([n,added]);
      if(compare){toast(`并列对照 · ${name(n)} 与 ${name(added)}`);return v}
      const saved=v.allEdges.find(e=>e.a===(up?added:n)&&e.b===(up?n:added));
      toast(({restore:'已恢复底本关系',locate:'已定位已有关系',include:'已加入画布',link:'已保存个人关系'})[action]+(saved?' · '+relationName(saved):''));
      return v;
    }});
  }
  function edit(n,where,focus='name'){
    const row=n==null?null:lib.get(n);if(n!=null&&!row)return;
    const tier=v.tiers.ranks.get(n),level=v.levels[n]??null;
    editSheet({row,note:v.notes[n]||'',level,autoLevel:tier?.autoLevel??tier?.level,focus,save:cmd=>{
      if(!row&&where&&!reading())cmd.where={look:s.mode,...where};
      if(row&&!Object.keys(cmd.patch).length&&cmd.note===(v.notes[n]||'')&&cmd.level===level)return;
      const result=mutation(cmd,`${row?'编辑方笺':'新建方剂'} · ${cmd.patch.name||name(n)}`);
      if(!row){s.scope=projectScope();extent=0;reveal(result,true,false)}
      else {
        if(level!==cmd.level&&s.view==='orbit'&&family()){s.scope='library';extent=0}
        render(s.view==='orbit'&&level!==cmd.level);
      }
      toast(level===cmd.level?'方笺已保存':cmd.level==null?'已恢复自动分层':`已保存 · 星轨第 ${cmd.level+1} 层`);
    }});
  }
  function saveRelation(cmd){
    const {a,b}=cmd.edge||cmd.before||cmd;
    const beforeGroup=family();
    const parallel=cmd.type==='editComparison'||cmd.type==='resetComparison';
    const label=parallel||cmd.edge?.t==='对照'?'对照':'关系';
    const verb=cmd.type.startsWith('reset')?'恢复':cmd.type==='convertRelation'?'改判':cmd.edge?'编辑':'移除';
    mutation(cmd,`${verb}${label} · ${name(a)} 与 ${name(b)}`);
    if(beforeGroup&&family()&&!family().levels.has(s.active)){s.active=family().root;s.selected=[s.active]}
    if(s.view==='chain'&&!s.active){s.active=b;s.selected=[b]}
    if(!parallel)s.focus=false;render(!parallel);
    toast(verb==='恢复'?`已恢复原${label}`:cmd.edge?`${label}已保存`:`已移除${label}，可撤销`);
  }
  function addComparison(n){associate(n,false);$('#quick [data-dir=compare]')?.click()}
  const comparison=(a,b)=>v.comparisons.find(e=>e.a===Math.min(a,b)&&e.b===Math.max(a,b));
  function restoreComparison(a,b){saveRelation({type:'resetComparison',a,b})}
  function editComparison(a,b){
    const edge=comparison(a,b);if(!edge)return toast('当前方库已无此对照');
    const changed=v.comparisonEdits.find(r=>r.edge?.a===edge.a&&r.edge.b===edge.b);
    editRelation({edge,lib,compare:true,save:saveRelation,reset:changed?.before?()=>restoreComparison(a,b):null});
  }
  async function removeComparison(a,b){
    if(!comparison(a,b))return;
    const ok=await confirm('移除对照',`<p>${esc(name(a))} 与 ${esc(name(b))}</p><p>只移除并列对照，不改动方干或上下游关系。</p>`,'确认移除');
    if(ok)saveRelation({type:'editComparison',before:{a,b},edge:null});
  }
  function viewComparison(a,b,readerId){
    const e=comparison(a,b);if(!e)return toast('当前方库已无此对照');
    const run=fn=>readerId?resumeReader(readerId,fn):fn();
    pairView(e,lib,v.allEdges,{jump:chooseHit,edit:()=>run(()=>editComparison(a,b)),remove:()=>run(()=>removeComparison(a,b)),done:()=>{if(readerId)reader.open(readerId)}});
  }
  function resetEdge(a,b){saveRelation({type:'resetRelation',a,b})}
  function editEdge(a,b){
    const edge=v.allEdges.find(e=>e.a===a&&e.b===b);
    if(!edge)return toast('当前工程已无此关系');
    const changed=v.relationEdits.find(r=>r.edge?.a===a&&r.edge.b===b);
    editRelation({edge,lib,save:saveRelation,reset:changed?.before?()=>resetEdge(a,b):null});
  }
  const relationName=e=>isStep(e)?`${name(e.a)} → ${name(e.b)}`:`${name(e.b)} · ${stemType(e)}：${name(e.a)}`;
  async function edgeBox(a,b,source=family()?'lineage':'catalog'){
    const e=v.allEdges.find(x=>x.a===a&&x.b===b);
    if(!e)return toast('当前范围已无此关系，请重新选方。');
    const relation=esc(relationName(e));
    const res=await confirm(typeLabel(e)+' · 关系依据',`<h3>${relation}</h3>${evidence(e)}`,'编辑关系与依据');
    if(res)editEdge(a,b);
  }
  async function unlink(a,b){
    const e=v.allEdges.find(e=>e.a===a&&e.b===b);if(!e)return;
    if(await confirm('移除关系',`<p>${esc(relationName(e))}</p><p>只对当前工程生效，可用 Ctrl+Z 撤销。</p>`,'确认移除'))saveRelation({type:'editRelation',before:{a,b},edge:null});
  }
  function editZone(z){
    const rows=(scopeGroup()?.ids??(s.scope==='workspace'?[...onMap]:[...lib.keys()])).map(n=>lib.get(n));
    if(!rows.length)return toast('请先添加方剂');
    const auto=automatic(z),manual=new Set(board().zones.flatMap(a=>a.members));
    editArea({zone:z,rows:auto?rows.filter(r=>!manual.has(r.n)):rows,lib,zones:auto?regions():board().zones,selection:s.selected,save:cmd=>{
      s.showZones=true;
      const chosen=cmd.ids??cmd.patch.members;
      if(extent&&chosen.some(n=>family()?.levels.get(n)>extent))extent=0;
      s.hideLone=false;
      if(auto){
        const taken=new Set(chosen);
        const zones=sections().map(a=>a.id===z.id?{...a,...cmd.patch,members:[...chosen,...a.members.filter(n=>manual.has(n)||!inScope(n))]}:
          {...a,members:a.members.filter(n=>!taken.has(n))}).filter(a=>a.members.length);
        return change({type:'setAutoZones',zones},'编辑分区 · '+cmd.patch.name);
      }
      change(cmd,`${z?'编辑':'新建'}区域 · ${cmd.name??cmd.patch.name}`);
    }});
  }
  function zone(id,action){
    const z=inZone(id);if(!z)return;
    if(action==='toggle')return change({type:'zoneUpdate',id,patch:{collapsed:!z.collapsed}},(z.collapsed?'展开':'折叠')+' · '+z.name);
    if(action==='select'){
      const shown=new Set(visible().visible),chosen=z.members.filter(n=>shown.has(n));
      return chosen.length?select(chosen,chosen[0]):toast('此区域暂无可见成员，可从「编辑区域」调整');
    }
    if(action==='rename')return editZone(z);
    if(action==='remove')return confirm('解散区域',`<p>只移除「${esc(z.name)}」的区域标记。保留 ${z.members.length} 方的位置和所有连线。</p>`,'解散区域').then(ok=>{if(ok)change(automatic(z)?{type:'setAutoZones',zones:sections().filter(a=>a.id!==id)}:{type:'zoneRemove',id},'解散区域 · '+z.name)});
  }
  function manageZone(id){const z=inZone(id);return [z.name,['编辑区域',()=>zone(id,'rename'),'edit'],...(!automatic(z)?[[z.collapsed?'展开':'折叠',()=>zone(id,'toggle'),'zone']]:[]),['选中区内各方',()=>zone(id,'select'),'select'],['解散区域',()=>zone(id,'remove'),'delete']]}
  function zoneItems(){
    const zones=board().zones,selected=s.selected,auto=regions();
    const list=[['新建区域',()=>actions.zoneNew(),'zone','Ctrl+G']];
    if(auto.length||zones.length)list.push([s.showZones?'隐藏区域':'显示区域',actions.showAreas,'eye','G']);
    if(board().autoZones)list.push(['恢复默认分区',()=>{s.showZones=true;change({type:'setAutoZones',zones:null},'恢复默认分区')},'undo']);
    const group=scopeGroup(),study=topics(group);
    const replace=(zones,label)=>{s.showZones=true;change({type:'setAutoZones',zones},label)};
    if(group?.ids.length>=6)list.push(['按当前位置重新分区',()=>replace(areaPlan(group,true),'按位置分区'),'map']);
    if(study.length)list.push(['按原研读分组标色',()=>replace(study,'按研读分组标色'),'book']);
    if(auto.length)list.push(['清除图上分区',()=>replace([],'清除图上分区'),'minus']);
    const entry=z=>[`${z.name} · ${z.members.length} 方`,el=>menuAt(manageZone(z.id),el),'zone','›'];
    if(zones.length){
      list.push(null,'手动区域',...zones.map(entry));
      if(selected.length){
        const has=z=>z.members.some(n=>selected.includes(n));
        list.push(null,`已选 ${selected.length} 方`);
        if(zones.some(has))list.push(['从区域移出',()=>change({type:'zoneAssign',ids:selected,id:null}),'minus']);
        list.push(...zones.filter(z=>selected.some(n=>!z.members.includes(n))).map(z=>['加入 '+z.name,()=>{s.showZones=true;change({type:'zoneAssign',id:z.id,ids:selected})},'add']));
      }
    }
    if(auto.length)list.push(null,'图上分区',...auto.map(entry));
    return list;
  }
  function context({x,y,n,zone:id,a,b,world}){
    if(a){
      const e=v.allEdges.find(row=>row.a===a&&row.b===b);if(!e)return;
      const options=[relationName(e),['编辑关系与依据',()=>editEdge(a,b),'edit'],['查看依据',()=>edgeBox(a,b),'book']];
      if(v.relationEdits.some(r=>r.before&&r.edge?.a===a&&r.edge.b===b))options.push(['恢复原关系',()=>resetEdge(a,b),'undo']);
      options.push(null,['移除关系',()=>unlink(a,b),'delete']);
      return menu(options,x,y);
    }
    if(id)return menu(manageZone(id),x,y);
    if(!n)return menu([['在此新建方剂',()=>edit(null,world),'add','N'],['查找方剂',()=>input.focus(),'search','Ctrl+F'],['新建关系',()=>editRelation({lib,save:saveRelation}),'link'],null,['查看全图',resize,'fit','Ctrl+0'],['撤销编辑',actions.undo,'undo','Ctrl+Z',!project.canUndo()],['重做编辑',actions.redo,'redo','Ctrl+Y',!project.canRedo()]],x,y);
    if(!lib.has(n))return;
    if(s.view==='map'&&!s.selected.includes(n))select([n],n,true);
    const items=[name(n),['编辑方笺',()=>edit(n),'edit','F2'],['调整星轨层级',()=>edit(n,null,'level'),'orbit'],['编辑批注',()=>noteFor(n),'note'],null,
      ['添加上游',()=>associate(n,true),'link','Alt+↑'],['添加下游',()=>associate(n,false),'link','Alt+↓'],['添加对照',()=>addComparison(n),'group'],
      ['关系与依据',()=>{if(s.view==='map')select([n],n);else if(n!==inspected())lenses.inspect(n);mobile.inspect();s.tab='关系';sheet()},'book']];
    items.push(['整理所属方群',()=>organize((directory.groups.find(g=>g.id===s.scope)||directory.groups.find(g=>g.ids.includes(n)))?.editId,n),'group']);
    if(s.view==='map')items.splice(2,0,['调整方名位置',()=>adjustLabel(n),'select','Alt + 拖动']);
    if(s.view==='orbit')items.splice(3,0,['调整星轨位置',()=>adjustPoint(n),'focus']);
    if(s.view!=='chain')items.push(['查看演化链',()=>{s.active=n;s.selected=[n];setView('chain')},'chain']);
    if(s.view==='map')items.push(['选中直接邻方',()=>neighbors(n),'map']);
    else items.push(['在松墨画布定位',()=>reveal(n,true,true,true),'map']);
    if(s.view==='map')items.push(null,['新建区域',()=>actions.zoneNew(),'zone','Ctrl+G'],['管理区域',()=>menu(zoneItems(),x,y),'zone','›']);
    if(s.view==='map'&&!reading())items.push(['移出所选方',()=>actions.remove(),'delete','Del']);
    else if(!onMap.has(n))items.push(['加入本工程',()=>editOnMap(n),'add']);
    menu(items,x,y);
  }
  function noteFor(n){
    return openBox('个人批注 · '+name(n),`<textarea rows="9" maxlength="20000" name="text" placeholder="写下校订意见或待查线索">${esc(v.notes[n])}</textarea>`,'保存批注','',({text})=>change({type:'note',n,text},'批注 · '+name(n)));
  }
  function pinLabel(n,offset){
    if(s.view!=='map'||!lib.has(n))return;
    try{
      change({type:'labelPin',look:s.mode,n,offset},`${offset?'调整':'恢复'}方名位置 · ${name(n)}`);
    }catch(e){toast(e.message)}
  }
  function adjustLabel(n){
    if(!n)return;
    const dot=canvas.querySelector(`.node[data-id="${n}"]`),text=dot?.querySelector('.name');
    const scale=stage.camera().s,r=Number(dot?.querySelector('.rim')?.getAttribute('r')??12);
    const bounds=text?.getBoundingClientRect();
    const rx=Math.max(20,bounds?.width/2||Math.min(9,[...name(n)].length)*7)/scale+r+9/scale;
    const ry=Math.max(10,bounds?.height/2||10)/scale+r+9/scale;
    const stored=board().labelPins?.[`${s.mode}-${n}`];
    const x=stored?.[0]??Number(text?.dataset.labelDx??0),y=stored?.[1]??Number(text?.dataset.labelDy??Math.round(ry));
    const slots=[['左上',-1,-1],['上方',0,-1],['右上',1,-1],['左侧',-1,0],['居中',0,0],['右侧',1,0],['左下',-1,1],['下方',0,1],['右下',1,1]];
    const field=(id,t,v)=>`<label>${t}<input type="number" name="${id}" min="-100000" max="100000" required step="any" value="${Math.round(v*100)/100}"></label>`;
    const dialog=openBox('方名位置 · '+name(n),`<div class="label-grid">${slots.map(([label,a,b])=>`<button type="button" data-label-slot="${label}" data-dx="${a}" data-dy="${b}">${label}</button>`).join('')}</div><div class="point-offset">${field('dx','左右偏移',x)}${field('dy','上下偏移',y)}</div><p class="quiet">只移动本图中的方名。按住 Alt 拖动圆点外的文字，也能直接调整。</p>`,'应用','恢复自动',data=>pinLabel(n,[Number(data.dx),Number(data.dy)]));
    const grid=$('#aux .label-grid');
    grid.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      $('#aux [name=dx]').value=Math.round(rx*Number(b.dataset.dx));
      $('#aux [name=dy]').value=Math.round(ry*Number(b.dataset.dy));
      for(const el of grid.querySelectorAll('button'))el.setAttribute('aria-pressed',String(el===b));
    };
    dialog.then(r=>{if(r?.choice===2)pinLabel(n,null)});
  }
  async function adjustPoint(n){
    const space=$('#lenses [data-spatial]')?.dataset.spatial==='true';
    const kind=space?'space':'flat', [x,y]=v.offsets[kind][n]||[0,0];
    const field=(k,t,z)=>`<label>${t}<input type="number" required name="${k}" step="any" min="-100000" max="100000" value="${z}"></label>`;
    const result=await openBox(`${space?'立体':'平面'}位置 · ${name(n)}`,`<div class="point-offset">${field('x','左右偏移',x)}${field('y',space?'前后偏移':'上下偏移',y)}</div><p class="quiet">相对自动位置调整。${space?'高度由星轨层级决定。':'向右、向下为正数。'}</p>`,'应用','恢复自动');
    if(!result)return;
    const dx=result.choice===2?0:Number(result.data.x),dy=result.choice===2?0:Number(result.data.y);
    if(dx===x&&dy===y)return;
    mutation({type:'pointOffset',kind,n,x:dx,y:dy},`调整${space?'立体':'平面'}位置 · ${name(n)}`);
    render();lenses.locate(n);
  }
  const neighbors=n=>{const data=visible();select([...new Set([n,...data.edges.filter(e=>[e.a,e.b].includes(n)).flatMap(e=>[e.a,e.b])])].filter(k=>data.visible.includes(k)),n)};
  const align=key=>{
    const dimension=key.endsWith('X')?'x':'y',axis=dimension==='x'?0:1;
    const map=pointMap(),pts=s.selected.map(n=>map.get(n)).sort((a,b)=>a[dimension]-b[dimension]);
    if(pts.length<2)return;
    const lo=pts[0][dimension],hi=pts.at(-1)[dimension],coords={};
    pts.forEach((p,i)=>{coords[p.n]=[p.x,p.y];coords[p.n][axis]=key.startsWith('align')?map.get(s.active)[dimension]:lo+(hi-lo)*i/(pts.length-1)});
    change({type:'moveMany',look:s.mode,coords},`${key.startsWith('align')?'对齐':'等距排布'} ${pts.length} 方`);
  };
  function menuAt(items,el){const b=el.getBoundingClientRect();menu(items,b.left,b.bottom+4)}
  const actions={
    file:el=>menuAt([
      ['新建空白库',docs.fresh,'add',__JF_WEB__?'':'Ctrl+N'],
      ['打开工程或导入备份',()=>docs.open(),'file','Ctrl+O'],
      __JF_WEB__?['保存与打开说明',docs.guide,'help']:['从文件导入旧版草稿副本…',docs.legacyDraft,'drive'],
      ['打开经典经方库',docs.classic,'book'],null,
      [__JF_WEB__&&!mobile.native?'下载工程 (.jfgraph)':'保存工程',()=>docs.save(),'save','Ctrl+S'],
      ...(__JF_WEB__?[]:[['另存为…',()=>docs.save(true),'save','Ctrl+Shift+S']]),
      [__JF_WEB__&&!mobile.native?'下载 JSON 备份':'导出工作区备份',docs.export,'drive'],null,
      ...(mobile.enabled?[['全库校核',()=>actions.catalog(),'book'],['触控与阅读',()=>mobile.guide(),'help'],null]:[]),
      ['修改工程名',()=>openBox('修改工程名',`<label>工程名<input type="text" name="name" maxlength="72" required value="${esc(docs.name)}"></label>`,'确认','',({name})=>{if(!name.trim())throw Error('请填写工程名');docs.renamed(name.trim())}),'edit'],
      ['操作记录',actions.history,'history'],
      ...(!__JF_WEB__&&docs.recent.length?[null,'最近打开',...docs.recent.map((p,i)=>[p.split(/[\\/]/).pop(),()=>docs.open(i),'file','',false,p])]:[])
    ],el),
    openLibrary:()=>docs.open(),classic:()=>docs.classic(),blank:()=>docs.fresh(),organize:()=>organize(),
    save:()=>docs.save(),catalog:()=>reader.open(inspected()),undo:()=>travel(false),redo:()=>travel(true),
    sidebar:()=>{if(mobile.enabled)return mobile.toggle();s.side=!s.side;render(true);docs.changed(false)},
    explain:()=>edit(inspected(),null,'analysis'),
    back,
    editTools:el=>menuAt([['新建方剂',actions.create,'add','N'],['编辑当前方',actions.update,'edit','F2',!s.active],['调整星轨层级',actions.level,'orbit','',!s.active],['新建关系',()=>editRelation({lib,from:s.active,save:saveRelation}),'link'],['连线',actions.link,'link','L'],['管理区域',()=>actions.zones(el),'zone','›'],[s.snap?'关闭吸附':'开启吸附',actions.snap,'snap'],null,['撤销编辑',actions.undo,'undo','Ctrl+Z',!project.canUndo()],['重做编辑',actions.redo,'redo','Ctrl+Y',!project.canRedo()],['修改记录',actions.history,'history'],['重置当前排布',()=>change({type:'reset',look:s.mode},undefined,true),'undo']],el),
    zones:el=>menuAt(zoneItems(),el),
    showAreas:()=>{s.showZones=!s.showZones;render(false);docs.changed(false)},
    zoneNew:()=>editZone(null),
    review:()=>{const chosen=ids();change({type:'review',ids:chosen,value:!chosen.every(i=>v.reviewed.includes(i))},`复核状态 · ${chosen.length} 方`)},
    reviewOne:()=>change({type:'review',ids:[inspected()],value:!v.reviewed.includes(inspected())},'复核状态 · '+name(inspected())),
    deselect:()=>select([],null),focus:()=>{if(s.active!=null){s.focus=!s.focus;render()}},snap:()=>{s.snap=!s.snap;render();docs.changed(false)},
    create:()=>edit(),update:()=>edit(inspected()),up:()=>associate(inspected(),true),down:()=>associate(inspected(),false),connect:()=>associate(inspected(),false),compare:()=>addComparison(inspected()),
    note:()=>noteFor(inspected()),level:()=>edit(inspected(),null,'level'),
    remove:async()=>{
      const picked=ids().filter(n=>onMap.has(n));if(!picked.length||reading())return;
      if(await confirm('移出所选方',`<p>从本工程画布移出 ${picked.length} 方，不删除方笺。坐标和旧版个人连线会移除，新版编辑的关系与批注保留。可用 Ctrl+Z 撤销。</p>`,'确认移出')){
        mutation({type:'removeMany',ids:picked});returnToProject();docs.changed(false);render(true);
      }
    },
    chain:()=>s.view==='chain'?lenses.locate(inspected()):setView('chain'),fit:resize,in:()=>stage.zoom(1.2),out:()=>stage.zoom(1/1.2),
    families:()=>pickGroup(),
    groupGuide:()=>openBox('方群与关系',`<p>箭头表示加减或合方，方干表示结构。紫色点划线是并列对照，不计代次。</p><p>选方群看同类方，选单方后点「看衍方」只看其下游。整理方群不改变连线。</p>`),
    history:()=>openBox('修改记录',`<p class="quiet">保留本工程最近 100 笔操作。</p>${v.logs.length?`<ol class="log">${[...v.logs].reverse().map(l=>`<li><time>${esc(new Date(l.time).toLocaleString())}</time>${esc(l.label)}</li>`).join('')}</ol>`:'<p>尚无编辑。</p>'}`),
    more:el=>menuAt([['选中直接邻方',()=>neighbors(s.active),'map','',s.active==null],[s.hideNames?'显示方名':'隐藏方名',()=>{s.hideNames=!s.hideNames;render()},'eye'],...(!family()?[[s.hideLone?'显示无连线方':'隐藏无连线方',()=>{s.hideLone=!s.hideLone;render(true)},'focus'],['清除显示筛选',()=>{s.excluded=[];s.hideLone=s.hideNames=false;render(true)},'fit'],[s.mode==='A'?'切换到第二排布':'切换到主排布',()=>{s.mode=s.mode==='A'?'B':'A';render(true);docs.changed(false)},'group']]:[]),[s.side?'收起方笺':'打开方笺',actions.sidebar,'side','Tab'],null,['方群读法',actions.groupGuide,'book'],['操作说明',actions.help,'help','F1']],el),
    help:()=>openBox('画布操作',`<div class="keylist">${[
      ['框选多个方剂','左键拖空白处'],['多选或取消一方','Ctrl + 单击'],['拖动视野','中键 / 空格 + 拖动'],
      ['只移动方名','Alt + 拖动圆点外的文字'],['锁轴拖动 / 暂停吸附','Shift / Alt'],
      ['拖动连线','右键从母方拖到子方'],['搜索添加上游 / 下游','Alt + ↑ / ↓'],['当前视图查方','Ctrl + F 或 /'],
      ['节点或关系菜单','单击鼠标右键'],['编辑窗口中保存','Ctrl + Enter'],['新建方剂 / 校订','N / F2'],
      ['将所选方编为一区','Ctrl + G'],['折叠或移动分区','点箭头或拖标题'],['显示分区 / 收起右栏','G / Tab'],
      ['显示全图 / 聚焦所选','Ctrl + 0 / F'],['撤销 / 重做','Ctrl + Z / Y'],
      __JF_WEB__?['打开 / 下载工程','Ctrl + O / S']:['新建 / 打开 / 保存工程','Ctrl + N / O / S']
    ].map(([t,k])=>`<div>${t}<kbd>${k}</kbd></div>`).join('')}</div>
    <p class="quiet">演化链默认锁定中心，单击读方，双击换中心。分区和手动层级不改上下游。</p>
    <p class="quiet">本工具用于文献研读。方库为药味和关系索引，不是诊断或用药建议。${__JF_WEB__?'网页只下载副本，请确认下载完成再关闭。':''}</p>`),
  };
  for(const k of ['hand','select','link'])actions[k]=()=>{
    stage.cancel();s.tool=k==='hand'&&s.tool==='hand'?'select':k;render();
  };
  for(const k of ['alignX','alignY','spaceX','spaceY'])actions[k]=()=>align(k);
  stage=mountStage(canvas,{select,move,labelPin:pinLabel,compare:viewComparison,link:(a,b)=>v.allEdges.some(e=>e.a===a&&e.b===b)?editEdge(a,b):editRelation({lib,from:a,to:b,save:saveRelation}),linkNew:(a,where)=>associate(a,false,null,where),edit,create:p=>edit(null,p),edge:edgeBox,editEdge,zone,context,zoom:zoomLabel,status:tip,district:openDistrict,beforeFit:remember});
  function selectInOrbit(n){
    mobile.inspect();
    if(n!==s.active||s.tab!=='方笺')remember();
    if(!inScope(n)){s.scope='library';extent=0}
    if(extent&&family()?.levels.get(n)>extent)extent=0;
    s.active=n;s.selected=[n];s.tab='方笺';s.side=true;
    sheetId=null;render();docs.changed(false);
  }
    const guide=()=>scopeGroup()?actions.groupGuide():openBox('星轨按什么分层',rankGuide(v.tiers,name));
  actions.rules=guide;
  actions.addCurrent=()=>editOnMap(inspected());
  function preview(n){
    if(s.view!=='chain'||(n!=null&&!lib.has(n)))return;
    mobile.inspect();
    s.preview=n===s.active?null:n;s.side=true;s.tab='方笺';sheetId=null;
    $('#work').classList.remove('wide');drawer.hidden=false;$('#unfold').hidden=true;
    sheet();
  }
  function chainGo(n){
    if(!lib.has(n))return;
    s.preview=null;
    if(!inScope(n)){s.scope='library';extent=0}
    if(extent&&family()?.levels.get(n)>extent)extent=0;
    s.active=n;s.selected=[n];s.tab='方笺';s.side=true;sheetId=null;render();docs.changed(false);
  }
  lenses=mountLenses($('#lenses'),{go:selectInOrbit,preview,chainGo,chainEdge:(a,b)=>edgeBox(a,b,'chain'),compare:viewComparison,context,detail:n=>{if(s.view==='chain')preview(n);reader.open(n)},exit:returnToMap,status:toast,guide,chooseScope,pickGroup});
  function resumeReader(n,action){
    const id=project.libraryId;action();
    const popup=document.querySelector('#formPanel[open],#quick[open],#aux[open]');
    const resume=()=>{if(id===project.libraryId&&lib.has(n))reader.open(n)};
    if(popup)popup.addEventListener('close',resume,{once:true});else resume();
  }
  reader=mountReader({getView:()=>({catalog:v.catalog,edges:v.allEdges,comparisons:v.comparisons,comparisonEdits:v.comparisonEdits}),
    edit:n=>resumeReader(n,()=>edit(n)),editEdge:(a,b,n)=>resumeReader(n,()=>editEdge(a,b)),associate:(n,up)=>resumeReader(n,()=>associate(n,up)),reveal:n=>chooseHit(n),
    compare:n=>resumeReader(n,()=>addComparison(n)),editComparison:(a,b,n)=>resumeReader(n,()=>editComparison(a,b)),viewComparison,
    removeComparison:(a,b,n)=>resumeReader(n,()=>removeComparison(a,b)),restoreComparison:(a,b,n)=>resumeReader(n,()=>restoreComparison(a,b))});
  docs=documents({project,reset,readUI:()=>({active:s.active,scope:s.scope,extent,mode:s.mode,side:s.side,lines:s.lines,showZones:s.showZones,snap:s.snap,hideNames:s.hideNames,camera:s.view==='map'?stage.camera():null}),toast,confirm,alert,initial:project.dump()});
  connect(()=>docs.closing());
  document.querySelectorAll('[data-icon]').forEach(i=>i.outerHTML=icon(i.dataset.icon));
  let matches=[],idx=0,term='',shown=0,marked;
  function hideHits(){hits.hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant')}
  function endSearch(){input.value='';matches=[];term='';idx=shown=0;marked=null;live.reset();hideHits();input.blur()}
  function chooseHit(n){
    endSearch();mobile.dismissSearch();mobile.inspect();
    if(s.view!=='map'){lenses.locate(n);return}
    reveal(n,true,true,true);canvas.focus({preventScroll:true});
  }
  function moreHits(to){
    const next=Math.min(matches.length,Math.max(shown+18,to+1));
    if(next<=shown)return;
    const label=text=>{
      const pos=text.indexOf(term);
      return pos<0?esc(text):esc(text.slice(0,pos))+'<mark>'+esc(term)+'</mark>'+esc(text.slice(pos+term.length));
    };
    hits.insertAdjacentHTML('beforeend',matches.slice(shown,next).map((r,i)=>{
      const alias=!r.name.includes(term)&&r.aliases?.find(a=>a.includes(term));
      return `<button type="button" tabindex="-1" role="option" id="hit-${r.n}" data-hit="${r.n}" aria-setsize="${matches.length}" aria-posinset="${shown+i+1}"><small>${no(r.n)}</small><span>${label(r.name)}${alias?`<small>别名 ${label(alias)}</small>`:''}</span>${icon('next')}</button>`;
    }).join(''));
    shown=next;
  }
  hits.onscroll=()=>{if(shown<matches.length&&hits.scrollHeight-hits.scrollTop-hits.clientHeight<180)moreHits(shown)};
  function markHit(scroll=false){
    marked?.removeAttribute('aria-selected');
    if(idx>=shown)moreHits(idx);
    marked=matches[idx]?document.getElementById('hit-'+matches[idx].n):null;
    if(!marked){input.removeAttribute('aria-activedescendant');return}
    marked.setAttribute('aria-selected','true');input.setAttribute('aria-activedescendant',marked.id);
    if(scroll)marked.scrollIntoView({block:'nearest'});
  }
  function showHits(){
    const query=input.value.trim();
    if(!findMatches||!query){matches=[];hideHits();return}
    if(!hits.hidden&&term===query)return;
    term=query;idx=shown=0;marked=null;
    matches=findMatches(term);hits.hidden=false;input.setAttribute('aria-expanded','true');
    hits.innerHTML=matches.length?`<div class="menuTitle">${matches.length} 方</div>`:'<div class="empty" role="status">没有匹配的方剂</div>';
    hits.scrollTop=0;markHit();
  }
  function searchNow(){
    if(live.composing)return;
    if(!input.value.trim()){input.focus();toast('请输入方名或编号');return}
    if(hits.hidden||term!==input.value.trim()||!matches.length)showHits();
    if(matches[idx])chooseHit(matches[idx].n);else input.focus();
  }
  const live=bindSearch(input,showHits);
  input.form.onsubmit=e=>{e.preventDefault();if(!live.composing)searchNow()};
  input.onfocus=showHits;
  input.onkeydown=e=>{
    if(live.composing||typing(e))return;
    live.sync();
    if(e.key==='Escape'){e.preventDefault();endSearch();return}
    if(e.key==='Enter'){e.preventDefault();if(!e.repeat)searchNow();return}
    if(['ArrowUp','ArrowDown'].includes(e.key)){
      e.preventDefault();if(hits.hidden)showHits();if(!matches.length)return;
      idx=(idx+(e.key==='ArrowDown'?1:-1)+matches.length)%matches.length;markHit(true);
    }
  };
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('.finder'))hideHits();if(!e.target.closest('#menu'))$('#menu').hidden=true},true);
  document.addEventListener('click',valid(e=>{
    const el=e.target.closest('button');if(!el||el.closest('dialog,#lenses,#stage,#menu'))return;
    const {act,view,tab,jump,unlink:remove,hit,kind:k}=el.dataset;
    if(el.dataset.viewComparison)viewComparison(...el.dataset.viewComparison.split('/').map(Number));
    else if(el.dataset.editComparison)editComparison(...el.dataset.editComparison.split('/').map(Number));
    else if(el.dataset.removeComparison)removeComparison(...el.dataset.removeComparison.split('/').map(Number));
    else if(el.dataset.restoreComparison)restoreComparison(...el.dataset.restoreComparison.split('/').map(Number));
    else if(el.dataset.editEdge)editEdge(...el.dataset.editEdge.split('/').map(Number));
    else if(el.dataset.restoreEdge)resetEdge(...el.dataset.restoreEdge.split('/').map(Number));
    else if(el.dataset.stem)edgeBox(+el.dataset.stem,+el.dataset.origin,'stem');
    else if(el.dataset.scope)chooseScope(el.dataset.scope,el.dataset.target?Number(el.dataset.target):undefined);
    else if(el.dataset.proof)edgeBox(...el.dataset.proof.split('/').map(Number),'lineage');
    else if(el.dataset.member){const n=+el.dataset.member;if(s.view!=='map')lenses.locate(n);else reveal(n)}
    else if(act)actions[act]?.(el);
    else if(view)setView(view);
    else if(tab&&tab!==s.tab){remember();s.tab=tab;sheet()}
    else if(jump){if(s.view!=='map')lenses.inspect(+jump);else reveal(+jump)}
    else if(remove)unlink(...remove.split('-').map(Number));
    else if(hit&&!live.sync())chooseHit(+hit);
    else if(k){s.excluded=s.excluded.includes(k)?s.excluded.filter(x=>x!==k):[...s.excluded,k];render()}
  }));
  drawer.oncontextmenu=e=>{
    if(s.active==null||e.target.closest('textarea,input')||window.getSelection()?.toString())return;
    const compared=e.target.closest('[data-comparison]');
    if(compared){e.preventDefault();viewComparison(...compared.dataset.comparison.split('/').map(Number));return}
    const item=e.target.closest('[data-pair],[data-stem],[data-proof],[data-jump]');
    const pair=item?.dataset.pair||item?.dataset.proof;
    const jump=+item?.dataset.jump;
    const edge=pair?pair.split('/').map(Number):item?.dataset.stem?[+item.dataset.stem,+item.dataset.origin]:null;
    const n=inspected(),rel=jump&&v.allEdges.find(x=>x.a===jump&&x.b===n||x.b===jump&&x.a===n);
    e.preventDefault();context({x:e.clientX,y:e.clientY,...(edge?{a:edge[0],b:edge[1]}:rel?{a:rel.a,b:rel.b}:{n})});
  };
  document.addEventListener('keydown',valid(e=>{
    if(e.altKey&&e.key==='ArrowLeft'&&!e.isComposing&&!document.querySelector('dialog[open]')){e.preventDefault();back();return}
    if(typing(e)||e.defaultPrevented||document.querySelector('dialog[open]')||e.target.closest('input,textarea,select,[contenteditable=true]'))return;
    const key=e.key.toLowerCase(),ctrl=e.ctrlKey||e.metaKey;
    if(key==='h'&&(e.repeat||ctrl||e.altKey))return;
    if(key==='escape'){if(!$('#menu').hidden){$('#menu').hidden=true;return}if(s.view!=='map')return returnToMap();stage.cancel();s.tool='select';s.selected=s.active==null?[]:[s.active];s.focus=false;render();return}
    const common={...(__JF_WEB__?{}:{s:()=>docs.save(e.shiftKey),o:()=>docs.open(),n:docs.fresh}),k:actions.catalog,'0':resize};
    let fn=ctrl&&key==='f'||key==='/'?()=>{input.focus();input.select()}:ctrl?common[key]:key==='f1'?actions.help:null;
    if(ctrl&&['z','y'].includes(key))fn=key==='y'||e.shiftKey?actions.redo:actions.undo;
    if(!ctrl&&s.active!=null&&key==='f2')fn=actions.update;
    if(e.altKey&&!ctrl&&s.active!=null&&['arrowup','arrowdown'].includes(key))fn=key==='arrowup'?actions.up:actions.down;
    if(s.view==='map'&&!fn){
      if(e.altKey&&s.active!=null)fn=({arrowup:actions.up,arrowdown:actions.down})[key];
      else if(ctrl)fn=({z:e.shiftKey?actions.redo:actions.undo,y:actions.redo,g:actions.zoneNew,a:()=>{const all=visible().visible;select(all,all.includes(s.active)?s.active:all[0])}})[key];
      else if(key==='f2'&&s.active==null)return;
      else fn=({v:actions.select,h:actions.hand,l:actions.link,n:actions.create,g:actions.showAreas,delete:actions.remove,tab:actions.sidebar,f2:actions.update,f:()=>stage.fit(ids())})[key];
    }
    if(fn){e.preventDefault();fn()}
  }));
  $('#shell').hidden=false;await docs.init();$('#loading').hidden=true;document.body.dataset.ready='true';
}
window.addEventListener('unhandledrejection',e=>toast(e.reason?.message||'操作失败，请重试。'));
boot().catch(e=>{document.body.dataset.ready='error';$('#loading div').textContent='启动失败 · '+e.message;console.error(e)});
