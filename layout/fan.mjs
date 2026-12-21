// 主方两侧共用同一条起跑线，直出节点靠内，后续衍方逐级向外。
export function fanLayout(nodes,{familyRoot:root,familyLevels:levels,layoutEdges:edges,districts}){
  const rows=districts.map(d=>{
    const columns=[];
    for(const n of d.members)(columns[levels.get(n)-1]??=[]).push(n);
    const layers=columns.filter(Boolean);
    for(let i=1;i<layers.length;i++){
      const prev=layers[i-1];
      const order=n=>prev.findIndex(a=>edges.some(e=>e.a===a&&e.b===n));
      layers[i].sort((a,b)=>order(a)-order(b));
    }
    const breadth=Math.max(...layers.map(col=>col.length));
    return {...d,layers,breadth,units:breadth+1.15};
  });
  const sides=[[],[]],load=[0,0];
  for(const row of [...rows].sort((a,b)=>b.units-a.units)){
    const i=load[0]<=load[1]?0:1;
    sides[i].push(row);load[i]+=row.units;
  }
  const dense=nodes.length>35,deep=rows.some(d=>d.layers.length>3);
  const width=dense||deep?1470:nodes.length>12?1140:900;
  const height=width*.645,gutter=width*.102,span=width/2-gutter;
  const points=new Map([[root,{n:root,atlas:true,compact:true,x:0,y:0,r:width*.044,weight:100,root:true,level:0,hub:true}]]);
  for(const [i,side] of sides.entries()){
    const sign=i===0?-1:1,gap=width*.012;
    let y=-height/2;
    for(const d of side){
      const h=(height-gap*(side.length-1))*d.units/load[i];
      const head=Math.min(width*.037,h*.26);
      const frame={...d,x:i===0?-width/2:gutter,y,w:span,h,head};
      const usable=h-head-12;
      for(const [j,col] of d.layers.entries()){
        const count=d.layers.length;
        const distance=count===1?.5:.16+.68*j/(count-1);
        for(const [k,n] of col.entries()){
          const x=sign*(gutter+span*distance);
          const row=y+head+6+usable*(k+.5)/col.length;
          const hub=edges.some(e=>e.a===n);
          const r=(hub?11:8)*width/1140;
          points.set(n,{n,x,y:row,r,level:levels.get(n),frame,atlas:true,compact:true,hub,weight:hub?10:1,
            fanSide:sign,slotWidth:span/count,slotHeight:usable/col.length});
        }
      }
      y+=h+gap;
    }
  }
  return points;
}
