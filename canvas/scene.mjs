import { arrange, getZoneBounds, labelFor, nodeBounds, pathFor } from '../layout/layout.mjs';
import { atlasLabels } from './labels.mjs';
import { paintRegions } from './autoInk.mjs';
import { isStep } from '../lenses/generation.mjs';
import { relationInfo } from '../lenses/diagrams.mjs';

export function attrs(el, values) {
  for (const [key, value] of Object.entries(values)) el.setAttribute(key, value);
  return el;
}

export function draw(parent, tag, values = {}, text) {
  const el = attrs(document.createElementNS('http://www.w3.org/2000/svg', tag), values);
  if (text != null) el.textContent = text;
  parent.append(el);
  return el;
}

let serial = 0;
export function arrowheads(svg) {
  const id = `jf-arrow-${++serial}-`;
  const defs = draw(svg, 'defs');
  for (const tone of ['jade', 'red', 'blue', 'gold', 'ink']) {
    const marker = draw(defs, 'marker', {
      id: id + tone, orient: 'auto', viewBox: '0 0 10 10', markerUnits: 'userSpaceOnUse',
      markerWidth: 10, markerHeight: 10, refX: 9, refY: 5, 'data-tone': tone,
    });
    draw(marker, 'path', { d: 'M0 0 10 5 0 10 2.2 5Z', fill: 'currentColor' });
  }
  return tone => `url(#${id}${tone})`;
}

const translate = (x, y) => `translate(${x} ${y})`;
const short = (text, max) => {
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : text;
};
const tonesByInk = { mix:'red', add:'blue', base:'jade', half:'gold' };

function lineage(active, edges) {
  const nodes = new Set([active]), links = new Set();
  for (const [source, target] of [['a', 'b'], ['b', 'a']]) {
    const next = new Map();
    for (const e of edges) {
      if (!next.has(e[source])) next.set(e[source], []);
      next.get(e[source]).push(e);
    }
    const seen = new Set([active]);
    for (const n of seen) {
      for (const e of next.get(n) ?? []) {
        links.add(e);
        seen.add(e[target]);
        nodes.add(e[target]);
      }
    }
  }
  return { nodes, links };
}

function sealText(g, name) {
  const chars = Array.from(short(name, 10));
  const half = Math.ceil(chars.length / 2);
  const lines = chars.length > 4 ? [chars.slice(0, half), chars.slice(half)] : [chars];
  const size = Math.min(22, Math.floor(74 / lines[0].length));
  lines.forEach((line, i) => draw(g, 'text', {
    class: 'name', 'text-anchor': 'middle', 'font-size': size,
    y: lines.length === 1 ? 0 : (i - .5) * (size + 3),
  }, line.join('')));
}

