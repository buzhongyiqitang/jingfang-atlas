import { indexEdges, relationInfo, shorten } from '../lenses/diagrams.mjs';
import { keyOf, orbitStyle } from '../lenses/generation.mjs';
import { project, cameraFrame, stack } from './projection.mjs';
import { screenGrid } from './grid.mjs';

const ink='#0b1422', paper='#e7edf6';
const colors=['#ffc779','#6cdfc1','#86baff','#c69aee','#f3ac91','#bce3a0'];
const lines=['#79d6ba','#93b9ed','#ff9b78','#ebbf68'];
const lineIndex={base:0,add:1,mix:2,half:3};
const tau=Math.PI*2;
export const tone=l=>l===-2?'#a5b5dc':l<0?'#94aabb':colors[l%colors.length];
export function prepare(model,spread,hero,plan){
  const scene=stack(model,spread,hero,plan);
  const {points,links,layers}=scene;
  const graph=model.focus&&points.get(model.active)?.visible&&indexEdges(links);
  const up=graph&&graph.walk(model.active,true),down=graph&&graph.walk(model.active,false);
  const order=[];
  for(const p of points.values()){
    p.name=model.names.get(p.n)??String(p.n);
    p.dim=!!graph&&p.n!==model.active&&!up.depth.has(p.n)&&!down.depth.has(p.n);
    p.active=p.n===model.active;p.color=tone(p.level);p.adjacent=new Set();p.inputs=0;p.outputs=0;
    if(p.visible)order.push(p);
  }
  const wires=links.map(e=>{
    const p=points.get(e.a),q=points.get(e.b),style=orbitStyle(model.star.roles.get(keyOf(e)));
    p.adjacent.add(q.n);q.adjacent.add(p.n);p.outputs++;q.inputs++;
    const title = e.tag || ((e.user || e.custom) && e.quote) ? relationInfo(e,model.names).label : '';
    return {p,q,type:lineIndex[style.ink],...style,title,dim:!!graph&&!up.links.has(e)&&!down.links.has(e)};
  });
  for(const p of order){p.hub=p.level===0||p.outputs>=3;p.neighbor=p.adjacent.has(model.active)}
  order.sort((a,b)=>a.distance-b.distance||Number(a.dim)-Number(b.dim)||Number(b.neighbor)-Number(a.neighbor)||b.reach-a.reach||b.outputs-a.outputs||a.n-b.n);
  const mainLayers=layers.filter(l=>!l.shelf);
  const maxCount=Math.max(1,...mainLayers.map(l=>l.count));
  for(const l of mainLayers){
    l.strength=l.distance?.37:l.focused?1:.48+.52*Math.sqrt(l.count/maxCount);
  }
  return {...scene,order,wires,dense:order.length>128,active:model.active,hero};
}

// 以离屏精灵保存光芯与盘面纹理。相机变化时只重新投影，不逐点重建渐变。
const textures=new Map();
function texture(key,size,draw){
  if(textures.has(key))return textures.get(key);
  const c=document.createElement('canvas');c.width=c.height=size;
  draw(c.getContext('2d'),size/2);textures.set(key,c);return c;
}
function field(level){
  const color=tone(level);
  return texture('ground'+color,1024,(ctx,r)=>{
    ctx.translate(r,r);
    const shade=ctx.createRadialGradient(0,0,0,0,0,r);
    shade.addColorStop(0,color+'1c');shade.addColorStop(.72,color+'0d');shade.addColorStop(.98,color+'05');shade.addColorStop(1,color+'00');
    ctx.fillStyle=shade;ctx.fillRect(-r,-r,2*r,2*r);
    for(let j=1;j<=24;j++){
      const u=j/24,dist=(r-4)*u,steps=Math.round(175*u);
      ctx.fillStyle=color;ctx.globalAlpha=(j===24?.84:j===23?.58:.21+.19*u);
      const s=j>22?3:2.25;
      for(let k=0;k<steps;k++){
        const a=tau*(k+(j%2)*.43)/steps;
        ctx.fillRect(Math.cos(a)*dist-s/2,Math.sin(a)*dist-s*1.05,s,s*2.1);
      }
    }
  });
}
function glow(color){
  return texture('star'+color,96,(g,r)=>{
    const fill=g.createRadialGradient(r,r,0,r,r,r);
    for(const [f,alpha] of [[0,'fa'],[.13,'a0'],[.3,'53'],[.53,'1f'],[1,'00']])fill.addColorStop(f,color+alpha);
    g.fillStyle=fill;g.fillRect(0,0,2*r,2*r);
  });
}
function ground(ctx,layer,frame){
  if(layer.shelf)return;
  const {radius,y,level,strength}=layer,rx=radius*frame.k,ry=rx*frame.sp;
  const x=frame.cx,cy=frame.cyScreen-y*frame.cp*frame.k;
  if(x+rx<0||x-rx>frame.width||cy+ry<0||cy-ry>frame.height)return;
  ctx.globalAlpha=strength;
  ctx.drawImage(field(level),x-rx,cy-ry,rx*2,ry*2);
  ctx.globalAlpha=.13*strength;ctx.lineWidth=.7;ctx.strokeStyle=tone(level);
  ctx.beginPath();ctx.ellipse(x,cy,rx*.993,ry*.993,0,0,Math.PI);ctx.stroke();
}
export function trayBounds(frame,box){
  const s=frame.scale;
  return {x:frame.width/2+(box.x-frame.width/2)*s+frame.panX,y:frame.height/2+(box.y-frame.height/2)*s+frame.panY,w:box.w*s,h:box.h*s};
}
function sideFields(ctx,frame,grid){
  for(const [level,box] of frame.trays){
    const {x,y,w,h}=trayBounds(frame,box);const color=tone(level);
    ctx.globalAlpha=.046;ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x,y,w,h,9);ctx.fill();
    ctx.strokeStyle=color;ctx.globalAlpha=.27;ctx.lineWidth=1;ctx.stroke();
    if(x+w>0&&x<frame.width&&y>-26&&y<frame.height)grid.add(x+w/2,y+13,w/2,14);
  }
}

