import {isPrimary, isStep, keyOf, stepName} from '../lenses/generation.mjs';

// 入口优先级不指定归属。所有有主线下游的起点均可检索，包括只有一首衍方的短线。
const preferred = [3,205,76,1002,333,240,318,413,585,66,36,159];
const priority = new Map(preferred.map((n,i)=>[n,i]));

export function buildFamilies(catalog, allEdges, tiers, _baseCatalog=[], _baseEdges=allEdges, complete=false) {
  const names = new Map(catalog.map(r=>[r.n,r.name]));
  const primary = complete?allEdges.filter(isStep):allEdges.filter(e=>isPrimary(tiers.roles.get(keyOf(e))));
  const byPair = new Map(primary.map(e=>[keyOf(e), e.t===stepName(e)?e:{...e,t:stepName(e),partial:false}]));
  const children = new Map(), parents = new Map();
  for (const e of byPair.values()) {
    if (!children.has(e.a)) children.set(e.a,[]);
    if (!parents.has(e.b)) parents.set(e.b,[]);
    children.get(e.a).push(e); parents.get(e.b).push(e);
  }
  for (const list of children.values()) list.sort((a,b)=>a.b-b.b);
  for (const list of parents.values()) list.sort((a,b)=>a.a-b.a);
  const title=n=>`${names.get(n)}（${n}）`;
  const groups=[];
  for (const root of children.keys()) {
    const levels = new Map([[root,0]]), via = new Map(), edges=[];
    // Map 的迭代会访问后加的项。最短距离定圈，合方的其余来路照常画出。
    for (const [a,level] of levels) for (const edge of children.get(a)??[]) {
      edges.push(edge);
      if (!levels.has(edge.b)) { levels.set(edge.b,level+1); via.set(edge.b,edge); }
    }
    const ids=[...levels.keys()], depth=Math.max(...levels.values()), name=names.get(root);
    const path=n=>{
      const steps=[];
      for (let e=via.get(n);e;e=via.get(e.a)) steps.push(e);
      return steps.reverse();
    };
    const reason=n=>{
      if (!levels.has(n)) return '';
      if (n===root) return `以${name}为起点，直接衍出 ${children.get(root).length} 方，共 ${ids.length-1} 首下游方。`;
      return title(root)+path(n).map(e=>` —${e.user?'个人录入·':''}${stepName(e)}→ ${title(e.b)}`).join('');
    };
    const band=ids.length===2?'短线':parents.has(root)?'分支':'起始方';
    groups.push({id:`root:${root}`,label:name,kind:'lineage',root,ids,levels,depth,edges,reason,path,band,
      parents:parents.get(root)??[],incoming:n=>parents.get(n)??[],direct:children.get(root).length,
      description:`${title(root)} · ${band}。沿演化、合方主线递归查下游，最远 ${depth} 步。`});
  }
  return groups.sort((a,b)=>(priority.get(a.root)??preferred.length)-(priority.get(b.root)??preferred.length)
    || b.ids.length-a.ids.length || a.root-b.root);
}
