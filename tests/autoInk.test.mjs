import {test} from 'node:test';
import assert from 'node:assert/strict';
import {classic} from '../scripts/seed.mjs';
import {effectiveEdges} from '../audit/core/relations.mjs';
import {generations} from '../lenses/generation.mjs';
import {buildFamilies} from '../families/index.mjs';
import {arrange} from '../layout/layout.mjs';
import {spatialAreas} from '../src/spatialAreas.mjs';
import {paintRegions} from '../canvas/autoInk.mjs';
import {atlasLabels} from '../canvas/labels.mjs';

const names=new Map(classic.nodes.map(r=>[r.n,r.name]));
const edges=effectiveEdges(classic.nodes,classic.edges,classic);
const families=buildFamilies(classic.nodes,edges,generations(classic.nodes,edges));

function group({id,ids},mode='A') {
  const familyRoot=Number(id.slice(5));
  const layoutEdges=edges.filter(e=>ids.includes(e.a)&&ids.includes(e.b));
  const points=arrange(ids.map(n=>({n,name:names.get(n)})),{},mode,{atlas:true,freeBoard:true,families,familyRoot,layoutEdges});
  const nodes=new Map([...points].map(([n,p])=>[n,{p}]));
  return {nodes,all:points,names,selected:new Set(),familyRoot,zones:new Map(),regions:spatialAreas(points,familyRoot,n=>names.get(n))};
}

function draw(parent,tag,attrs={},textContent) {
  const el={tag,attrs,textContent,children:[],writes:0,style:{},classList:{toggle(){}},
    getAttribute(key){return this.attrs[key]??null},
    setAttribute(key,value){this.attrs[key]=String(value);this.writes++},
    remove(){parent.children.splice(parent.children.indexOf(this),1)},
  };
  parent?.children.push(el);
  return el;
}

function drawing(scene) {
  const paper=draw(null,'g'),headers=draw(null,'g');
  const paint=(s,x=600,y=350,w=1200,h=700)=>paintRegions(paper,headers,scene,scene,{s,x,y},{w,h},draw);
  return {paper,headers,paint};
}

function parse(el){
  assert.equal(el.tag,'path');
  assert.equal(el.attrs.class,'region-wash');
  const {d}=el.attrs;
  assert.match(d,/^M[-\d .LMZ]+Z$/);
  return d.slice(1,-1).split('ZM').map(part=>part.split('L').map(pair=>pair.split(' ').map(Number)));
}

function inside(rings,{x,y}){
  let crossings=0;
  for(const ring of rings){
    let [a,b]=ring.at(-1);
    for(const [c,d] of ring){
      if((b>y)!==(d>y)&&a+(c-a)*(y-b)/(d-b)>x)crossings++;
      a=c;b=d;
    }
  }
  return crossings%2===1;
}

// 取消方向相反的共边，余下必须是一条不分叉、不带洞的外轮廓。
function checkPartition(paths,caption){
  const edges=new Map();
  for(const rings of paths){
    for(const ring of rings){
      let a=ring.at(-1);
      for(const b of ring){
        if(String(a)!==String(b)&&!edges.delete(`${b}:${a}`)){
          assert(!edges.has(`${a}:${b}`),caption);
          edges.set(`${a}:${b}`,[String(a),String(b)]);
        }
        a=b;
      }
    }
  }
  const next=new Map(edges.values());
  assert.equal(next.size,edges.size,caption);
  const start=next.keys().next().value;
  let p=start;
  do{const q=next.get(p);assert(next.delete(p),caption);p=q}while(p!==start);
  assert.equal(next.size,0,caption);
}

function checkMembers(scene,paper,caption,checkRim){
  const paths=paper.children.map(parse);
  assert.equal(paths.length,scene.regions.length,caption);
  for(const [n,{p}] of scene.nodes){
    const owners=paths.flatMap((rings,i)=>inside(rings,p)?[paper.children[i].attrs['data-region']]:[]);
    const zone=scene.regions.find(z=>z.members.includes(n));
    assert.deepEqual(owners,zone?[zone.id]:[],`${caption} · ${n}`);
    if(checkRim&&zone){
      const rings=paths[scene.regions.indexOf(zone)];
      for(let j=0;j<12;j++){
        const a=j*Math.PI/6;
        assert(inside(rings,{x:p.x+Math.cos(a)*p.r,y:p.y+Math.sin(a)*p.r}),`${caption} · ${n} 方点边缘`);
      }
    }
  }
  return paths;
}

test('桂枝类放大后每个空间区仍为单个闭环，不裁剪视野外成员',()=>{
  const scene=group(classic.collections.find(c=>c.ids[0]===3));
  const {paper,paint}=drawing(scene);
  paint(3);
  assert.deepEqual(paper.children.map(el=>el.attrs.d.split('M').length-1),scene.regions.map(()=>1));
});

