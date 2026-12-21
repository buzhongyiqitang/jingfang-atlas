// The frames partition the paper, never the edge list. Their order follows the reading index.
const sum=xs=>xs.reduce((s,n)=>s+n,0);
const weight=d=>Math.sqrt(d.members.length)+3;
const total=rows=>sum(rows.map(weight));

function bands(rows){
  const n=rows.length, count=n<=3?1:n<=6?2:n<=10?3:Math.round(Math.sqrt(n));
  const result=[];
  for(let i=0;i<count;i++)result.push(rows.slice(Math.round(i*n/count),Math.round((i+1)*n/count)));
  return result;
}

function frames(rows,wide){
  const width=wide?2240:1480,height=wide?1440:944,gap=wide?24:20;
  const lines=bands(rows),area=height-(lines.length-1)*gap;
  let y=0;
  const sizes=lines.map(line=>Math.sqrt(total(line)));
  return lines.flatMap((line,i)=>{
    const h=area*sizes[i]/sum(sizes),top=y;
    y+=h+gap;
    let x=0;
    return line.map(d=>{
      const w=(width-(line.length-1)*gap)*weight(d)/total(line);
      const frame={...d,x,y:top,w,h,head:wide?74:56};
      x+=w+gap;
      return frame;
    });
  });
}

// Stagger rows and reserve a small patch below the representative for its name.
function seats(b,wide){
  const n=b.members.length,margin=wide?17:22;
  const w=b.w-2*margin,h=b.h-b.head-2*margin;
  const cx=b.x+b.w/2,cy=b.y+b.head+margin+h*.43;
  const root={x:cx,y:cy},spots=[];
  if(n===1)return [root];
  for(let target=n+1;spots.length<n-1;target++){
    spots.length=0;
    const cols=Math.max(1,Math.round(Math.sqrt(target*w/h*.86)));
    const lines=Math.ceil(target/cols);
    for(let i=0;i<lines;i++)for(let j=0;j<cols;j++){
      const x=cx+(j-(cols-1)/2+(i%2?.20:-.20)+.06*Math.sin(i*5+j*11))*w/cols;
      const y=b.y+b.head+margin+(i+.5+.08*Math.cos(i*15+j*3))*h/lines;
      if(Math.hypot(x-cx,y-cy)<(wide?37:41))continue;
      if(Math.abs(x-cx)<(wide?126:84)&&y>cy+5&&y<cy+(wide?86:64))continue;
      spots.push({x,y});
    }
  }
  // Remove spare boundary slots rather than leaving the final row empty.
  spots.sort((a,z)=>Math.hypot((a.x-cx)/w,(a.y-cy)/h)-Math.hypot((z.x-cx)/w,(z.y-cy)/h));
  return [root,...spots.slice(0,n-1)];
}

function populate(frame,graph,wide,root,mode){
  const local=new Set(frame.members),start=local.has(root)?root:frame.lead;
  const adjacent=n=>[...graph.get(n)].filter(x=>local.has(x));
  const members=[start,...frame.members.filter(n=>n!==start).sort((a,b)=>adjacent(b).length-adjacent(a).length||a-b)];
  const places=seats(frame,wide);
  const position=new Map(members.map((n,i)=>[n,places[i]]));
  const connected=new Map(members.map(n=>[n,adjacent(n)]));
  const cost=(n,p,except)=>{
    let length=0;
    for(const id of connected.get(n))if(id!==except){
      const q=position.get(id);
      length+=Math.hypot(p.x-q.x,p.y-q.y);
    }
    return length;
  };
  // Optimise within a bounded slot set. Swapping instead of pulling keeps nodes apart.
  for(let pass=0;pass<5;pass++){
    let changed=false;
    for(let i=1;i<members.length;i++){
      const n=members[i],p=position.get(n);
      if(!connected.get(n).length)continue;
      let best=0,id;
      for(let j=1;j<members.length;j++){
        const m=members[j],q=position.get(m);
        if(n===m)continue;
        const gain=cost(n,p,m)+cost(m,q,n)-cost(n,q,m)-cost(m,p,n);
        if(gain>best+.01){best=gain;id=m}
      }
      if(id!=null){position.set(n,position.get(id));position.set(id,p);changed=true}
    }
    if(!changed)break;
  }
  const result=[];
  for(const n of members){
    const pos=position.get(n),lead=n===start,degree=connected.get(n).length;
    const gap=Math.min(...places.filter(p=>p!==pos).map(p=>Math.hypot(p.x-pos.x,p.y-pos.y)));
    const r=Math.min(gap*.38,lead?wide?16:17:degree>=3?wide?10:12:wide?6:8);
    const x=mode==='B'?2*frame.x+frame.w-pos.x:pos.x;
    result.push({n,x,y:pos.y,r,hub:lead||degree>=3,lead,frame,weight:lead?100:degree*3+graph.get(n).size*.2,
      isolated:!graph.get(n).size,down:degree,atlas:true,compact:false,side:'b'});
  }
  return result;
}

const cache=new Map();
export function boardLayout(nodes,mode,{districts,layoutEdges=[],familyRoot}){
  const ids=new Set(nodes.map(n=>n.n));
  const key=JSON.stringify([mode,familyRoot,[...ids],districts.map(d=>[d.id,d.name,d.color,d.lead,d.members]),layoutEdges.map(e=>[e.a,e.b])]);
  if(!cache.has(key)){
    const graph=new Map([...ids].map(n=>[n,new Set()]));
    for(const e of layoutEdges)if(ids.has(e.a)&&ids.has(e.b)){
      graph.get(e.a).add(e.b);graph.get(e.b).add(e.a);
    }
    const rows=districts.map(d=>{
      const members=d.members.filter(n=>ids.delete(n));
      return {...d,members,lead:members.includes(d.lead)?d.lead:members[0]};
    }).filter(d=>d.members.length);
    if(ids.size)rows.push({id:'personal',name:'个人补录',members:[...ids],lead:[...ids][0],color:'ink'});
    const wide=nodes.length>140||rows.length>=9;
    const points=frames(rows,wide).flatMap(d=>populate(d,graph,wide,familyRoot,mode));
    if(cache.size>=12)cache.delete(cache.keys().next().value);
    cache.set(key,points);
  }
  return new Map(cache.get(key).map(p=>[p.n,{...p}]));
}