// 临近母方的控制柄方向趋同，在子方前分开。合方的每条入线仍有自己的终点和箭头。
function drawLinks(ctx,scene,hot){
  const batches=[];
  scene.notes=[];
  for(const {p,q,type,dim,arrow,dashed,secondary,title} of scene.wires){
    const dx=q.screenX-p.screenX,dy=q.screenY-p.screenY,d=Math.hypot(dx,dy);
    if(d<p.dot+q.dot+3)continue;
    const hover=p.hot||q.hot,highlight=hot!=null?hover:p.active||q.active;
    const weight=highlight?3:dim||hot!=null||p.distance&&q.distance||secondary?0:scene.hero===p.level||scene.hero===q.level?2:1;
    const slot=weight*8+type+(dashed?4:0);
    const {line,head}=batches[slot]??={line:new Path2D(),head:new Path2D()};
    const sign=dx===0?(p.n<q.n?1:-1):Math.sign(dx);
    const ax=Math.min(42,d*.16)*sign;
    const alt=secondary||p.shelf||q.shelf||p.level===q.level;
    const cx=p.screenX+dx*(alt?.24:p.outputs>2?.12:.35)+ax*.35;
    const cy=p.screenY+dy*(alt?.05:.34)-(alt?Math.min(d*.32,82):Math.min(32,Math.abs(dx)*.15));
    const ex=q.screenX-dx*(alt?.18:q.inputs>1?.21:.12)+ax*.17;
    const ey=q.screenY-dy*.34-(alt?Math.min(42,d*.17):Math.min(25,Math.abs(dx)*.08));
    const u=Math.hypot(cx-p.screenX,cy-p.screenY)||1,v=Math.hypot(q.screenX-ex,q.screenY-ey)||1;
    const vx=(q.screenX-ex)/v,vy=(q.screenY-ey)/v;
    const x=q.screenX-vx*(q.dot+2),y=q.screenY-vy*(q.dot+2);
    const startX=p.screenX+(cx-p.screenX)*p.dot/u,startY=p.screenY+(cy-p.screenY)*p.dot/u;
    line.moveTo(startX,startY);
    line.bezierCurveTo(cx,cy,ex,ey,x,y);
    // 只给有用户注记的线创建独立命中路径，普通连线仍批量绘制。
    if (title) {
      const path = new Path2D();
      path.moveTo(startX,startY);
      path.bezierCurveTo(cx,cy,ex,ey,x,y);
      scene.notes.push({path,title});
    }
    if(!arrow||(scene.dense&&!highlight))continue;
    const len=Math.min(d-p.dot-q.dot-2,highlight?5.8:4.3);
    head.moveTo(x,y);head.lineTo(x-vx*len-vy*len*.42,y-vy*len+vx*len*.42);
    head.lineTo(x-vx*len+vy*len*.42,y-vy*len-vx*len*.42);head.closePath();
  }
  ctx.lineCap='round';
  // 密集图的背景连线保留单物理像素的细线，按线宽补偿亮度，避免高 DPI 下大量宽描边拖慢旋转。
  const {a,d}=ctx.getTransform();
  const fine=scene.dense?Math.min(.65,1/Math.max(a,d)):.96;
  batches.forEach(({line,head},slot)=>{
    const weight=slot>>3,type=slot%4;
    ctx.globalAlpha=weight===3?(scene.dense?.72:.9):weight===2?.57:weight===1?(scene.dense?.19:.4):scene.dense?.049:.12;
    if(scene.dense&&weight<2)ctx.globalAlpha=Math.min(.57,ctx.globalAlpha*.65/fine);
    ctx.lineWidth=weight===3?(scene.dense?1:1.35):fine;
    ctx.strokeStyle=ctx.fillStyle=lines[type];
    if(slot&4)ctx.setLineDash(type===0?[2,4]:[5,5]);
    ctx.stroke(line);ctx.fill(head);
    if(slot&4)ctx.setLineDash([]);
  });
}
function dot(ctx,p,dense){
  const {screenX:x,screenY:y,dot:r,color}=p;
  const bright=p.active||p.hot,lit=bright||p.hub||p.related;
  ctx.globalAlpha=bright?1:p.dim?.29:p.distance?.48:p.shelf?.7:1;
  if(lit||!dense&&!p.shelf){
    const span=r*(bright?5.3:lit?4.6:3.9);
    ctx.drawImage(glow(color),x-span,y-span,span*2,span*2);
  }
  ctx.fillStyle=color;ctx.beginPath();
  if(p.manual){
    ctx.rect(x-r,y-r,r*2,r*2);
  }else if(!p.shelf&&(p.hub||bright||!dense)){
    ctx.moveTo(x,y-r*1.15);ctx.lineTo(x+r,y);ctx.lineTo(x,y+r*1.15);ctx.lineTo(x-r,y);ctx.closePath();
  }else ctx.arc(x,y,r,0,tau);
  ctx.fill();
  if(bright||r>4.4){
    ctx.fillStyle=paper;ctx.beginPath();ctx.arc(x,y,r*.39,0,tau);ctx.fill();
  }
  if(bright){
    ctx.strokeStyle=color;ctx.lineWidth=1.2;ctx.beginPath();ctx.arc(x,y,r+5,0,tau);ctx.stroke();
  }
}
export function paint(ctx,scene,camera,width,height,hot,occupied,measures){
  const frame=cameraFrame(scene.layers,width,height,camera),grid=screenGrid(width,height);
  if(occupied)grid.add(occupied.x,occupied.y,occupied.w,occupied.h);
  ctx.clearRect(0,0,width,height);ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
  for(const layer of scene.layers)ground(ctx,layer,frame);
  sideFields(ctx,frame,grid);
  const onScreen=[],attention=scene.points.get(hot??scene.active);
  for(const p of scene.points.values()){
    Object.assign(p,project(p,frame));p.label=null;if(!p.visible)continue;
    p.hot=p.n===hot;p.related=!!attention?.adjacent.has(p.n);
    const k=p.shelf?camera.scale:Math.sqrt(frame.k);
    p.dot=p.hot||p.active?8:p.shelf?Math.max(1.7,Math.min(4,k*2)):Math.max(2.2,Math.min(9,(scene.dense?.27:.51)*p.r*k));
    if(p.screenX < -p.dot||p.screenX>width+p.dot||p.screenY < -p.dot||p.screenY>height+p.dot)continue;
    onScreen.push(p);
  }
  drawLinks(ctx,scene,hot);
  onScreen.sort((a,b)=>Number(a.hot)-Number(b.hot)||Number(a.active)-Number(b.active)||a.depth-b.depth);
  for(const p of onScreen){
    dot(ctx,p,scene.dense);
    const pad=p.dot+(p.active||p.hot?5:1.5);grid.add(p.screenX,p.screenY,pad,pad,p);
  }
  const budget=Math.min(90,Math.max(9,Math.floor(width*height/(scene.dense?18000:15100))));
  let used=0;
  const priority=[scene.points.get(hot),scene.points.get(scene.active)];
  if(hot!=null&&attention)for(const id of attention.adjacent)priority.push(scene.points.get(id));
  for(const p of [...priority,...scene.order]){
    if(!p?.visible||p.label||p.screenX<0||p.screenX>width||p.screenY<0||p.screenY>height)continue;
    const important=p.hot||p.active;
    if(!important&&(p.distance>1||p.distance&&!p.reach||p.dim||hot!=null&&!p.related&&!p.hub))continue;
    if(!important&&p.shelf&&scene.hero!==p.level&&scene.dense)continue;
    if(!important&&!p.shelf&&scene.dense&&!p.related&&p.reach===0&&scene.hero!==p.level&&camera.scale<1.3)continue;
    const size=important?17:p.level===0?15:width<640||scene.dense?13:14;
    const text=shorten(p.name,important?18:13);
    const key=size+':'+text;
    ctx.font=`${important?600:400} ${size}px "Microsoft YaHei UI", "Microsoft YaHei",sans-serif`;
    if(!measures.has(key))measures.set(key,ctx.measureText(text).width);
    const b=grid.place(p,measures.get(key),size,important);if(!b)continue;
    p.label=b;
    ctx.globalAlpha=important?1:p.distance?.62:p.related||p.hub?.99:.83;
    if(Math.abs(b.y-p.screenY)>p.dot+b.h+7||Math.abs(b.x-p.screenX)>p.dot+b.w+10){
      ctx.beginPath();ctx.moveTo(p.screenX,p.screenY);ctx.lineTo(b.x,b.y);ctx.strokeStyle=p.color;ctx.lineWidth=.7;ctx.stroke();
    }
    ctx.lineWidth=3.5;ctx.strokeStyle=ink;ctx.strokeText(text,b.x,b.y+1);
    ctx.fillStyle=important||p.level===0?p.color:paper;ctx.fillText(text,b.x,b.y+1);
    if(++used>=budget)break;
  }
  ctx.globalAlpha=1;
  return grid;
}
