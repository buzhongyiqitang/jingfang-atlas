const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'').replace(/茯芩/g,'茯苓').replace(/[栝瓜][楼蒌]/g,'栝蒌').replace(/朮/g,'术');
export function searchIndex(rows,preferred=new Set()){
  const list=rows.map(row=>({row,number:String(row.n),labels:[row.name,...row.aliases||[]].map(norm),local:preferred.has(row.n)}));
  const prior=(a,b)=>Number(b.local)-Number(a.local);
  const textOrder=[...list].sort((a,b)=>prior(a,b)||a.row.name.length-b.row.name.length||a.row.n-b.row.n);
  const idOrder=list.sort((a,b)=>prior(a,b)||a.row.n-b.row.n);
  return query=>{
    const q=norm(query),numeric=/^\d+$/.test(q);
    if(!q)return idOrder.map(r=>r.row);
    const exact=[],aliases=[],prefix=[],within=[];
    for(const {row,number,labels} of numeric?idOrder:textOrder){
      if(numeric){
        if(row.n===Number(q))exact.push(row);
        else if(number.startsWith(q.replace(/^0+(?=\d)/,'')))prefix.push(row);
      }else if(labels[0]===q)exact.push(row);
      else if(labels.includes(q))aliases.push(row);
      else if(labels.some(s=>s.startsWith(q)))prefix.push(row);
      else if(labels.some(s=>s.includes(q)))within.push(row);
    }
    if(numeric||exact.length||aliases.length||prefix.length||within.length)return exact.concat(aliases,prefix,within);
    // 没有连续命中再试缩写；“麻黄”不应混入仅有分散“麻、黄”的方名。
    const letters=Array.from(q);
    return textOrder.filter(({labels})=>labels.some(s=>{
      let i=0;for(const c of s)if(c===letters[i]&&++i===letters.length)return true;return false;
    })).map(r=>r.row);
  };
}
export const rank=(rows,query,preferred)=>searchIndex(rows,preferred)(query);

// 群名优先；命中成员时定位到该群中排名最靠前的一方，保留目录原有的药名倒序写法。
export function groupSearch(rows){
  const title=s=>norm(s).replaceAll('龙骨牡蛎','牡蛎龙骨');
  const lookup=searchIndex(rows.map(r=>({...r,name:title(r.name),aliases:r.aliases?.map(title)})));
  return (groups,query)=>{
    const term=title(query);
    if(!term)return groups.map(g=>({g,n:g.root}));
    const order=new Map(lookup(term).map((r,i)=>[r.n,i]));
    const hits=[];
    for(const g of groups){
      const root=g.ids.includes(g.root)?g.root:g.ids[0];
      if(title(g.label).includes(term)){hits.push({g,n:root,score:-1});continue}
      let n,score=Infinity;
      for(const id of g.ids)if(order.get(id)<score){n=id;score=order.get(id)}
      if(n!=null)hits.push({g,n,score:2*score+Number(n!==root)});
    }
    return hits.sort((a,b)=>a.score-b.score);
  };
}
export function reachable(edges,start,reverse=false){
  const by=new Map();for(const e of edges){const a=reverse?e.b:e.a;if(!by.has(a))by.set(a,[]);by.get(a).push(reverse?e.a:e.b)}
  const visited=new Set([start]);for(const n of visited)for(const b of by.get(n)||[])visited.add(b);
  return visited;
}
export function relations(v,base,n,up){
  const ids=new Set(v.nodes.map(x=>x.n)),pick=e=>up?e.b===n:e.a===n,other=e=>up?e.a:e.b;
  const related=new Map(v.allEdges.filter(pick).map(e=>[other(e),e]));
  const hidden=new Map(base.edges.filter(pick).filter(e=>!related.has(other(e))).map(e=>[other(e),e]));
  const cycles=reachable(v.allEdges,n,!up);
  function status(m){
    if(m===n)return '当前方';
    if(related.has(m))return ids.has(m)&&ids.has(n)?'已连线':'已有关系 · 可入图';
    if(cycles.has(m))return '会形成回环';
    if(hidden.has(m))return '已隐藏 · 可恢复';
    return ids.has(m)?'图中':'未入图';
  }
  const preferred=new Set([...related.keys()].filter(i=>!ids.has(i)));
  return {status,ids,preferred,related,hidden,cycles};
}
export const typing=e=>e.isComposing||e.keyCode===229;

// 组字只屏蔽快捷键，不屏蔽检索。按输入框实际值去重，避免选词后的重复事件清掉手选项和依据。
export function bindSearch(input,refresh){
  let last=input.value,composing=false,settling=false,timer,frame;
  function sync(){
    if(last===input.value)return false;
    last=input.value;refresh();return true;
  }
  function reset(){
    clearTimeout(timer);clearTimeout(frame);last=input.value;composing=settling=false;
  }
  // 某些 WebView 先送 compositionend 或粘贴事件，随后才改 value，且不再派发 input。
  function later(){
    clearTimeout(timer);
    timer=setTimeout(()=>{settling=false;if(input.isConnected)sync()},0);
  }
  function finish(){
    composing=false;settling=true;sync();later();
    // 个别输入法在随后一个任务才上屏；仅在结束组字时再核对一次。
    clearTimeout(frame);
    frame=setTimeout(()=>{if(input.isConnected)sync()},32);
  }
  const busy=()=>composing||settling;
  input.addEventListener('compositionstart',()=>{composing=true});
  input.addEventListener('compositionend',finish);
  input.addEventListener('blur',()=>{if(composing)finish()});
  input.addEventListener('compositionupdate',()=>{sync();later()});
  input.addEventListener('input',e=>{
    if(e.isComposing&&!composing){settling=true;later()}
    sync();
  });
  for(const type of ['change','search','keyup'])input.addEventListener(type,sync);
  for(const type of ['beforeinput','paste','cut','drop'])input.addEventListener(type,later);
  input.addEventListener('keydown',e=>{
    if(typing(e)||busy()){
      // 不取消输入法的原生选词；拦截应用快捷键和随之而来的表单提交。
      e.stopImmediatePropagation();settling=true;later();
    }else if(['Enter','ArrowUp','ArrowDown','Home','End'].includes(e.key))sync();
  },true);
  input.form?.addEventListener('submit',e=>{
    if(busy()){e.preventDefault();e.stopImmediatePropagation()}
  },true);
  return {sync,reset,get composing(){return busy()}};
}
