import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { classic } from '../scripts/seed.mjs';
import { effectiveEdges } from '../audit/core/relations.mjs';
import { generations } from '../lenses/generation.mjs';
import { buildFamilies } from '../families/index.mjs';

const hooks = registerHooks({ load(url, context, next) {
  if (url.endsWith('/stage.css')) return { format:'module', source:'', shortCircuit:true };
  return next(url, context);
} });
const { mountStage } = await import('./stage.mjs');
hooks.deregister();

// Record SVG writes and raster passes without substituting the stage's scene, layout or gestures.
class Element {
  attrs = {}; style = {display:''}; dataset = {}; children = []; handlers = {}; writes = 0;
  clientWidth = 720; clientHeight = 360;
  constructor(tag) {
    this.tag = tag;
    const names = new Set();
    this.classList = {
      add: (...keys) => keys.forEach(key => names.add(key)), remove: key => names.delete(key),
      contains: key => names.has(key), toggle: (key,on) => on ? names.add(key) : names.delete(key),
    };
  }
  addEventListener(key, f) {this.handlers[key]=f}
  append(child) {
    if (child.tag === 'fragment') {for (const c of [...child.children]) this.append(c); return}
    child.remove(); child.parent=this; this.children.push(child);
  }
  remove() {if(this.parent)this.parent.children.splice(this.parent.children.indexOf(this),1);this.parent=null}
  replaceChildren(...children) {this.children=[];for(const c of children)this.append(c)}
  setAttribute(k,v) {
    this.writes++;
    this.attrs[k]=String(v);
    if(k==='class')this.classList.add(...v.split(' '));
    if(k.startsWith('data-'))this.dataset[k.slice(5)]=String(v);
  }
  removeAttribute(k){delete this.attrs[k]}
  getAttribute(k){return this.attrs[k]??null}
  getBoundingClientRect(){return {left:8,top:40,width:30,height:16}}
  closest(key) {return this.classList.contains(key.split('.')[1]) ? this : this.parent?.closest(key)??null}
  find(cls,id) {
    if(this.classList.contains(cls)&&(id==null||this.dataset.id===String(id)))return this;
    for(const c of this.children){const match=c.find(cls,id);if(match)return match}
  }
  focus(){}
  capture=new Set();
  hasPointerCapture(id){return this.capture.has(id)}
  setPointerCapture(id){this.capture.add(id)}
  releasePointerCapture(id){this.capture.delete(id)}
}

const edges = effectiveEdges(classic.nodes, classic.edges, classic);
const families = buildFamilies(classic.nodes, edges, generations(classic.nodes,edges));
function mount(extra={}) {
  const host = new Element('host'), calls = [], frames = new Map();
  let frame=0, passes=0;
  globalThis.window=new Element('window');
  globalThis.ResizeObserver=class { observe(){} disconnect(){} };
  globalThis.requestAnimationFrame=f=>{frames.set(++frame,f);return frame};
  globalThis.cancelAnimationFrame=id=>frames.delete(id);
  globalThis.document={
    documentElement: new Element('html'),
    createDocumentFragment:()=>new Element('fragment'),createElementNS:(_,tag)=>new Element(tag),
    createElement(tag){
      const el=new Element(tag);
      const ctx = new Proxy({clearRect(){passes++}}, {get:(o,k)=>o[k]??(()=>{})});
      el.getContext=()=>ctx;
      return el;
    },
  };
  const handlers={};
  for(const name of ['select','context','move','labelPin','edit','edge','create','district','zone']){
    handlers[name]=(...args)=>calls.push([name,...args]);
  }
  const stage=mountStage(host,handlers), svg=host.find('jf-stage');
  let model={phone:true,touchEdit:false,sceneVersion:{},scope:'library',mode:'A',tool:'select',
    nodes:classic.nodes,visible:classic.nodes.map(n=>n.n),positions:{},labelPins:{},edges,layoutEdges:edges,
    families,atlas:true,panorama:true,freeBoard:true,selected:[],active:null,lines:'main',...extra};
  function render(delta={}){model={...model,...delta};return stage.render(model)}
  render();
  const node=n=>svg.find('node',n);
  function event(type,id,x,y,target=svg,extra={}){
    svg.handlers['pointer'+type]({target,pointerId:id,pointerType:'touch',button:0,clientX:x,clientY:y,preventDefault(){},...extra});
    for(const [i,f] of frames){frames.delete(i);f()}
  }
  return {stage,svg,host,node,calls,render,event,passes:()=>passes};
}

