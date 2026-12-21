import {isStep} from '../lenses/generation.mjs';
import {offsetFor} from '../lenses/diagrams.mjs';
// 用邻近格内的碰撞修正同层间距。吸引项逐渐退去，最后几轮只处理避让。
function relax(rows, gap, limit) {
  const cells = new Map();
  for (let pass = 0; pass < 44; pass++) {
    const gain = .2 * Math.max(0, 1 - pass / 38);
    for (const p of rows) {
      p.x += (p.tx - p.x) * gain;
      p.z += (p.tz - p.z) * gain;
      const k = Math.min(1, limit / (Math.hypot(p.x, p.z) || 1));
      p.x *= k; p.z *= k;
    }
    cells.clear();
    for (const p of rows) {
      const key = Math.floor(p.x / gap) + 4096 * Math.floor(p.z / gap);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const others = cells.get(key + i + j * 4096);
        if (!others) continue;
        for (const q of others) {
          const dx = p.x - q.x, dz = p.z - q.z;
          const d2 = dx * dx + dz * dz;
          if (d2 >= gap * gap) continue;
          const d = Math.sqrt(d2);
          const a = d ? 0 : ((p.n * 2654435761 ^ q.n * 2246822519) >>> 0) / 0x100000000 * 2 * Math.PI;
          const ux = d ? dx / d : Math.cos(a), uz = d ? dz / d : Math.sin(a);
          const shift = (gap - (d || .001)) * .51;
          p.x += ux * shift; p.z += uz * shift;
          q.x -= ux * shift; q.z -= uz * shift;
        }
      }
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(p);
    }
  }
}

// 只取原星轨的层级、可达数和方号。母方的盘内坐标先确定，合方只落一次。
export function arrange({ star, edges }) {
  const groups = new Map(), positions = new Map(), parents = new Map();
  for (const p of star.points.values()) {
    if (!groups.has(p.level)) groups.set(p.level, []);
    groups.get(p.level).push(p);
    parents.set(p.n, new Set());
  }
  // 参考线开关不参与求位。只让主路径的直接母方和合方各支牵引坐标。
  for (const { a, b } of star.main ?? edges) if (parents.has(a)) parents.get(b)?.add(a);
  const order = [...groups.keys()].sort((a, b) => (a < 0 ? 10000 + a : a) - (b < 0 ? 10000 + b : b));
  const radii = new Map();
  for (const level of order) {
    const members = groups.get(level).sort((a, b) => b.reach - a.reach || a.n - b.n);
    const size = members.length;
    const radius = Math.min(406, 82 + 57 * Math.sqrt(size));
    radii.set(level, radius);
    const gap = Math.min(99, 1.32 * radius / Math.sqrt(size));
    const rows = members.map((p, i) => {
      const sources = [...parents.get(p.n)].sort((a,b)=>a-b).map(id => positions.get(id)).filter(Boolean);
      const a = i * 2.39996323 + .23 + level * .41;
      const d = radius * .81 * Math.sqrt((i + .24) / size);
      const sx = Math.cos(a) * d, sz = Math.sin(a) * d;
      const mean = axis => sources.reduce((sum, m) => sum + m[axis], 0) / sources.length;
      const tx = sources.length ? mean('x') : sx, tz = sources.length ? mean('z') : sz;
      return { n: p.n, x: tx + sx * .44, z: tz + sz * .44, tx, tz };
    });
    relax(rows, gap, radius * .91);
    for (const p of rows) {
      const k=Math.min(1,radius*.96/(Math.hypot(p.x,p.z)||1));
      positions.set(p.n, {x:p.x*k,z:p.z*k});
    }
  }
  // 保留每层已避让的位置集合。交换落点时同时计算母方和子方的横向距离，
  // 合方的各条来路分别计入，不能用一条重心连线替换原有关系。
  const near=new Map([...positions.keys()].map(n=>[n,[]]));
  for(const [n,list] of parents)for(const a of list){
    near.get(n).push(a);near.get(a).push(n);
  }
  const cost=(n,p)=>{
    let value=0;
    for(const id of near.get(n)){
      const q=positions.get(id);
      value+=Math.hypot(p.x-q.x,p.z-q.z);
    }
    return value;
  };
  for(let pass=0;pass<4;pass++){
    let changed=false;
    for(const level of order){
      if(level<0)continue;
      const members=groups.get(level),limit=Math.min(members.length,160);
      for(let i=0;i<members.length;i++)for(let j=i+1;j<Math.min(i+limit,members.length);j++){
        const a=members[i].n,b=members[j].n,p=positions.get(a),q=positions.get(b);
        if(cost(a,q)+cost(b,p)+.01<cost(a,p)+cost(b,q)){
          positions.set(a,q);positions.set(b,p);changed=true;
        }
      }
    }
    if(!changed)break;
  }
  return { positions, order, groups, radii };
}

