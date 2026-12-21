// 本次分层是一个可替换的读图规则，不向目录写入新关系。
const examples = new Set([1, 143, 203]);
// 固定 V0.2.1 全库筛得的候选，避免裁剪工作区、增删拆方线改变起点名单。
const suggested = new Set([26, 235, 245, 439, 473, 481, 1001]);
const steps = new Set(['加味', '减味', '加减', '加量', '减量', '合方', '衍化']);
export const isStep = e => (e.types || [e.t]).some(t => steps.has(t));
export const stepName = e => (e.types || [e.t]).find(t=>steps.has(t)) || e.t;
export const keyOf = e => `${e.a}/${e.b}`;
export function levelTitle(l, generic = false) {
  if (l === -1) return '未连线';
  if (l === -2) return generic ? '仅有结构关系' : '仅见拆方';
  return (!generic && ['第一层 · 基础方干', '第二层 · 成方'][l]) || `第 ${l+1} 层`;
}
export const shortLevel = (l,generic=false) => generic || l < 0 ? levelTitle(l,generic) : ['一层 · 方干','二层 · 成方'][l] || `第 ${l+1} 层`;
export const rankTitle = r => r.manual ? `手动 · 第 ${r.level+1} 层` : `自动 · ${levelTitle(r.level,r.generic)}`;
export const isPrimary = role => /^(合方|演化)(?: · 含拆方)?$/u.test(role||'');
export const isReference = role => role==='基础参照';
// 同一对方剂可能同时记有方干和加减。线型取决于这对方剂的作用，不取决于哪条引文排在前面。
export function orbitStyle(role){
  const base=role?.split(' · ')[0];
  const reference=base==='基础参照', part=base==='拆方', alternate=base==='另解';
  return {
    ink:reference?'base':part?'half':base==='合方'?'mix':'add',
    arrow:!reference&&!part, dashed:reference||part||alternate,
    secondary:part||alternate
  };
}
export function filterLinks(edges,roles,mode,active){
  if(mode==='all'||!roles)return edges;
  return edges.filter(e=>{
    const role=roles.get(keyOf(e));
    return isPrimary(role)||isReference(role)||(mode==='local'&&(e.a===active||e.b===active));
  });
}

// 仅接受能完整切分的定量条目。遇并列版本、复方嵌套或无法识别的计量，宁可留空。
export function listSize(comp) {
  if (typeof comp !== 'string' || !comp) return null;
  const flat = comp.replace(/\s+/g, '').replace(/^\[[阴阳]证\]/u, '');
  if (/[+或]/u.test(flat) || /[（(][^）)]*\d/u.test(flat)) return null;
  const s = flat.replace(/[（(][^）)]*[）)]/gu,'').replace(/(?:不加水煎|起)$/u, '');
  const items = s.match(/[\u3400-\u9fff]+\d+(?:\.\d+)?(?:[mM][Ll]|g|枚)?/gu);
  if (items?.join('') === s) return items.length;
  if (flat === '桂枝五两，芍药三两，甘草二两，炙，生姜三两，大枣十二枚') return 5;
  if (flat === '甘草（炙，四两）干姜（二两）') return 2;
  if (flat === '甘草（炙，二两）干姜（一两半）附子（生用，去皮，破八片，一枚）') return 3;
  if (flat === '干姜黄芩黄连人参（各三两）') return 4;
  return null;
}

export function generations(nodes, edges, { generic = false } = {}) {
  const ranks = new Map(), roles = new Map();
  for (const row of nodes) {
    const n = row.n;
    if (ranks.has(n)) throw Error('星轨方号重复');
    ranks.set(n,{n,generic,level:-1,reach:0,incoming:[],outgoing:[],parents:[],parts:[],basis:[],count:listSize(row.comp)});
  }
  for (const e of edges) {
    const parent = ranks.get(e.a), child = ranks.get(e.b);
    if (!parent || !child) continue;
    parent.outgoing.push(e); child.incoming.push(e);
    if(isStep(e))child.parents.push(e);
    else child.parts.push(e);
  }
  const queue = [], remaining = new Map();
  for (const r of ranks.values()) {
    remaining.set(r.n,r.incoming.length);
    if (!r.incoming.length) queue.push(r);
  }
  for (const r of queue) {
    const linked = r.incoming.length+r.outgoing.length;
    const gen = e => ranks.get(e.a).level;
    if (!linked) r.level=-1;
    else if (r.parents.length) {
      const max = Math.max(...r.parents.map(gen));
      r.level = max+1;
      r.basis = r.parents.filter(e=>gen(e)===max);
    } else if (generic) r.level=r.outgoing.some(isStep)?0:-2;
    else if (examples.has(r.n)||suggested.has(r.n)) r.level=0;
    else if (r.outgoing.some(isStep)) r.level=1;
    else r.level=-2;
    r.core=r.level===0;
    r.provisional=!generic && r.core && suggested.has(r.n);
    r.combination = r.parents.filter(e=>(e.types||[e.t]).includes('合方'));
    // 只有确有衍方的成方起点才显示首层参照。拆方记录本身不能产生代次。
    r.support = r.level===1 && !r.parents.length ? r.parts.filter(e=>gen(e)===0 && (e.types||[e.t]).includes('方干')) : [];
    // 其他释方路径和结构互参均保留。合方不能因母方深度不同而漏掉任何一支。
    for(const e of r.incoming){
      const mixed=isStep(e)&&(e.types||[e.t]).some(t=>t.endsWith('方干'));
      const role=r.combination.includes(e)?'合方':r.basis.includes(e)?'演化':r.parents.includes(e)?'另解':r.support.includes(e)?'基础参照':'拆方';
      roles.set(keyOf(e),mixed?role+' · 含拆方':role);
    }
    for (const e of r.outgoing) {
      const k = remaining.get(e.b)-1;remaining.set(e.b,k);
      if (!k) queue.push(ranks.get(e.b));
    }
  }
  if(queue.length!==ranks.size)throw Error('关系存在回环，无法计算层级。请检查母方和子方的方向。');
  const descendants=new Map();
  for(let i=queue.length-1;i>=0;i--){
    const r=queue[i], below=new Set();
    for(const e of r.outgoing)if(isStep(e)){
      below.add(e.b);for(const n of descendants.get(e.b))below.add(n);
    }
    r.reach=below.size;descendants.set(r.n,below);
  }
  const main=edges.filter(e=>isPrimary(roles.get(keyOf(e)))),references=edges.filter(e=>isReference(roles.get(keyOf(e))));
  return {ranks,roles,main,references,generic};
}