test('真实 18 群 A/B：所有成员在本区内，区区共边，缩放平移不改路径或标题锚点',()=>{
  assert.equal(classic.collections.length,18);
  for(const mode of ['A','B'])for(const collection of classic.collections){
    const scene=group(collection,mode),label=mode+collection.label;
    const original=structuredClone([...scene.nodes.values()].map(n=>n.p));
    const {paper,headers,paint}=drawing(scene);
    paint(.44);
    const paths=checkMembers(scene,paper,label,true);
    assert(paths.length>=2&&paths.every(rings=>rings.length===1),label);
    checkPartition(paths,label);
    const first=[...paper.children,...headers.children];
    const snapshot=()=>[paper.attrs,headers.attrs,...paper.children.map(el=>el.attrs),...headers.children.map(el=>el.attrs)];
    const initial=structuredClone(snapshot());
    assert.equal(headers.children.length,scene.regions.length);
    for(const [i,g] of headers.children.entries()){
      assert.equal(g.attrs.class,'region-handle');
      assert.equal(g.attrs['data-region'],scene.regions[i].id);
      assert.equal(Number(g.attrs['data-count']),scene.regions[i].members.length);
    }
    for(const n of scene.nodes.values())n.label={x:170,y:-50,rx:80,ry:18};
    for(const camera of [[3.5,-512,-42],[.06,1800,1350,300,285],[1.24,200,137]]){
      paint(...camera);
      assert.deepEqual(snapshot(),initial,label);
      [...paper.children,...headers.children].forEach((el,i)=>assert.equal(el,first[i]));
    }
    assert.deepEqual([...scene.nodes.values()].map(n=>n.p),original);
  }
});

test('原研读主题按实际成员着色，同组相邻部分合并，未归组点保留底色',()=>{
  for(const c of classic.collections){
    const scene=group(c);
    scene.regions=classic.collectionSections[c.id.slice(5)].flatMap((z,i)=>z.members.length<2?[]:[{...z,id:`auto-${i+1}`}]);
    const {paper,paint}=drawing(scene);
    paint(1);
    checkMembers(scene,paper,c.label,false);
  }
});

test('初次适配 18 群时标题在本区内，点击中心避开真实标签和方点',()=>{
  for(const c of classic.collections){
    const scene=group(c),points=[...scene.all.values()];
    for(const node of scene.nodes.values())node.g=draw(null,'g');
    const radius=axis=>Math.max(...points.map(p=>Math.abs(p[axis])+p.r));
    const s=Math.min(1.48,481/radius('x'),298/radius('y'));
    atlasLabels(scene,scene,draw)({s});
    const {paper,headers,paint}=drawing(scene);
    paint(s);
    for(const [i,handle] of headers.children.entries()){
      const [x,y]=handle.attrs.transform.slice(10,-1).split(' ').map(Number);
      assert(inside(parse(paper.children[i]),{x,y}),c.label);
      for(const {p,label:l} of scene.nodes.values()){
        assert(Math.hypot(x-p.x,y-p.y)>Math.max(p.r+5,22),c.label);
        if(l)assert(Math.abs(x-p.x-l.x)>l.rx||Math.abs(y-p.y-l.y)>l.ry,c.label);
      }
    }
  }
});

test('重复平移无 DOM 写入，拖动、改名、改色、解散不遗留旧图元',()=>{
  const scene=group(classic.collections.find(c=>c.ids[0]===76));
  const {paper,headers,paint}=drawing(scene);
  paint(.8);
  const wash=paper.children[0],handle=headers.children[0],zone=scene.regions[0];
  const writes=el=>el.writes+el.children.reduce((s,c)=>s+writes(c),0);
  const count=writes(paper)+writes(headers);
  paint(.8,-460,110);
  assert.equal(writes(paper)+writes(headers),count);
  const prior=wash.attrs.d;
  for(const n of zone.members)scene.nodes.get(n).p.x+=17;
  paint(.8);
  assert.notEqual(wash.attrs.d,prior);
  checkMembers(scene,paper,'整区移动',false);
  zone.name='柴胡合读';zone.color='blue';paint(.8);
  assert.equal(headers.children[0],handle);
  assert.equal(paper.children[0],wash);
  assert.match(handle.attrs['aria-label'],/^柴胡合读/);
  assert.equal(wash.attrs.fill,'#507ba0');
  scene.regions.shift();paint(.8);
  assert(!paper.children.includes(wash)&&!headers.children.includes(handle));
  checkMembers(scene,paper,'解散',false);
  scene.regions=[];paint(.8);
  assert(!headers.children.length&&!paper.children.length);
});

test('手调到正负百万仍按实际归属画图，路径大小不随跨度增长',()=>{
  const scene=group(classic.collections.find(c=>c.ids[0]===3));
  const {paper,paint}=drawing(scene);
  Object.assign(scene.nodes.get(3).p,{x:1_000_000,y:-1_000_000});
  const other=scene.regions[2].members[0];
  Object.assign(scene.nodes.get(other).p,{x:-1_000_000,y:1_000_000});
  paint(3.5);
  checkMembers(scene,paper,'极值',false);
  assert(paper.children.every(el=>el.attrs.d.length<20000));
});

test('近距交错成员使用全局权重，三色交汇处不漏白',()=>{
  const nodes=new Map([[0,0,42],[9,0,10],[5,20,10],[30,0,10],[0,50,10]].map(([x,y,r],n)=>[n,{p:{x,y,r,n}}]));
  const regions=[[0,3],[1,4],[2]].map((members,i)=>({id:`auto-${i+1}`,name:String(i),members}));
  const scene={nodes,zones:new Map(),regions}, {paper,paint}=drawing(scene);
  paint(2);
  checkPartition(checkMembers(scene,paper,'交错',false),'交错');
});