export function stack(model, spread = 1, hero = null, plan = arrange(model)) {
  const { edges, visible, level = 'all', masked } = model;
  const { positions, groups, order, radii } = plan;
  const points = new Map(), layers = [];
  const focusIndex = order.indexOf(hero);
  let y = 0, lastRadius = 0;
  order.forEach((rank, i) => {
    const members = groups.get(rank);
    const distance = focusIndex < 0 ? 0 : Math.abs(focusIndex - i);
    const factor = focusIndex < 0 || rank<0 || hero<0 ? 1 : distance ? Math.max(.32,.73**distance) : 1.44;
    const radius = radii.get(rank) * factor;
    if (i && rank>=0) y -= (23 + .178 * (lastRadius + radius)) * spread;
    lastRadius = radius;
    const layer = { level: rank, radius, y:rank<0?0:y, distance, count: 0, manual: 0, shelf:rank<0, focused:rank===hero };
    members.forEach(p => {
      const pos = positions.get(p.n);
      const shift = offsetFor(model.offsets?.space,p.n);
      const x = (pos.x + (shift?.[0] ?? 0)) * factor;
      const z = (pos.z + (shift?.[1] ?? 0)) * factor;
      const shown = visible.has(p.n) && (level === 'all' || (rank >= 0 && rank <= +level));
      if (shown && shift) layer.radius = Math.max(layer.radius, Math.hypot(x,z) / .96);
      if (shown) { layer.count++; if (p.manual) layer.manual++; }
      points.set(p.n, {
        n: p.n, level: rank, reach: p.reach, r: p.r, visible: shown, distance, manual: p.manual,
        x,z, y:layer.y, shelf:layer.shelf, generic:p.generic,
      });
    });
    if (layer.count) layers.push(layer);
  });
  const links = (model.displayEdges??edges).filter(e => points.get(e.a)?.visible && points.get(e.b)?.visible && (!masked||isStep(e)));
  return { layers, points, links };
}

// 正交取景按盘沿的投影包围框计算，横向旋转不会反复缩放。
export function cameraFrame(layers, width, height, { yaw, pitch, scale, panX, panY, compact }) {
  const sp = Math.sin(pitch), cp = Math.cos(pitch);
  let left = 1, top = Infinity, bottom = -Infinity;
  const disks=layers.filter(l=>!l.shelf),aside=layers.filter(l=>l.shelf);
  const narrow=compact?width<height*1.35:width<640,large=aside.some(l=>l.count>8),activeShelf=aside.find(l=>l.focused);
  for (const { radius, y } of disks) {
    left = Math.max(left, radius);
    top = Math.min(top, -y * cp - radius * sp);
    bottom = Math.max(bottom, -y * cp + radius * sp);
  }
  if (!disks.length) top = bottom = 0;
  const nav=compact||narrow?0:Math.min(158,width*.19),navY=narrow&&!compact?60:0;
  const reserve=!aside.length?0:compact&&!disks.length?(narrow?height:width):narrow?Math.min(150,height*(large?.25:.16)):activeShelf||!disks.length?(width-nav)*.61:Math.min(250,width*(large?.225:.16));
  const w=width-nav-(narrow?0:reserve),h=height-navY-(narrow?reserve:0);
  const insetX = Math.min(26,w*.08), insetY = Math.min(32,h*.08);
  const fit = Math.max(.001,Math.min((w / 2 - insetX) / left, (h - 2 * insetY) / Math.max(1, bottom - top)));
  const k = fit * scale;
  const trays=new Map();
  for(const [i,l] of aside.entries()){
    const fraction=activeShelf&&aside.length>1?(l.focused?.76:.24):1/aside.length;
    const boxW=narrow?width*fraction-12:reserve-18;
    const boxH=narrow?reserve-8:compact?height*fraction-12:Math.min(l.count<5&&!l.focused?108:Math.max(100,height*fraction-26),height-20);
    const x=narrow?(i===0?6:width-boxW-6):width-boxW-10;
    const margin=compact?6:14;
    const y=narrow?height-navY-boxH-3:i===0?margin:height-boxH-margin;
    trays.set(l.level,{x,y,w:boxW,h:boxH,r:l.radius});
  }
  // 手机双指缩放围绕整个画布的中心计算，盘面和侧栏须使用同一原点。
  const cx=compact?width/2+(w-width)*scale/2:nav+w/2;
  const cy=compact?height/2+(h-height)*scale/2:h/2;
  return { k, sp, cp, sy: Math.sin(yaw), cy: Math.cos(yaw), cx:cx+panX,
    cyScreen:cy+panY-(bottom+top)*k/2,trays,scale,panX,panY,width,height };
}

export function project({x,y,z,level},frame) {
  const {sy,cy,sp,cp,cx,cyScreen,k,trays}=frame;
  const box=trays?.get(level);
  if(box){
    const dx=x/box.r,dz=z/box.r;
    const u=dx/Math.sqrt(Math.max(.5,1-.5*dz*dz)),v=dz/Math.sqrt(Math.max(.5,1-.5*dx*dx));
    const px=box.x+box.w/2+u*(box.w/2-7),py=box.y+box.h/2+12+v*Math.max(2,box.h/2-22);
    return {screenX:frame.width/2+(px-frame.width/2)*frame.scale+frame.panX,
      screenY:frame.height/2+(py-frame.height/2)*frame.scale+frame.panY,depth:0};
  }
  const across = x * cy - z * sy, along = x * sy + z * cy;
  return { screenX: cx + k * across, screenY: cyScreen + k * (along * sp - y * cp), depth: y * sp + along * cp };
}
