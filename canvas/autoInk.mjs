import {contours} from './regions.mjs';

const palette={jade:['#217c68','#185c50'],blue:['#507ba0','#385f83'],gold:['#b68234','#835315'],red:['#bc6748','#95472e'],ink:['#816596','#634676']};
const layers=new WeakMap();
const coord=x=>Math.round(x*1e5)/1e5;
const path=rings=>rings.map(ring=>'M'+ring.map(p=>`${coord(p.x)} ${coord(p.y)}`).join('L')+'Z').join('');

function contains(rings,x,y){
  let inside=false;
  for(const ring of rings){
    let a=ring.at(-1);
    for(const b of ring){
      if((a.y>y)!==(b.y>y)&&x<a.x+(y-a.y)*(b.x-a.x)/(b.y-a.y))inside=!inside;
      a=b;
    }
  }
  return inside;
}

// 在世界坐标内避开静态方名、方点和其他标题。只缩放标题内容，不挪锚点。
function caption(spots,rings,rx,ry,occupied){
  const cx=spots.reduce((v,p)=>v+p.x,0)/spots.length,cy=spots.reduce((v,p)=>v+p.y,0)/spots.length;
  let best,limit=Infinity;
  for(const p of spots){
    const cost=.45*Math.hypot(p.x-cx,p.y-cy);
    if(cost>limit)continue;
    for(const dy of [-1,1])for(const d of [12,40,76,122,185])for(const dx of [0,-.55,.55,-1,1]){
      const x=p.x+dx*rx,y=p.y+dy*(p.r+ry+d);
      let score=cost+d+Math.abs(dx)*24+(dy>0?14:0);
      if(score>=limit)continue;
      if(occupied.some(b=>Math.abs(x-b.x)<rx+b.rx+5&&Math.abs(y-b.y)<ry+b.ry+5))continue;
      if(!contains(rings,x,y))score+=300;
      else if(!contains(rings,x-rx,y)||!contains(rings,x+rx,y))score+=65;
      if(score<limit){best={x,y,rx,ry};limit=score}
    }
  }
  return best||{x:spots[0].x,y:spots[0].y-spots[0].r-ry-12,rx,ry};
}

function layout(scene,regions){
  const owners=new Map(),occupied=[],points=[];
  const zones=regions.map(z=>{
    const zone={...z,spots:[]};
    for(const n of z.members)owners.set(n,zone);
    return zone;
  });
  for(const [n,{p,labelAnchor:l}] of scene.nodes){
    const z=owners.get(n),spot={x:p.x,y:p.y,r:p.r,id:z?.id,padding:z?.padding||0};
    points.push(spot);z?.spots.push(spot);
    const radius=Math.max(p.r+6,p.compact?22:0);
    occupied.push({x:p.x,y:p.y,rx:radius,ry:radius});
    if(l)occupied.push({x:p.x+l.x,y:p.y+l.y,rx:l.rx,ry:l.ry});
  }
  for(const {fitBox:b,width} of scene.zones.values()){
    if(b)occupied.push({x:b.x+(width||b.w)/2,y:b.y+16,rx:(width||b.w)/2,ry:16});
  }
  const active=zones.filter(z=>z.spots.length),areas=contours(points,active);
  const reserve=points.length>52?2.2:1.4;
  return active.map(z=>{
    const rings=areas.get(z.id),name=Array.from(z.name),title=name.length>12?name.slice(0,11).join('')+'…':z.name;
    const width=Array.from(title).length*14+22;
    const place=caption(z.spots,rings,width*reserve/2,12*reserve,occupied);
    occupied.push(place);
    return {...z,title,width,place,d:path(rings),reserve};
  });
}

function create(underlay,headers,id,draw){
  const wash=draw(underlay,'path',{class:'region-wash','data-region':id,'fill-opacity':'.083','stroke-width':1,'stroke-opacity':'.29','fill-rule':'evenodd','vector-effect':'non-scaling-stroke','pointer-events':'none'});
  const handle=draw(headers,'g',{class:'region-handle','data-region':id,role:'button',tabindex:0,cursor:'grab'});
  const hint=draw(handle,'title');
  const body=draw(handle,'g');
  const box=draw(body,'rect',{y:-12,height:24,rx:5,fill:'#fffef9','fill-opacity':'.95','stroke-opacity':'.5'});
  const mark=draw(body,'rect',{y:-6,width:3,height:12,rx:1.5});
  const text=draw(body,'text',{y:0,'font-size':14,'font-weight':600,'dominant-baseline':'central'});
  return {wash,handle,hint,body,box,mark,text};
}

function set(el,key,value){
  if(el.getAttribute(key)!==String(value))el.setAttribute(key,value);
}

function update(item,z){
  const [color,ink]=palette[z.color]||palette.jade,count=z.spots.length;
  const {wash,handle,hint,box,mark,text}=item,left=-z.width/2;
  set(wash,'d',z.d);set(wash,'fill',color);set(wash,'stroke',color);
  set(handle,'data-count',count);set(handle,'aria-label',`${z.name}，${count} 方`);
  set(handle,'transform',`translate(${z.place.x} ${z.place.y})`);
  const description=`${z.name} · ${count} 方\n拖动整区，双击编辑，右键管理`;
  if(hint.textContent!==description)hint.textContent=description;
  set(box,'x',left);set(box,'width',z.width);set(box,'stroke',color);
  set(mark,'x',left+5);set(mark,'fill',color);
  set(text,'x',left+14);set(text,'fill',ink);
  if(text.textContent!==z.title)text.textContent=z.title;
  item.reserve=z.reserve;
}

export function paintRegions(underlay,headers,scene,model,camera,view,draw){
  let state=layers.get(underlay);
  if(!state){state={items:new Map()};layers.set(underlay,state)}
  // 拖动会原地修改 p；不能只比较 Map 身份。镜头和实际可见标签不属于分区输入。
  const regions=model.regions||[];
  const key=JSON.stringify([regions,Array.from(scene.nodes,([n,{p,labelAnchor}])=>[n,p.x,p.y,p.r,labelAnchor])]);
  if(key!==state.key){
    const zones=layout(scene,regions),active=new Set(zones.map(z=>z.id));
    for(const [id,item] of state.items)if(!active.has(id)){
      item.wash.remove();item.handle.remove();state.items.delete(id);
    }
    for(const z of zones){
      if(!state.items.has(z.id))state.items.set(z.id,create(underlay,headers,z.id,draw));
      update(state.items.get(z.id),z);
    }
    state.key=key;state.scale=null;
  }
  if(camera.s!==state.scale){
    for(const {body,reserve} of state.items.values()){
      set(body,'transform',`scale(${Math.min(reserve,1/camera.s)})`);
    }
    state.scale=camera.s;
  }
}
