// 色区只读世界坐标。用同一条直线裁两侧，避免对每个区单独平滑后留下缝隙。
function clip(poly,a,b,c) {
  const result=[];
  let p=poly.at(-1),d=a*p.x+b*p.y+c;
  for(const q of poly){
    const e=a*q.x+b*q.y+c;
    if((d<0)!==(e<0)){
      const t=d/(d-e);
      result.push({x:p.x+t*(q.x-p.x),y:p.y+t*(q.y-p.y)});
    }
    if(e>=0)result.push(q);
    p=q;d=e;
  }
  return result;
}

// 各方向的支撑线包住整幅图；即使拖到百万单位以外，也不按跨度分配像素网格。
function envelope(points) {
  let m=0;
  for(const p of points)m=Math.max(m,Math.max(Math.abs(p.x),Math.abs(p.y))+p.padding+120);
  let poly=[{x:-m,y:-m},{x:m,y:-m},{x:m,y:m},{x:-m,y:m}];
  for(let i=0;i<64;i++){
    const a=Math.cos(i*Math.PI/32),b=Math.sin(i*Math.PI/32);
    let c=-Infinity;
    for(const p of points)c=Math.max(c,a*p.x+b*p.y+96+p.padding);
    poly=clip(poly,-a,-b,c);
  }
  return poly;
}

function centroid(points) {
  let x=0,y=0;
  for(const p of points){x+=p.x;y+=p.y}
  return {x:x/points.length,y:y/points.length};
}

// 从空间分组的质心 Voronoi 开始。每区取线性得分 ax+by+c 最大的部分，
// 所以调整分界时仍是凸集，不能裂成小岛或出现洞。坐标相对全图中心计算。
function spatial(points,zones,outline) {
  const origin=centroid(points);
  const scale=Math.max(1,Math.sqrt(points.reduce((s,p)=>s+(p.x-origin.x)**2+(p.y-origin.y)**2,0)/points.length));
  const sites=zones.map(zone=>{
    const p=centroid(zone.spots),a=p.x-origin.x,b=p.y-origin.y;
    return {zone,a,b,c:-(a*a+b*b)/2+scale*(zone.padding||0)};
  });
  // 若分界穿过圆点，同时修正两区的得分，留出圆点和光晕的净距。
  for(let pass=0;pass<64;pass++){
    let changed=false;
    for(const u of sites)for(const v of sites)if(u!==v){
      for(const p of u.zone.spots){
        const a=u.a-v.a,b=u.b-v.b,n=Math.hypot(a,b);
        if(n<1e-8)return null;
        const r=p.r+8,x=p.x-origin.x-r*a/n,y=p.y-origin.y-r*b/n;
        const gap=v.c-u.c-a*x-b*y;
        if(gap<=n*.01)continue;
        const step=gap/(2*(x*x+y*y+scale*scale));
        u.a+=step*x;u.b+=step*y;u.c+=step*scale*scale;
        v.a-=step*x;v.b-=step*y;v.c-=step*scale*scale;
        changed=true;
      }
    }
    if(!changed)break;
  }
  const areas=new Map();
  for(const u of sites){
    let poly=outline;
    for(const v of sites)if(u!==v){
      const a=u.a-v.a,b=u.b-v.b,c=u.c-v.c-a*origin.x-b*origin.y;
      const norm=Math.hypot(a,b);
      if(u.zone.spots.some(p=>a*p.x+b*p.y+c<=p.r*norm))return null;
      poly=clip(poly,a,b,c);
    }
    areas.set(u.zone.id,[poly]);
  }
  return areas;
}

// 手选主题可能彼此穿插，不能用直线分开。按实际成员分配最近点单元，
// 消去同一主题内方向相反的共边，再把剩下的边接成环。未分组的点也占位。
function byMember(points,outline) {
  const borders=new Map();
  const seen=new Set();
  // 主方印比普通点大。全图共用同一组权重才能让三块相交处闭合。
  const weights=new Map();
  for(const p of points){
    let weight=p.r*p.r;
    for(const q of points)if(p!==q)weight=Math.min(weight,.9*((p.x-q.x)**2+(p.y-q.y)**2));
    weights.set(p,weight);
  }
  for(const p of points){
    if(!p.id)continue;
    const location=`${p.id}:${p.x},${p.y}`;
    if(seen.has(location))continue;
    seen.add(location);
    let poly=outline;
    for(const q of points){
      if(p===q)continue;
      const a=p.x-q.x,b=p.y-q.y;
      if(!a&&!b)continue;
      const weight=weights.get(p)-weights.get(q);
      poly=clip(poly,a,b,(weight-a*(p.x+q.x)-b*(p.y+q.y))/2);
    }
    if(!borders.has(p.id))borders.set(p.id,new Map());
    const edges=borders.get(p.id),keys=poly.map(({x,y})=>`${Math.round(x*1e5)/1e5} ${Math.round(y*1e5)/1e5}`);
    let a=keys.at(-1);
    for(const b of keys){
      if(a!==b&&!edges.delete(b+':'+a))edges.set(a+':'+b,[a,b]);
      a=b;
    }
  }
  const areas=new Map();
  for(const [id,edges] of borders){
    const next=new Map(),rings=[];
    for(const [a,b] of edges.values()){
      if(!next.has(a))next.set(a,[]);
      next.get(a).push(b);
    }
    while(next.size){
      const start=next.keys().next().value,ring=[];
      let key=start;
      do{
        const [x,y]=key.split(' ').map(Number);
        ring.push({x,y});
        const exits=next.get(key),after=exits.pop();
        if(!exits.length)next.delete(key);
        key=after;
      }while(key!==start);
      if(ring.length>=3)rings.push(ring);
    }
    areas.set(id,rings);
  }
  return areas;
}

export function contours(points,zones) {
  if(!zones.length)return new Map();
  const outline=envelope(points);
  if(points.every(p=>p.id)){
    const areas=spatial(points,zones,outline);
    if(areas)return areas;
  }
  return byMember(points,outline);
}
