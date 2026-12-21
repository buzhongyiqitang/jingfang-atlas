export function buildCategories(catalog,allEdges,index=[],roots={}){
  const names=new Map(catalog.map(r=>[r.n,r.name]));
  const byId=new Map(index.filter(r=>names.has(r.n)).map(r=>[r.n,r]));
  const labels=new Set([...byId.values()].map(r=>r.group));
  const ordered=Object.keys(roots).filter(k=>labels.delete(k));
  return [...ordered,...labels].map(label=>{
    const rows=[...byId.values()].filter(r=>r.group===label),ids=rows.map(r=>r.n),set=new Set(ids);
    const edges=allEdges.filter(e=>set.has(e.a)&&set.has(e.b));
    const branches=[...new Set(rows.map(r=>r.branch))];
    return {id:`class:${label}`,label,kind:'category',category:label,ids,edges,depth:0,root:set.has(roots[label])?roots[label]:null,branches,
      reason(n){const r=byId.get(n);return r?`${names.get(n)||n}归入${label}类 · ${r.branch}。${r.reason??''}`:`${label}类方剂。`},
      description:`十大方阵 · ${label}类 · ${ids.length} 方。分类不改变方剂关系。`};
  });
}