// 只覆盖显示层。手动指定与自动值相同也要保留，以免改线后误认成自动跟随。
export function withLevels(tiers, levels) {
  if (!levels || typeof levels !== 'object' || Array.isArray(levels)) return tiers;
  let ranks;
  for (const [key, level] of Object.entries(levels)) {
    const n = Number(key), r = tiers.ranks.get(n);
    if (!r || String(n) !== key || !Number.isInteger(level) || level < 0 || level > 11) continue;
    ranks ??= new Map(tiers.ranks);
    ranks.set(n, { ...r, level, manual: true, autoLevel: r.autoLevel ?? r.level });
  }
  return ranks ? { ...tiers, ranks } : tiers;
}

export function explain(r,ranks,name){
  if (!r) return '';
  const top=r.autoLevel??r.level;
  const intro=r.manual?`自动分层：${levelTitle(top,r.generic)}。`:r.basis.some(e=>ranks.get(e.a)?.manual)?'按母方的自动层级计算。':'';
  if (top===-1) return intro+'暂无连线。';
  if (top===-2) return intro+'仅有方干结构关系，不计演化层级。';
  if (top===0 && r.generic) return intro+'本方是演化起点。';
  if (top===0) return intro+(r.provisional?'候选基础方干，供其他方剂比对组成。':'基础方干，供其他方剂比对组成。');
  const show = edges=>edges.map(e=>name(e.a)).join('、');
  if (!r.parents.length) return intro+(r.support.length?`${show(r.support)}是本方的方干参照。`:'')+'本方有直接衍方，暂无演化母方，列第二层。';
  const reason=r.combination.length>1?`合方涉及${show(r.combination)}。按第 ${top} 层的${show(r.basis)}再进一层。`:`由第 ${top} 层的${r.basis.map(e=>name(e.a)+'（'+stepName(e)+'）').join('、')}演化，进一层。`;
  const other=r.parents.filter(e=>!r.basis.includes(e)&&!r.combination.includes(e));
  const mixed=r.parents.some(e=>(e.types||[e.t]).some(t=>t.endsWith('方干')));
  return intro+reason+(other.length?`另有${show(other)}一支。`:'')+(mixed||r.parts.length?'方干关系不另计层。':'');
}

// 保留所有参与合方的母方。基础参照只列在读图路径上，不能算成新增的演化边。
export function ancestry(data,n){
  const seen=new Set(),levels=new Map(),pending=[n];
  while(pending.length){
    const id=pending.pop(),r=data.ranks.get(id);
    if(!r||seen.has(id))continue;
    seen.add(id);
    const via=[...new Set([...r.basis,...r.combination,...r.support])];
    const level=r.autoLevel??r.level;
    if(!levels.has(level))levels.set(level,[]);
    levels.get(level).push({id,via});
    for(const e of via)pending.push(e.a);
  }
  return [...levels].sort(([a],[b])=>a-b).map(([level,rows])=>({level,rows:rows.sort((a,b)=>a.id-b.id)}));
}

export function summary(data){
  const groups=new Map();
  for(const row of data.ranks.values()){
    if(!groups.has(row.level))groups.set(row.level,[]);
    groups.get(row.level).push(row);
  }
  const sorted=[...groups.keys()].sort((a,b)=>(a<0?10000+a:a)-(b<0?10000+b:b));
  return sorted.map(level=>{
    const rows=groups.get(level),vals=rows.map(r=>r.count).filter(Number.isFinite).sort((a,b)=>a-b);
    const median=vals.length?(vals[(vals.length-1)>>1]+vals[vals.length>>1])/2:null;
    return {level,number:rows.length,manual:rows.filter(r=>r.manual).length,parsed:vals.length,median,range:vals.length?[vals[0],vals.at(-1)]:[]};
  });
}
