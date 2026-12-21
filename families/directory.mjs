// 目录只投影入口和成员，不挪用自动方群的边、层级或路径来解释手编分组。
export function groupCatalog(base, paths, lib, settings){
  // root: 保留旧档的编辑键；界面另用 group: 与 user: 避免把目录当作演化起点。
  const curated=base.collections?.map(g=>({...g,root:Number(g.id.slice(5))}));
  const pinned=new Set(settings?.order);
  const source=curated??paths.filter(g=>!g.parents.length&&g.ids.length>=6);
  const known=new Set(source.map(g=>g.id));
  for(const g of paths)if(pinned.has(g.id)&&!known.has(g.id))source.push(g);
  const index={main:source};
  const directory=projectDirectory(source,index,lib,settings);
  const groups=directory.all.map(g=>({...g,editId:g.id,kind:'collection',depth:0,
    id:g.custom?'user:'+g.id.slice(6):'group:'+g.root,root:g.ids.includes(g.root)?g.root:g.ids[0]}));
  return {source,index,groups};
}

export function collectionFrames(group,base){
  if(group?.kind!=='collection'||group.custom)return null;
  const plan=base.collectionSections?.[group.root];
  if(!plan?.length||group.editId!=='root:'+group.root)return null;
  const remaining=new Set(group.ids),tones=['jade','blue','gold','red','ink'];
  const frames=plan.map(({name,members},i)=>{
    const ids=members.filter(n=>remaining.delete(n));
    return {id:`c${i+1}`,name,members:ids,lead:ids[0],color:tones[i%tones.length]};
  }).filter(d=>d.members.length);
  // 自行改过成员的组不再沿用不相符的题头，也不临时拼凑孤立分区。
  if(remaining.size||frames.length<2||frames.some(d=>d.members.length<2))return null;
  return frames;
}

export function projectDirectory(families, index, lib, settings) {
  const { entries, order } = settings ?? { entries: [], order: [] };
  const groups = new Map(families.map(({ id, label, root, ids }) =>
    [id, { id, label, root, ids: [...ids], custom: false, modified: false }]));
  const removed = new Set();
  for (const { id, label, ids, deleted } of entries) {
    const auto = groups.get(id), custom = id.startsWith('group:');
    const root = custom ? ids[0] : Number(id.slice(5));
    if (!lib.has(root) || !ids.length || !ids.every(n => lib.has(n))) throw Error('方群引用的方剂不存在');
    const modified = !auto || auto.label !== label || auto.ids.length !== ids.length ||
      ids.some((n, i) => n !== auto.ids[i]);
    groups.set(id, { id, label, root, ids: [...ids], custom, modified });
    if (deleted) removed.add(id);
  }

  const featured = new Set([...order, ...index.main.map(g => g.id)]);
  const all = [], main = [], hidden = [];
  for (const id of new Set([...order, ...groups.keys()])) {
    const g = groups.get(id);
    if (!g) continue; // 只排序的自动入口可能随关系变动暂时消失。
    if (removed.has(id)) hidden.push(g);
    else {
      all.push(g);
      if (featured.has(id) || g.modified) main.push(g);
    }
  }
  return { all, main, hidden };
}