test('手机全景点选复用 SVG，节点、常显标签、关联线和计数与重绘一致',()=>{
  const {node,svg,render}=mount();
  const a=node(3), b=node(620), label=b.find('name');
  const untouched=node(100).find('name'), writes=untouched.writes;
  assert.equal(label.style.display,'none');
  const selected=render({active:620,selected:[620]});
  assert.ok(node(3)===a && node(620)===b,'点选不能重建节点');
  assert.equal(b.getAttribute('aria-pressed'),'true');
  assert.equal(label.style.display,'');
  assert.equal(untouched.writes,writes);
  const count=()=>svg.find('wires').children.filter(e=>!e.style.display).length;
  assert.equal(selected,count());
  const other=render({active:3,selected:[3]});
  assert.equal(other,count());
  assert.equal(b.getAttribute('aria-pressed'),'false');
  assert.equal(label.style.display,'none');
  assert.ok(a.classList.contains('active'));
  const actual=svg.find('wires').children.map(g=>[g.style.display,g.classList.contains('traced'),g.find('wire').classList.contains('strong')]);
  assert.equal(render({sceneVersion:{}}),other);
  assert.ok(node(3)!==a,'数据刷新必须失效');
  assert.deepEqual(svg.find('wires').children.map(g=>[g.style.display,g.classList.contains('traced'),g.find('wire').classList.contains('strong')]),actual);
});

test('625 方、1074 线平移 120 帧只光栅化一次，结束后才更新 SVG 相机',()=>{
  const {node,svg,host,stage,event,calls,passes}=mount({lines:'all'});
  const world=svg.find('world'), before=world.writes, label=node(3).find('name'), writes=label.writes;
  const start=stage.camera();
  assert.equal(svg.find('nodes').children.length,625);
  assert.equal(svg.find('wires').children.length,1074);
  event('down',1,120,160,node(3));
  for(let i=1;i<=120;i++)event('move',1,120+i,160+i/3);
  assert.equal(passes(),1);
  assert.equal(world.writes,before);
  assert.equal(label.writes,writes);
  assert.ok(svg.classList.contains('compositing'));
  assert.equal(host.children.at(-1).hidden,false);
  event('up',1,240,200);
  assert.equal(world.writes,before+1);
  assert.equal(label.writes,writes);
  assert.equal(host.children.at(-1).hidden,true);
  assert.ok(Math.abs(stage.camera().x-start.x-120)<1e-8);
  assert.ok(Math.abs(stage.camera().y-start.y-40)<1e-8);
  assert.deepEqual(calls,[]);
});

test('捏合以移动中点为锚，松一指续拖、取消回滚，末指不触发点选',()=>{
  const {node,stage,event,calls,passes,svg}=mount();
  const start=stage.camera(), label=node(3).find('name'), before=label.writes;
  const ax=(200-8-start.x)/start.s, ay=(130-40-start.y)/start.s;
  event('down',1,100,130,node(3));event('down',2,300,130);
  for (let i=1;i<=50;i++) {
    event('move',1,100-i,130+i);
    event('move',2,300+3*i,130+i);
  }
  const {x,y,s}=stage.camera();
  assert.ok(Math.abs(s/start.s-2)<1e-9);
  assert.ok(Math.abs(ax*s+x+8-250)<1e-9);
  assert.ok(Math.abs(ay*s+y+40-180)<1e-9);
  assert.equal(label.writes,before);
  assert.ok(passes()<=3);
  event('up',1,50,180);event('move',2,470,200);
  assert.ok(Math.abs(stage.camera().x-x-20)<1e-8);
  event('cancel',2,470,200);
  assert.deepEqual(stage.camera(),start);
  assert.ok(!svg.classList.contains('compositing'));
  event('down',3,100,130);event('down',4,300,130);
  event('move',4,400,130);event('up',3,100,130);event('up',4,400,130);
  assert.ok(Math.abs(stage.camera().s/start.s-1.5)<1e-9);
  assert.ok(label.writes>before);
  assert.deepEqual(calls,[]);
});