function stamp(parent, p, name, tone, selected, reviewed, dim, active, readOnly = false) {
  const { n, x, y, r } = p;
  const seal = p.atlas ? p.root : n === 3, hub = p.atlas ? p.hub : r >= 18;
  const classes = ['node', hub && 'hub', seal && 'seal', p.isolated && !seal && 'unlinked', selected && 'picked', active && 'active', dim && 'dim'];
  const g = draw(parent, 'g', {
    class: classes.filter(Boolean).join(' '), transform: translate(x, y), 'data-id': n, 'data-tone': tone,
    tabindex: 0, role: 'button', 'aria-pressed': selected, 'aria-label': `${name}，第 ${n} 方${reviewed ? '，已复核' : ''}`,
  });
  const hint = readOnly ? '点击选中，滚轮缩放，空格平移' : '双击校订，右键拖至另一方连线。Alt 拖外侧方名可单独移动文字';
  draw(g, 'title', {}, `${name} · ${n} 号${reviewed ? ' · 已复核' : ''}\n${hint}`);
  draw(g, 'circle', { r: p.atlas && !p.compact ? r + 5 : Math.max(r + 3, 22), fill: 'transparent' });
  draw(g, 'circle', { class: 'halo', r: r + (seal ? 8 : 5) });
  draw(g, 'circle', { class: 'rim', r: r - .5 });
  draw(g, 'circle', { class: 'mark', r: hub ? r - 4.5 : r * .52 });
  if (seal) {
    if (!p.atlas) sealText(g, name);
  }
  else {
    if (hub) draw(g, 'circle', { class: 'pith', r: 4.7 });
    if (!p.atlas) {
      const label = labelFor(p, name);
      draw(g, 'text', { class: 'name', x: label.dx, y: label.dy, 'text-anchor': label.anchor, 'font-size': label.size }, label.text);
    }
  }
  if (reviewed) {
    const dx = (p.side === 'r' ? -1 : 1) * (r * .72 + 3);
    const dy = (p.side === 't' ? 1 : -1) * (r * .72 + 3);
    const mark = draw(g, 'g', { transform: translate(dx, dy), class: 'check' });
    draw(mark, 'circle', { r: 7 });
    draw(mark, 'path', { d: 'M-3 0 -1 2.5 3.5 -2.5', fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  }
  return g;
}

function section(parent, zone, box, count, selected, background) {
  const { collapsed, id, color, name } = zone;
  const { x, y, w, h } = box;
  const g = draw(parent, 'g', {
    class: `zone${collapsed ? ' collapsed' : ''}${selected ? ' selected' : ''}`,
    'data-zone': id, 'data-tone': color, transform: translate(x, y),
  });
  if (collapsed && !background) draw(g, 'rect', { width: w, height: h, rx: 12, fill: 'var(--jf-paper)' });
  const frame = draw(background || g, 'rect', { class: 'zone-frame', width: w, height: h, rx: 12 });
  if (background) {
    attrs(frame, {'data-zone':id, 'data-tone':color, transform:translate(x,y)});
    frame.classList.toggle('selected', selected);
  }
  const line = collapsed ? h / 2 : 16;
  const head = draw(g, 'g', {
    class: 'zone-head', role: 'button', tabindex: 0, 'aria-label': `选择分区 ${name}，${count} 方`,
  });
  draw(head, 'title', {}, `${name} · ${count} 方\n单击选中，拖动整区，双击改名`);
  const handle = draw(head, 'rect', { width: w, height: collapsed ? h : 28, rx: 8, fill: 'transparent' });
  const digits = String(count).length;
  const max = Math.max(1, Math.floor((w - 71 - digits * 8) / 14));
  const title = draw(head, 'text', { class: 'zone-title', x: 34, y: line }, short(name, max));
  const total = draw(head, 'text', { class: 'zone-count', x: w - 13, y: line, 'text-anchor': 'end' }, `${count} 方`);
  const toggle = draw(head, 'g', {
    class: 'zone-toggle', 'data-action': 'toggle', role: 'button', tabindex: 0,
    'aria-expanded': !collapsed, 'aria-label': `${collapsed ? '展开' : '折叠'}${name}`, transform: translate(18, line),
  });
  draw(toggle, 'title', {}, collapsed ? `展开${name}` : `折叠${name}`);
  draw(toggle, 'rect', { x: -15, y: -13, width: 29, height: 26, rx: 6 });
  draw(toggle, 'path', { d: collapsed ? 'M-2 -5 3 0 -2 5' : 'M-5 -2 0 3 5 -2' });
  if (!background) return {g};
  const caption = short(name, 14);
  const width = 74 + digits * 8 + Array.from(caption).length * 14;
  title.textContent = caption;
  handle.setAttribute('width', width);
  total.setAttribute('x', width - 12);
  function resize(bounds, scale, dx = 0, dy = 0) {
    attrs(g, {transform:translate(bounds.x, bounds.y)});
    attrs(frame, {transform:translate(bounds.x, bounds.y), width:bounds.w, height:bounds.h});
    head.setAttribute('transform', `${translate(dx,dy)} scale(${scale})`);
  }
  return {g, frame, width, resize};
}

// 区域只读现有标签的相对位置，不把标签或区域的范围反送给节点布局。
function updateZones(scene, scale) {
  const occupied = [], extents = new Map(), changed = new Set();
  for (const [n, {p, label, box}] of scene.nodes) {
    const r = Math.max(p.r + 5, p.compact ? 22 : 0);
    const b = { left:p.x-r, top:p.y-r, right:p.x+r, bottom:p.y+r };
    occupied.push(b);
    if (!p.atlas) {
      occupied.push({left:box.x, top:box.y, right:box.x+box.w, bottom:box.y+box.h});
      extents.set(n,p);
    } else if (label) {
      const left = p.x+label.x-label.rx, top = p.y+label.y-label.ry;
      const right = p.x+label.x+label.rx, bottom = p.y+label.y+label.ry;
      occupied.push({left,top,right,bottom});
      const x1 = Math.min(p.x-p.r,left), y1 = Math.min(p.y-p.r,top);
      const x2 = Math.max(p.x+p.r,right), y2 = Math.max(p.y+p.r,bottom);
      extents.set(n, {x:(x1+x2)/2,y:(y1+y2)/2,w:x2-x1,h:y2-y1});
    } else extents.set(n,p);
  }
  const blocked = (x,y,w,h) => occupied.some(o=>o.right>x && o.left<x+w && o.bottom>y && o.top<y+h);
  const k = Math.min(1.15/scale, Math.max(.92/scale, 1));
  for (const z of scene.zones.values()) {
    const {zone, proxy, width, fitBox} = z;
    const w = width*k, h = (proxy ? 48 : 32)*k;
    if (proxy) {
      const x = fitBox.x+(fitBox.w-w)/2, top = fitBox.y+(fitBox.h-h)/2;
      let y = top;
      for (let step=1; blocked(x,y,w,h); step++) {
        y = top + (step % 2 ? -1 : 1) * Math.ceil(step/2) * h;
      }
      z.box = {x,y,w,h};
      const cy = y + h/2;
      if (proxy.y !== cy || proxy.w !== w || proxy.h !== h) {
        Object.assign(proxy,{y:cy,w,h});
        changed.add(proxy);
      }
      z.resize(z.box,k);
      occupied.push({left:x, top:y, right:x+w, bottom:y+h});
      continue;
    }
    const b = getZoneBounds(zone,extents,scene.names);
    const right = b.x + b.w, bottom = b.y + b.h;
    const left = b.x - Math.max(0,w-b.w)/2;
    const full = Math.max(w, b.w);
    // 保留标题整块命中区。避开别区方名、节点和已经落下的标题。
    const top = b.y + 28 - h;
    let x = left, y = top;
    search: for (let row=0;; row++) {
      y = top-row*h;
      for (const start of [left,left+(full-w)/2,Math.max(left,right-w)]) {
        if (blocked(start,y,w,h)) continue;
        x = start;
        break search;
      }
    }
    occupied.push({left:x,top:y,right:x+w,bottom:y+h});
    z.box = {x:left,y,w:full,h:bottom-y};
    z.resize(z.box,k,x-left);
  }
  if (changed.size) {
    for (const route of [...scene.relations.values(), ...scene.comparisons]) {
      if (changed.has(route.from) || changed.has(route.to)) route.update(false);
    }
  }
}

function district(parent,d,active,wide){
  const {x,y,w,h,head,color,name,id,members,scope}=d;
  const g=draw(parent,'g',{class:`district${members.includes(active)?' current':''}`,'data-district':id,
    'data-tone':color,transform:translate(x,y),'data-size':members.length});
  const size=wide?34:24,mid=head/2;
  draw(g,'rect',{class:'district-frame',width:w,height:h,rx:wide?22:16});
  const header=draw(g,'g',{class:'district-head',role:'button',tabindex:0,'aria-label':`${d.back?'返回上级':scope?'进入':'放大'}${name}，${members.length} 方`});
  draw(header,'title',{},`${name} · ${members.length} 方 · ${d.back?'返回上级':scope?'查看区内各方':'放大本区'}`);
  draw(header,'rect',{width:w,height:head,rx:16,fill:'transparent'});
  draw(header,'path',{class:'district-chevron',d:`M${size*.65} ${mid-size*.21}l${size*.21} ${size*.21}l${-size*.21} ${size*.21}`,
    transform:d.back?`rotate(180 ${size*.75} ${mid})`:'',fill:'none',stroke:'currentColor','stroke-width':size*.11});
  const title=draw(header,'text',{class:'district-name',x:size*1.28,y:mid,'font-size':size},name);
  const count=draw(header,'text',{class:'district-count',x:w-size*.65,y:mid,'font-size':size*.84,'text-anchor':'end'},`${members.length} 方`);
  draw(g,'path',{class:'district-rule',d:`M${size*.6} ${head}H${w-size*.6}`});
  function resize(s){
    const fit=Math.min((w-size*1.75)/[...name].length,head*.94);
    const font=Math.min(fit,Math.max(12/s, Math.min(size,22/s)));
    title.setAttribute('font-size',font);
    const secondary=Math.max(11/s,Math.min(size*.84,17/s));
    count.setAttribute('font-size',secondary);
    count.style.display=secondary*3.5+font*[...name].length+size*2.5>w?'none':'';
  }
  return {g,box:d,header,resize};
}

function routingPoints(points, zones) {
  const result = new Map(points);
  // 标题中间的留白允许走线，只避开两端有文字或操作柄的区域。
  for (const { zone, box, members, proxy } of zones.values()) {
    if (proxy) continue;
    const title = 26 + 14 * Array.from(zone.name).length;
    const count = 16 + String(members.length).length * 8;
    for (const [key, x, w] of [['title', box.x + 8, title], ['count', box.x + box.w - 13 - count, count]]) {
      const n = `${key}:${zone.id}`;
      result.set(Symbol(n), { n, x: x + w / 2, y: box.y + 16, r: 0, w, h: 18 });
    }
  }
  return result;
}

function route(parent, pair, points, info, focus, selected, marker) {
  const { from, to, edges } = pair, first = edges[0];
  const joined = edges.length > 1;
  const details = edges.map(e => info.get(e));
  const tone = details.every(r => r.ink === details[0].ink) ? tonesByInk[details[0].ink] : 'ink';
  const reasons = details.map(r => r.label);
  const summary = joined ? `${edges.length} 条折叠关系，点击展开分区\n${reasons.join('\n')}` : reasons[0];
  const g = draw(parent, 'g', {
    class: 'relation', 'data-tone': tone, 'data-from': first.a, 'data-to': first.b, 'data-count': edges.length,
    role: 'button', tabindex: 0, 'aria-label': summary,
  });
  draw(g, 'title', {}, summary);
  const strong = edges.some(e => selected.has(e.a) || selected.has(e.b));
  if(from.frame&&to.frame&&from.frame.id!==to.frame.id&&!edges.some(isStep)){
    g.dataset.between='true';
    if(strong)g.classList.add('traced');
  }
  const dim = focus && !edges.some(e => focus.links.has(e));
  const far = from.atlas && !from.compact && Math.hypot(from.x - to.x, from.y - to.y) > 290;
  const classes = ['wire', strong && 'strong', dim && 'dim', details.every(r=>r.ink==='half') && 'partial', far && 'far'];
  const hit = draw(g, 'path', { class: 'wire-hit' });
  const wire = draw(g, 'path', {
    class: classes.filter(Boolean).join(' '), 'data-from': first.a, 'data-to': first.b,
    'data-type': first.t, 'data-count': edges.length, ...(edges.some(isStep)?{'marker-end':marker(tone)}:{'data-stem':'true'}),
  });
  const original = !from.w && !to.w ? pathFor(from, to, points) : null;
  function update(fast) {
    const d = !fast && original != null ? original : pathFor(from, to, points, fast);
    hit.setAttribute('d', d);
    wire.setAttribute('d', d);
  }
  update(false);
  return { ...pair, g, wire, tone, update };
}

// 同一对方可以既有演化又有对照。沿有向线的反侧另起弧，两端同样留白。
function parallelArc(p, q) {
  const dx = q.x - p.x, dy = q.y - p.y, length = Math.hypot(dx, dy);
  if (!length) return '';
  const side = p.level === 0 && q.frame ? Math.sign(dx * dy) || 1 : 1;
  const bend = side * Math.min(96, Math.max(36, length * .23)) / length;
  const x = (p.x + q.x) / 2 + dy * bend, y = (p.y + q.y) / 2 - dx * bend;
  function end(point) {
    const vx = x - point.x, vy = y - point.y;
    const scale = point.w ? Math.min((point.w / 2 + 3) / Math.abs(vx), (point.h / 2 + 3) / Math.abs(vy))
      : (point.r + 3) / Math.hypot(vx, vy);
    return `${point.x + vx * scale} ${point.y + vy * scale}`;
  }
  return `M${end(p)}Q${x} ${y} ${end(q)}`;
}

function comparison(parent, record, from, to, parallel, points, names, active) {
  const {a, b, tag} = record;
  const summary = `并列对照：${names.get(a)} 与 ${names.get(b)}${tag ? ' · ' + tag : ''}（不计代次）`;
  const g = draw(parent, 'g', {
    class: `comparison${a === active || b === active ? ' current' : ''}`, 'data-a': a, 'data-b': b,
    role: 'button', tabindex: 0, 'aria-label': summary,
  });
  draw(g, 'title', {}, summary);
  const hit = draw(g, 'path', { class: 'comparison-hit' });
  const line = draw(g, 'path', { class: 'comparison-line' });
  function update(fast) {
    const d = parallel ? parallelArc(parallel.from, parallel.to) : pathFor(from, to, points, fast);
    hit.setAttribute('d', d);
    line.setAttribute('d', d);
  }
  update(false);
  return {from, to, update, g, line, record};
}

// sceneVersion 是 app 的不可变工程快照。切库、编辑、撤销或恢复会换快照，
// 点读只换选中项和对照线。无版本契约的调用仍走完整 paint。
const sameList = (a,b) => a===b || (a?.length===b?.length && a?.every((v,i)=>v===b[i]));
export function canReuse(prev,next) {
  if (!prev?.phone || !next.phone || !next.sceneVersion || prev.sceneVersion!==next.sceneVersion ||
      prev.focus || next.focus || next.districts || prev.districts) return false;
  return ['libraryId','scope','mode','atlas','familyRoot','panorama','lines','showZones','freeBoard','readOnly']
    .every(key=>prev[key]===next[key]) && sameList(prev.nodes,next.nodes) && sameList(prev.visible,next.visible) &&
    sameList(prev.edges,next.edges) && sameList(prev.layoutEdges,next.layoutEdges);
}

export function paint(world, model, marker, portrait = false) {
  const names = new Map(model.nodes.map(n => [n.n, n.name]));
  const all = arrange(model.nodes, model.positions, model.mode, model);
  if (portrait) for (const p of all.values()) [p.x, p.y] = [-p.y, p.x];
  const visible = new Map();
  for (const n of model.visible) if (all.has(n)) visible.set(n, all.get(n));
  const points = new Map(visible), selected = new Set(model.selected), reviewed = new Set(model.reviewed);
  const focus = model.focus && model.active != null ? lineage(model.active, model.edges) : null;
  const zones = new Map(), owners = new Map(), nodes = new Map(), relations = new Map(), districts = new Map();
  const batch = document.createDocumentFragment();
  const paper = draw(batch,'g',{class:'districts'});
  const underlay = draw(batch,'g',{class:'region-paper'});
  const background = model.freeBoard ? draw(batch,'g',{class:'zone-backgrounds'}) : null;
  const comparisonLayer = draw(batch, 'g', { class: 'comparisons' });
  const edgeLayer = draw(batch, 'g', { class: 'wires' });
  const regionHeaders = draw(batch,'g',{class:'region-headers'});
  const zoneLayer = draw(batch, 'g', { class: 'zones' });
  const nodeLayer = draw(batch, 'g', { class: 'nodes' });
  if(model.districts)for(const {frame:d} of visible.values()){
    if(!d||districts.has(d.id))continue;
    const members=d.members.filter(n=>visible.has(n));
    if(members.length < 2)continue;
    districts.set(d.id,district(paper,{...d,members},model.active,d.head>60));
  }
  for (const zone of model.showZones ? model.zones : []) {
    let box = getZoneBounds(zone, visible, names);
    if (!box) continue;
    const members = zone.members.filter(n => visible.has(n));
    let proxy = null;
    if (zone.collapsed) {
      const w = Math.max(144, Math.min(282, 84 + Array.from(zone.name).length * 15)), h = 48;
      const x = box.x + box.w / 2, y = box.y + box.h / 2;
      box = { x: x - w / 2, y: y - h / 2, w, h };
      proxy = { x, y, w, h, r: 0, n: zone.id };
      for (const n of members) points.delete(n);
      points.set(zone.id, proxy);
    }
    const controls = section(zoneLayer, zone, box, members.length, members.every(n => selected.has(n)), background);
    const record = { zone, ...controls, box, fitBox:box, proxy, members };
    zones.set(zone.id, record);
    for (const n of members) owners.set(n, record);
  }
  const endpoint = n => points.get(n) ?? owners.get(n)?.proxy;
  const pairs = new Map(), incoming = new Map(), info = new Map();
  for (const e of model.edges) {
    const details = relationInfo(e,names);
    info.set(e,details);
    if (!incoming.has(e.b)) incoming.set(e.b, new Set());
    incoming.get(e.b).add(tonesByInk[details.ink]);
    const from = endpoint(e.a), to = endpoint(e.b);
    if (!from || !to || from === to) continue;
    // 两个区之间的多条原始关系共享一条代理线，原方号保留用于查证。
    const key = JSON.stringify([from.n, to.n]);
    if (!pairs.has(key)) pairs.set(key, { from, to, edges: [] });
    pairs.get(key).edges.push(e);
  }
  const obstacles = model.freeBoard ? points : routingPoints(points, zones);
  const comparisons = [];
  function addComparison(item,active) {
    const from = endpoint(item.a), to = endpoint(item.b);
    if (!from || !to || from === to) return;
    const parallel = pairs.get(JSON.stringify([from.n, to.n])) ?? pairs.get(JSON.stringify([to.n, from.n]));
    comparisons.push(comparison(comparisonLayer, item, from, to, parallel, obstacles, names, active));
  }
  for (const item of model.comparisons ?? []) addComparison(item,model.active);
  let records = model.comparisons;
  const incident = new Map();
  let shown=0;
  const ordered = [...pairs.values()];
  if (model.familyRoot && !model.districts) {
    // 让演化线在交点处优先响应，其次才是拆方参照。
    const priority = pair => Number(pair.edges.some(isStep));
    ordered.sort((a,b) => priority(a) - priority(b));
  }
  for (const pair of ordered) {
    const edge = route(edgeLayer, pair, obstacles, info, focus, selected, marker);
    if (model.phone) for (const {a,b} of pair.edges) for (const n of [a,b]) {
      if (!incident.has(n)) incident.set(n,[]);
      incident.get(n).push(edge);
    }
    if(model.panorama){
      const match=pair.edges.some(e=>e.a===model.active||e.b===model.active);
      const show=model.lines==='all'||match||pair.edges.some(isStep)||(focus&&pair.edges.some(e=>focus.links.has(e)));
      if(!show){edge.g.style.display='none';edge.g.setAttribute('tabindex','-1')}
      else if(match)edge.g.classList.add('traced');
    }
    if(!edge.g.style.display)shown+=edge.edges.length;
    relations.set(edge.g, edge);
  }
  for (const [n, p] of points) {
    if (typeof n !== 'number') continue;
    const tones = incoming.get(n);
    const tone = p.root?'red':!tones || (p.atlas && tones.has('jade') && tones.size === 1) ? 'jade' : tones.has('red') ? 'red' : tones.has('gold') && !tones.has('blue') ? 'gold' : 'blue';
    const name = names.get(n);
    const g = stamp(nodeLayer, p, name, tone, selected.has(n), reviewed.has(n), focus && !focus.nodes.has(n), model.active === n, model.readOnly);
    if(p.frame){g.dataset.inFrame=p.frame.id;if(p.lead)g.classList.add('representative')}
    const node={g,p,tone,box:nodeBounds(p,name)};
    if(!model.atlas){
      const pin=model.labelPins?.[`${model.mode}-${n}`];
      if(pin){
        for(const text of g.querySelectorAll('.name'))text.remove();
        g.classList.add('outside');
        draw(g,'text',{class:'name',transform:translate(...pin),'text-anchor':'middle','font-size':18,'data-label-dx':pin[0],'data-label-dy':pin[1],'data-label-pinned':'true'},name);
        node.label={x:pin[0],y:pin[1],rx:[...name].length*9,ry:10};
      }
    }
    nodes.set(n,node);
  }
  // 重叠时，刚拖放的方仍可在原位置拾起。不要因此改动布局顺序或坐标。
  if (model.freeBoard) {
    for (const n of selected) {
      const node = nodes.get(n);
      if (node) nodeLayer.append(node.g);
    }
  }
  world.replaceChildren(batch);
  const scene = { all, visible, points, selected, zones, owners, nodes, names, relations, comparisons, endpoint, portrait, districts, shown, active:model.active };
  if (model.atlas || (background && zones.size) || model.regions?.length) {
    const labels = model.atlas ? atlasLabels(scene, model, draw) : null;
    let lastScale;
    scene.label=(camera,view,dirty)=>{
      if (camera.s===lastScale && !dirty) return;
      const resized = camera.s!==lastScale;
      lastScale = camera.s;
      for(const d of districts.values()) d.resize(camera.s);
      labels?.(camera,dirty);
      if (background && zones.size) {
        scene.refreshZones = () => updateZones(scene,camera.s);
        scene.refreshZones();
      }
      if (resized && model.regions?.length) {
        scene.refreshRegions = () => {
          paintRegions(underlay,regionHeaders,scene,model,camera,view,draw);
        };
        scene.refreshRegions();
      }
    };
  }
  if (model.phone) scene.reselect = next => {
    const dirty = new Set([...selected, ...next.selected, scene.active, next.active]);
    selected.clear();
    for (const n of next.selected) selected.add(n);
    scene.active=next.active;
    const routes=new Set();
    for (const n of dirty) {
      for (const edge of incident.get(n)??[]) routes.add(edge);
      const node=nodes.get(n);
      if (!node) continue;
      node.g.classList.remove('search-located');
      node.g.classList.toggle('picked',selected.has(n));
      node.g.classList.toggle('active',n===next.active);
      node.g.setAttribute('aria-pressed',selected.has(n));
    }
    if (model.freeBoard) for (const n of selected) {
      const node=nodes.get(n);
      if (node) nodeLayer.append(node.g);
    }
    for (const {g,wire,edges} of routes) {
      wire.classList.toggle('strong',edges.some(e=>selected.has(e.a)||selected.has(e.b)));
      if (!model.panorama) continue;
      const match=edges.some(e=>e.a===next.active||e.b===next.active);
      g.classList.toggle('traced',match);
      const show=model.lines==='all'||match||edges.some(isStep);
      if (show===!g.style.display) continue;
      scene.shown+=show ? edges.length : -edges.length;
      g.style.display=show?'':'none';
      g.setAttribute('tabindex',show?'0':'-1');
    }
    for (const z of zones.values()) {
      const picked=z.members.every(n=>selected.has(n));
      z.g.classList.toggle('selected',picked);
      z.frame?.classList.toggle('selected',picked);
    }
    if (!sameList(records,next.comparisons)) {
      records=next.comparisons;
      comparisonLayer.replaceChildren();
      comparisons.length=0;
      for (const item of records??[]) addComparison(item,next.active);
    } else for (const {g,record} of comparisons) {
      g.classList.toggle('current',record.a===next.active||record.b===next.active);
    }
    return dirty;
  };
  return scene;
}

// 旧工作区保留手势起点的边界以判定投放；自由画布上的标注随成员一起移动。
export function startMotion(scene, ids, zoneId) {
  const original = new Map();
  const elements = [];
  const endpoints = new Set();
  for (const n of ids) {
    const p = scene.all.get(n);
    if (!p) continue;
    original.set(n, { x: p.x, y: p.y });
    const node = scene.nodes.get(n);
    if (node) {
      elements.push({ g: node.g, x: p.x, y: p.y });
      endpoints.add(p);
    }
  }
  const zone = scene.zones.get(zoneId);
  if (zone) {
    const { box, g, proxy } = zone;
    elements.push({ g, x: box.x, y: box.y });
    if (zone.frame) elements.push({g:zone.frame, x:box.x, y:box.y});
    if (proxy) endpoints.add(proxy);
  }
  const routes = [...scene.relations.values(), ...scene.comparisons].filter(e => endpoints.has(e.from) || endpoints.has(e.to));
  for (const { g } of elements) g.classList.add('moving');
  const anchor = zone ? { x: zone.box.x + zone.box.w / 2, y: zone.box.y + zone.box.h / 2 } : original.get(ids[0]);
  const stationary = [...scene.points.values()].filter(p => !endpoints.has(p));
  function shift(dx, dy, fast = true) {
    for (const [n, origin] of original) {
      const p = scene.all.get(n);
      p.x = origin.x + dx;
      p.y = origin.y + dy;
    }
    if (zone?.proxy) {
      zone.proxy.x = anchor.x + dx;
      zone.proxy.y = anchor.y + dy;
    }
    for (const { g, x, y } of elements) {
      g.setAttribute('transform', translate(x + dx, y + dy));
      if (!fast) g.classList.remove('moving');
    }
    for (const e of routes) e.update(fast);
    if (!zone) scene.refreshZones?.();
    scene.refreshRegions?.();
  }
  return { original, anchor, stationary, shift };
}
