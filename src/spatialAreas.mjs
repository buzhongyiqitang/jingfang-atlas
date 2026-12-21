// 先有点，再按空间邻近划分阅读区域。分区不参与布点、连线或代次。
const colors=['jade','blue','gold','red','ink'];
const dist=(a,b)=>(a.x-b.x)**2+(a.y-b.y)**2;
const average=rows=>({x:rows.reduce((s,p)=>s+p.x,0)/rows.length,y:rows.reduce((s,p)=>s+p.y,0)/rows.length});

export function spatialAreas(points,root,names){
  const rows=[...points.values()].sort((a,b)=>a.n-b.n);
  if(rows.length<6||!points.has(root))return [];
  const count=Math.min(5,Math.max(2,Math.round(Math.sqrt(rows.length/2.4))));
  const chosen=[points.get(root)];
  while(chosen.length<count){
    let far,limit=0;
    for(const p of rows){
      const d=Math.min(...chosen.map(q=>dist(p,q)));
      if(d>limit){limit=d;far=p}
    }
    if(!far)break;
    chosen.push(far);
  }
  let centers=chosen,parts;
  for(let pass=0;pass<18;pass++){
    parts=centers.map(()=>[]);
    for(const p of rows){
      let best=0;
      for(let j=1;j<centers.length;j++)if(dist(p,centers[j])<dist(p,centers[best]))best=j;
      parts[best].push(p);
    }
    const small=parts.findIndex(part=>part.length<2);
    if(small>=0&&centers.length>1){
      centers=centers.filter((_,i)=>i!==small);continue;
    }
    const next=parts.map(part=>average(part));
    if(next.every((p,i)=>dist(p,centers[i])<.01))break;
    centers=next;
  }
  parts=parts.filter(part=>part.length);
  for(const part of [...parts])if(part.length===1&&parts.length>1){
    parts.splice(parts.indexOf(part),1);
    const index=parts.map((r,i)=>({i,d:dist(part[0],average(r))})).sort((a,b)=>a.d-b.d)[0].i;
    parts[index].push(part[0]);
  }
  parts.sort((a,b)=>Number(b.some(p=>p.n===root))-Number(a.some(p=>p.n===root)));
  return parts.map((part,i)=>{
    const center=average(part),max=Math.max(1,...part.map(p=>dist(p,center)));
    const value=p=>p.n===root?Infinity:Math.log1p(Math.max(0,p.down||0))+(p.hub ? .4 : 0)-dist(p,center)/max;
    const lead=part.reduce((best,p)=>value(p)>value(best)?p:best);
    const name=Array.from(names(lead.n)).slice(0,56).join('')+'区';
    return {id:'auto-'+(i+1),name,color:colors[i],collapsed:false,members:part.map(p=>p.n)};
  });
}