test('浏览轻触点读、长按保留捕获避免抬指误点菜单、取消不触发菜单',async()=>{
  const {node,event,calls,svg}=mount();
  event('down',1,160,160,node(3));event('up',1,161,162);
  assert.deepEqual(calls,[['select',[3],3]]);
  event('down',2,140,160,node(5));event('cancel',2,140,160);
  event('down',3,120,160,node(4),{isTrusted:true});
  await new Promise(resolve=>setTimeout(resolve,540));
  assert.ok(svg.hasPointerCapture(3));
  event('up',3,120,160);
  let prevented=false;
  svg.handlers.touchend({cancelable:true,preventDefault(){prevented=true}});
  assert.ok(prevented,'WebView touchend must not synthesize an extra click on the menu');
  assert.deepEqual(calls.map(c=>c[0]),['select','context']);
  assert.equal(calls[1][1].n,4);
  assert.equal(calls[1][1].x,120);
});

const tinyNodes=classic.nodes.filter(row=>[3,4,5].includes(row.n));
const tiny={nodes:tinyNodes,visible:[3,4,5],layoutEdges:[],edges:[],positions:{'A-3':[0,0],'A-4':[60,0],'A-5':[120,0]},
  labelPins:{'A-4':[0,40]},families:[],touchEdit:true};

test('编辑拖点、拖名、框选；取消、丢捕获、二指接管不提交',()=>{
  const {stage,node,svg,event,calls}=mount(tiny);
  stage.setCamera({x:100,y:100,s:1});
  const point=node(4), label=point.find('name'), before=point.getAttribute('transform');
  assert.equal(svg.dataset.touch,'edit');
  event('down',1,168,140,point);event('move',1,190,152);
  assert.notEqual(point.getAttribute('transform'),before);
  event('cancel',1,190,152);
  assert.equal(point.getAttribute('transform'),before);
  const pose=label.getAttribute('transform');
  event('down',2,168,180,label);event('move',2,190,192);
  assert.notEqual(label.getAttribute('transform'),pose);
  svg.handlers.lostpointercapture({pointerId:2});
  assert.equal(label.getAttribute('transform'),pose);
  event('down',3,168,140,point);event('move',3,188,160);
  event('down',4,260,200);event('up',4,260,200);event('up',3,188,160);
  assert.equal(point.getAttribute('transform'),before);
  event('down',5,40,60);event('move',5,200,200);event('cancel',5,200,200);
  assert.deepEqual(calls,[]);
  event('down',6,168,140,point);event('move',6,190,152);event('up',6,190,152);
  assert.deepEqual(calls.splice(0),[['select',[4],4],['move',{4:[82,12]},undefined]]);
  event('down',7,168,180,label);event('move',7,200,190);event('up',7,200,190);
  assert.deepEqual(calls.splice(0),[['labelPin',4,[32,50]]]);
  event('down',8,40,60);event('move',8,200,200);event('up',8,200,200);
  assert.deepEqual(calls,[['select',[3,4],4]]);
});

test('小屏排图：主方入口文字覆盖圆点时仍能拖点',()=>{
  const {stage,node,event,calls}=mount(tiny);
  stage.setCamera({x:100,y:100,s:1});
  const label=node(4).find('name');
  label.classList.add('portal');
  event('down',1,168,140,label);event('move',1,180,160);event('up',1,180,160);
  assert.deepEqual(calls,[['select',[4],4],['move',{4:[72,20]},undefined]]);
});

test('桌面鼠标拖动仍移动节点，不创建手机层',()=>{
  const {stage,node,host,event,calls}=mount({...tiny,phone:false,touchEdit:false});
  stage.setCamera({x:100,y:100,s:1});
  const mouse={pointerType:'mouse'};
  event('down',1,168,140,node(4),mouse);event('move',1,180,160,node(4),mouse);event('up',1,180,160,node(4),mouse);
  assert.deepEqual(calls,[['select',[4],4],['move',{4:[72,20]},undefined]]);
  assert.equal(host.children.length,1);
});
