import {isStep,keyOf,stepName} from '../../lenses/generation.mjs';
const key=e=>keyOf(e);
const evidence=e=>e.proofs?.length?e.proofs:[e];
export const stemType=e=>(e.types||[e.t]).find(t=>t.endsWith('方干'));
export const typeLabel=e=>(e.types||[e.t]).join(' / ');

function append(existing,record){
  const proof={...record,kind:record.kind||'校订',scope:record.scope||'据原文校订'};
  const proofs=existing?[...evidence(existing)]:[];
  if(!proofs.some(p=>p.t===proof.t&&p.quote===proof.quote&&p.src===proof.src))proofs.push(proof);
  const types=[...new Set([...(existing?.types||[]),...proofs.map(p=>p.t)])];
  const t=types.includes('合方')?'合方':types.find(t=>isStep({t}))||types[0];
  const lead=proofs.find(p=>p.t===t)||proof;
  return {...lead,t,types,proofs,partial:!isStep({t})&&t!=='方干',supplemental:!existing||existing.supplemental||(!isStep(existing)&&isStep({t}))};
}

// 排版、分组和工作区均不是判定关系的输入。校订建立在当前有效的工程关系上，不改写存档。
export function effectiveEdges(catalog,edges,base,record=()=>{}){
  const {decisions=[],readings=[]}=base.rules??{};
  const ids=new Set(catalog.filter(n=>!n.user).map(n=>n.n));
  const same=new Set(base.nodes.filter(r=>ids.has(r.n)).map(n=>n.n));
  const original=new Set(base.edges.map(key));
  const current=new Map(edges.map(e=>[key(e),e]));
  const result=new Map(current);
  const skip=e=>current.get(key(e))?.user||!same.has(e.a)||!same.has(e.b)||original.has(key(e))&&!current.has(key(e));
  const changes=decisions.filter(e=>!skip(e));
  const blocked=new Set();
  for(const e of changes){
    if(e.op==='drop'||e.op==='replace'){
      result.delete(key(e));blocked.add(key(e));
      if(e.op==='drop')record(e,'撤出');
    }
  }
  const outgoing=new Map(catalog.map(n=>[n.n,new Set()]));
  for(const e of result.values())outgoing.get(e.a).add(e.b);
  function closesCycle(e){
    const seen=new Set([e.b]);
    for(const n of seen)for(const child of outgoing.get(n))seen.add(child);
    return seen.has(e.a);
  }
  const additions=[...changes.filter(e=>e.op==='replace'||e.op==='add'),
    ...readings.filter(e=>!e.comparison&&!blocked.has(key(e))&&!skip(e))];
  for(const e of additions){
    const k=key(e),old=result.get(k);
    if(!old&&closesCycle(e)){record(e,'回环待核');continue}
    const merged=append(old,e);
    merged.viewOnly=!original.has(k);
    result.set(k,merged);outgoing.get(e.a).add(e.b);
    record(e,e.op==='replace'?'改判':old?'并证':'新增');
  }
  return [...result.values()].map(e=>{
    const t=e.types?.includes('合方')?'合方':stepName(e);
    return t===e.t?e:{...e,t,partial:false};
  });
}
