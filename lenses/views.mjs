import { buildChain, buildOrbit, cap, indexEdges, orbitPath, relationInfo, shorten, withFlatOffsets } from './diagrams.mjs';
import { mountViewport } from './viewport.mjs';
import './views.css';
import { mountStrata } from '../strata/strata.mjs';
import { generations, filterLinks, isStep, keyOf, shortLevel, levelTitle, rankTitle, orbitStyle } from './generation.mjs';
import { tone } from '../strata/paint.mjs';

let serial = 0;
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const icons = {
  spatial: 'M12 3 2 8l10 5 10-5-10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5',
  guide:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 7v1m0 3v6',
  hand:'M7 13V6a1.6 1.6 0 0 1 3.2 0v5-7a1.6 1.6 0 1 1 3.2 0v7-6a1.6 1.6 0 1 1 3.2 0v7-4a1.7 1.7 0 0 1 3.4 0v7a7 7 0 0 1-12 5L3 13c-1-2 1-3 2-2l2 2',
  exit: 'M20 12H4m6 6-6-6 6-6', prev: 'M8 4 3 9l5 5M3 9h11a6 6 0 1 1 0 12',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5ZM12 15v2',
  unlock: 'M7 10V7a5 5 0 0 1 10 0M5 10h14v11H5ZM12 15v2',
  in: 'M4 12h16M12 4v16', out: 'M4 12h16', fit: 'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5M9 9h6v6H9z',
};
const icon = id => `<svg class="ln-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[id]}"/></svg>`;
const tool = (act, title) => `<button type="button" data-act="${act}" title="${title}" aria-label="${title}">${icon(act)}</button>`;
const button = (act, label, attrs = '') => `<button type="button" data-act="${act}" ${attrs}>${icons[act] ? icon(act) : ''}${label}</button>`;
const option = (value, text, selected) => `<option value="${value}"${selected ? ' selected' : ''}>${text}</option>`;
const chainLegend = `<span><i style="--ln-key:var(--ln-add)"></i>演化</span><span><i style="--ln-key:var(--ln-mix)"></i>合方</span><span><i class="ln-dashed ln-no-arrow" style="--ln-key:var(--ln-base)"></i>方干参照</span>`;

function orbitLegend(edges,roles){
  const present=new Set(edges.map(e=>roles.get(keyOf(e))?.split(' · ')[0]));
  return [['演化','演化'],['合方','合方'],['基础参照','方干参照'],['拆方','方干拆解'],['另解','另解']]
    .filter(([role])=>present.has(role)).map(([role,text])=>{
      const {ink,arrow,dashed}=orbitStyle(role);
      return `<span><i class="${dashed?'ln-dashed':''} ${arrow?'':'ln-no-arrow'}" style="--ln-key:var(--ln-${ink})"></i>${text}</span>`;
    }).join('');
}

function definitions(prefix) {
  return ['add', 'mix'].map(kind =>
    `<marker id="${prefix}-${kind}" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto"><path fill="var(--ln-${kind})" d="M0 0L10 5 0 10 2 5Z"/></marker>`
  ).join('');
}

function orbitBackground(layout, rings, shownLevels) {
  let markup = '';
  for (const { level, cx, cy, rx, ry } of rings) {
    const color = tone(level);
    markup += `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${color}" fill-opacity="${level ? .009 : .054}" stroke="${color}" stroke-width="${level ? 1 : 1.5}" stroke-opacity="${level ? .27 : .54}"/>`;
    if (!level) continue;
    let ticks = '';
    for (let a = 0; a < 360; a += 4) {
      const z = a * Math.PI / 180, r = a % 20 ? 3 : 7;
      const x = Math.cos(z), y = Math.sin(z);
      ticks += `M${cx + rx*x} ${cy + ry*y}l${r*x} ${r*y}`;
    }
    markup += `<path d="${ticks}" stroke="${color}" opacity=".23"/>`;
  }
  for (const t of layout.trays||[]) if(shownLevels.has(t.level))
    markup += `<text class="ln-cap" x="${t.x}" y="${t.y}">${levelTitle(t.level,layout.generic)}</text>`;
  return markup;
}

function starNode(p, name, selected, dim, local) {
  const { n, x, y, r, core, level, reach } = p;
  const color = tone(level), filled = selected || core, paper = 'var(--ln-paper)';
  const title = `${escape(name)} · ${local?branchName(level):rankTitle(p)} · 可达下游 ${reach} 方`;
  return `<g class="ln-node${dim ? ' ln-dim' : ''}" transform="translate(${x} ${y})" data-id="${n}" data-level="${level}" data-manual="${!local&&p.manual}" data-reach="${reach}" role="button" tabindex="0" aria-label="${title}" aria-pressed="${selected}">
    <title>${title}</title>
    ${filled ? `<circle r="${r+6}" fill="${paper}" stroke="${color}" stroke-width="1.7" ${selected ? 'stroke-dasharray="4 3"' : ''}/>` : ''}
    <circle r="${Math.max(22, r+3)}" fill="transparent"/>
    <circle class="ln-rim" r="${r}" fill="${filled ? color : paper}" stroke="${color}" stroke-width="2"/>
    ${p.manual&&!local?`<rect x="${-r*.43}" y="${-r*.43}" width="${r*.86}" height="${r*.86}" fill="${filled ? paper : color}"/>`:`<circle r="${r*.46}" fill="${filled ? paper : color}"/>`}
    <text class="ln-name" x="${p.labelX-x}" y="${p.labelY-y+6}" text-anchor="${p.labelAnchor}" ${filled ? `style="--ln-text:${color};font-weight:800"` : ''}>${escape(shorten(name, 15))}</text>
  </g>`;
}

function chainNode(p, name) {
  const { n, x, y, w, h, k, label, caption, details } = p;
  const kind = p.ink ?? 'soft';
  const title = `${escape(name)}（${n}） · ${k ? '锁定时单击看方笺，双击换中心' : '查看中心方笺'}${details ? ' · ' + escape(details) : ''}`;
  return `<g class="ln-node" transform="translate(${x} ${y})" data-id="${n}" data-generation="${k}" role="button" tabindex="0" aria-pressed="${!k}" aria-label="${title}">
    <title>${title}</title>
    ${k ? '' : `<rect x="${-w/2-5}" y="${-h/2-5}" width="${w+10}" height="${h+10}" rx="${h/2+5}" fill="none" stroke="var(--ln-accent)" stroke-opacity=".55" stroke-dasharray="4 4"/>`}
    <rect class="ln-rim" x="${-w/2}" y="${-h/2}" width="${w}" height="${h}" rx="${k ? 8 : h/2}" fill="var(--ln-${k ? 'card' : 'accent'})" stroke="var(--ln-${k ? kind : 'accent'})" stroke-opacity=".67" stroke-width="1.35"/>
    <text class="ln-name" y="${caption ? -4 : 5.8}" text-anchor="middle">${escape(label)}</text>
    ${caption ? `<text class="ln-relation" y="18" text-anchor="middle" fill="var(--ln-${kind})">${escape(caption)}</text>` : ''}
  </g>`;
}

function wireHit(d) {
  return `<path class="ln-wire-hit" d="${d}" fill="none" stroke="transparent" stroke-width="12" vector-effect="non-scaling-stroke"/>`;
}

function chainWire({ edge, d, long, relation }, prefix, clickable, context) {
  const { a, b, t } = edge;
  const { ink, arrow, role, label } = relation;
  const marker = arrow ? ` marker-end="url(#${prefix}-${ink})"` : '';
  const action = clickable ? `data-chain-edge="${a}/${b}" role="button" tabindex="0" aria-label="查看关系：${escape(label)}"` : '';
  return `<g class="ln-connection" ${action}><title>${escape(label)}</title>
    <path class="ln-wire${arrow ? '' : ' ln-reference'}" data-from="${a}" data-to="${b}" data-type="${escape(t)}" data-role="${role}" ${long ? 'data-skip="true"' : ''} d="${d}" stroke="var(--ln-${ink})" stroke-width="${long ? 1.5 : 2}" opacity="${long ? .52 : .9}"${marker}/>
    ${clickable || context ? wireHit(d) : ''}</g>`;
}

function columnHead(col, state, phone) {
  const { k, x, ids, full, available } = col;
  const direct = Math.abs(k) === 1, side = k < 0 ? '上游' : '下游';
  const label = !k ? '本方' : direct ? `直接${side}` : `${side} ${Math.abs(k)} 步`;
  const count = !k ? '当前中心' : !full ? '暂无记录' : direct ? `${full} 方` : `${ids.length} / ${full} 方`;
  if (phone) {
    const expandable = !direct && available > cap;
    const open = state.expanded.has(k);
    const text = expandable ? `${count} · ${open ? '收起' : '展开'}` : ids.length < full ? '先展开相邻列' : count;
    const action = expandable ? `class="ln-expand" role="button" tabindex="0" data-expand="${k}" aria-expanded="${open}" aria-label="${label}，${text}"` : '';
    return `<g transform="translate(${x} 0)" text-anchor="middle"><g data-heading ${action}>
      ${expandable ? '<rect x="-71" width="142" height="54" rx="6" fill="transparent"/>' : ''}
      <text class="ln-column" y="21" ${!k ? 'style="fill:var(--ln-accent)"' : ''}>${label}</text>
      <text ${expandable ? '' : 'class="ln-cap"'} y="43">${text}</text></g></g>`;
  }
  let hint = '';
  if (!direct && available > cap) {
    const expanded = state.expanded.has(k);
    const action = expanded ? '收起本列' : `另有 ${available - cap} 方 · 展开`;
    hint = `<g class="ln-expand" role="button" tabindex="0" data-expand="${k}" aria-expanded="${expanded}" aria-label="${label}，${action}"><rect x="${x-85}" y="63" width="170" height="44" rx="6" fill="transparent"/><text x="${x}" y="89">${action} ${expanded ? '↑' : '↓'}</text></g>`;
  } else if (ids.length < full) hint = `<text class="ln-cap" x="${x}" y="86">先展开相邻一列</text>`;
  return `<g text-anchor="middle"><text class="ln-column" x="${x}" y="32" ${!k ? 'style="fill:var(--ln-accent)"' : ''}>${label}</text>
    <text class="ln-cap" x="${x}" y="59">${count}</text>${hint}</g>`;
}

const branchName=k=>k===0?'主方':`向外 ${k} 级`;
export function mountLenses(host, { go, chainGo, preview, chainEdge, compare, detail, exit, status, guide, chooseScope, pickGroup, context }) {
  const prefix = `jf-lens-${++serial}`;
  const root = host.ownerDocument.createElement('div');
  root.className = 'jf-lenses';
  root.innerHTML = `<div class="ln-bar" role="group" aria-label="图谱阅读工具">
      <div class="ln-first">${button('exit', '<span>返回画布</span>', 'aria-label="返回画布" title="返回画布"')}${button('lock', '<span>锁定中心</span>', 'hidden aria-label="锁定中心"')}<strong class="ln-title"></strong><span class="ln-count"></span></div>
      <div class="ln-filters"></div><div class="ln-switch"></div></div>
    <div class="ln-levels"></div>
    <div class="ln-surface"><svg class="ln-graph" role="group"><defs>${definitions(prefix)}</defs><g class="ln-world"></g></svg><div class="ln-empty" role="status"></div><div class="ln-strata" hidden></div></div>
    <div class="ln-footer"><div class="ln-belt"><div class="ln-legend"></div><div class="ln-comparisons" role="group" aria-label="本方的并列对照，不计代次"></div><span class="ln-hint"></span></div>
      <div class="ln-tools">${tool('out', '缩小')}<button type="button" data-act="actual" title="原大显示并定位当前方" aria-label="原大显示并定位当前方">100%</button>${tool('in', '放大')}${tool('fit', '适应画布')}</div>
    </div>`;
  host.replaceChildren(root);
  const find = selector => root.querySelector(selector);
  const surface = find('.ln-surface'), world = find('.ln-world'), title = find('.ln-title');
  const filters = find('.ln-filters'), levels = find('.ln-levels'), empty = find('.ln-empty');
  const comparisons = find('.ln-comparisons');
  const belt = find('.ln-belt'), toggle = find('.ln-switch');
  const isPhone = () => root.ownerDocument.documentElement.classList.contains('phone');
  let phone = isPhone();
  const lock = find('[data-act="lock"]');
  const viewport = mountViewport(surface, world, find('[data-act="actual"]'), activate, context, e => {
    const node = e.target.closest('[data-id]');
    if (node) return { n: +node.dataset.id };
    const wire = e.target.closest('.ln-connection')?.querySelector('.ln-wire');
    if (wire) return { a: +wire.dataset.from, b: +wire.dataset.to };
  });
  let kind, model, names, visible, active, star, graph, orbitKey, libraryId, generic = false, flatKey;
  const layouts = new Map();
  const state = { up: 2, down: 2, locked: true, preview: null, orbitGlobal: false, history: [], expanded: new Set(), skip: false, focus: false, level: 'all', masked: false, spatial: false, hand: false, spread: 1 };
  let spatial, tierData, edgeMode='main', pathCache=new Map(), flatStar, flatScene;
  let reenter = false;
  const visibility = new MutationObserver(() => { if (host.hidden) { reenter = true; viewport.enabled(false); spatial?.suspend(); } });
  visibility.observe(host, { attributes: true, attributeFilter: ['hidden'] });

  function edgePath(edge, d) {
    const { a, b, t } = edge;
    const { label, ink, arrow } = relationInfo(edge, names);
    const role=tierData.roles.get(keyOf(edge));
    const style=role?orbitStyle(role):{ink,arrow,dashed:!arrow};
    const marker=style.arrow?` marker-end="url(#${prefix}-${style.ink})"`:'';
    const opacity=style.secondary?.28:role==='基础参照'?.55:.67;
    return `<g class="ln-connection"><title>${escape(label)}</title><path class="ln-wire${role==='基础参照'?' ln-reference':''}" data-from="${a}" data-to="${b}" data-type="${escape(t)}" data-role="${escape(role)}" d="${d}" stroke="var(--ln-${style.ink})" stroke-width="1.65" opacity="${opacity}" ${style.dashed?'stroke-dasharray="7 6"':''}${marker}/>${context?wireHit(d):''}</g>`;
  }

  function makeFlatScene(points, edges, rings, totalByLevel) {
    const paths = edges.map(e => {
      const key=keyOf(e),p=points.get(e.a),q=points.get(e.b);
      let d=pathCache.get(key);
      if(!d){
        // 全库图会反复选方，路径只按排布计算，避免每次点选都进行全图绕障。
        if(star.points.size>180){
          const dx=q.x-p.x,dy=q.y-p.y,len=Math.hypot(dx,dy)||1;
          const bx=(p.x+q.x)/2-dy*.06,by=(p.y+q.y)/2+dx*.06;
          d=`M${p.x+dx*(p.r+4)/len} ${p.y+dy*(p.r+4)/len}Q${bx} ${by} ${q.x-dx*(q.r+5)/len} ${q.y-dy*(q.r+5)/len}`;
        }else d=orbitPath(p,q,flatStar.points,null);
        pathCache.set(key,d);
      }
      return edgePath(e,d);
    }).join('');
    const stars = [...points.values()].map(p => starNode(p, names.get(p.n), false, false, model.localFamily)).join('');
    world.innerHTML = orbitBackground(star, rings, totalByLevel) + paths + stars;
    const nodes = new Map([...world.querySelectorAll('.ln-node')].map(el=>[+el.dataset.id,el]));
    const wires = [...world.querySelectorAll('.ln-wire')];
    return { layout:flatStar, level:state.level, nodes, wires, edges, trace:indexEdges(edges) };
  }

  // 同一排布只保留一组 SVG。切到立体时隐藏平面；点选只替换原、新两枚星标。
  function updateFlat(points, edges, rings, totals, focus) {
    if (flatScene?.layout !== flatStar || flatScene.level !== state.level || flatScene.nodes.size !== points.size
        || flatScene.edges.length !== edges.length || edges.some((e,i)=>e!==flatScene.edges[i])
        || [...points.keys()].some(n=>!flatScene.nodes.has(n))) {
      flatScene = makeFlatScene(points, edges, rings, totals);
    }
    const scene = flatScene;
    if (scene.active === active && scene.focus === focus) return;
    const up = focus && scene.trace.walk(active, true), down = focus && scene.trace.walk(active, false);
    for (const [n, el] of scene.nodes) {
      const faded = !!focus && n!==active && !up.depth.has(n) && !down.depth.has(n);
      if (scene.active !== active && (n === active || n === scene.active)) {
        el.insertAdjacentHTML('afterend',starNode(points.get(n), names.get(n), n===active, faded, model.localFamily));
        const next = el.nextElementSibling;
        el.remove();
        scene.nodes.set(n,next);
        if (n===active) world.append(next);
      } else el.classList.toggle('ln-dim', faded);
    }
    edges.forEach((e,i)=>{
      const wire=scene.wires[i];
      wire.classList.toggle('ln-bright',e.a===active||e.b===active);
      wire.classList.toggle('ln-faded',!!focus && !up.links.has(e) && !down.links.has(e));
    });
    scene.active = active;
    scene.focus = focus;
  }

  function drawOrbit(reset, moved) {
    const layout = state.spatial ? star : flatStar;
    const shown = p => visible.has(p.n) && (state.level === 'all' || (p.level >= 0 && p.level <= +state.level));
    const list = [...layout.points.values()].filter(shown);
    const points = new Map(list.map(p => [p.n, p]));
    const selected = points.get(active);
    const rings = star.rings.filter(r => state.level === 'all' || r.level <= +state.level);
    const focus = !!selected && state.focus;
    const sourceLinks=model.localFamily?graph.edges:filterLinks(graph.edges,tierData.roles,edgeMode,active).filter(e=>!state.masked||isStep(e));
    const edges = sourceLinks.filter(e => points.has(e.a) && points.has(e.b));
    const totalByLevel=new Map(), manualByLevel=new Map();
    for(const p of list){
      totalByLevel.set(p.level,(totalByLevel.get(p.level)||0)+1);
      if(p.manual&&!model.localFamily)manualByLevel.set(p.level,(manualByLevel.get(p.level)||0)+1);
    }
    if (!state.spatial) updateFlat(points, edges, rings, totalByLevel, focus);
    else if (flatScene?.layout !== flatStar) { flatScene = null; world.replaceChildren(); }
    empty.textContent = list.length || state.spatial ? '' : '当前范围内没有方剂';
    title.textContent = state.spatial?'立体星轨':'平面星轨';
    find('.ln-count').textContent = `${points.size} 方 · ${edges.length} 线`;
    const options = star.rings.map(r => option(r.level, r.level ? `至第 ${r.level+1} 层` : '仅第 1 层', String(r.level) === state.level));
    const changeMode=button('spatial',phone ? (state.spatial?'平面':'立体') : (state.spatial?'返回平面':'立体分层'),`aria-pressed="${state.spatial}" title="切换平面星轨与可旋转的三维视图"`);
    toggle.innerHTML=phone?changeMode:'';
    filters.innerHTML = (model.scopeControls || button('orbitRange', state.orbitGlobal?'切回工作区':'查看全库',`aria-pressed="${state.orbitGlobal}"`))
      + (model.localFamily?'':`<select data-depth="level" aria-label="星轨层数" ${options.length ? '' : 'disabled'}>${option('all','全部层级',state.level==='all')}${options.join('')}</select>`
      + `<select data-depth="links" aria-label="选择关系范围">${[['main',state.masked||generic?'演化主线':'演化主线＋方干参照'],['local','主线＋本方拆解'],['all','全部关系']].map(([v,t])=>option(v,t,edgeMode===v)).join('')}</select>`)
      + button('focus', focus?'取消高亮':'高亮源流',`aria-pressed="${!!focus}" ${selected?'':'disabled'}`)
      + (phone?'':changeMode);
    const keys=[...rings.map(r=>r.level),-2,-1].filter(k=>totalByLevel.has(k));
    const note=model.localFamily?'方群按距主方的最短步数排列，不使用手动层级':manualByLevel.size?'方形标记为手动设层':'';
    levels.innerHTML=(state.spatial?'':keys.map(k=>{
      const manual=manualByLevel.get(k),label=model.localFamily?branchName(k):manual?`第 ${k+1} 层`:shortLevel(k,generic);
      return `<span data-rank="${k}" style="--ln-ring:${tone(k)}" title="${label}${k<0?'，不计代次':''}">${label} <b>${totalByLevel.get(k)}</b>${manual?`（手动 ${manual}）`:''}</span>`;
    }).join(''))+(note?`<small>${note}</small>`:'');
    const maskLabel=state.masked?'显示方干线':'隐藏方干线';
    const controls=state.spatial
      ? button('hand',phone?(state.hand?'旋转':'平移'):state.hand?'退出手形':'手形平移',`aria-pressed="${state.hand}" title="${state.hand?'退出手形，恢复旋转和点选':'拖动平移整张星图'}"`)
        +button('top','俯视')+`<label class="ln-spread">层距 <input data-spread type="range" min="0.55" max="2" step="0.05" value="${state.spread}" aria-label="立体层间距"></label>`
      : '';
    find('.ln-legend').innerHTML=button('guide',model.localFamily?'归族依据':'分层依据')+(model.localFamily?'':button('mask',maskLabel,`aria-pressed="${state.masked}"`))+controls+orbitLegend(edges,tierData.roles);
    const gesture = phone ? `单指${state.hand?'平移':'旋转'} · 双指缩放或平移` : state.hand ? '左键拖动平移 · 滚轮缩放' : '左键拖动旋转 · 右键平移 · 滚轮缩放';
    find('.ln-hint').textContent = state.spatial ? gesture : selected ? (model.localFamily?branchName(selected.level):rankTitle(selected)) : '';
    if (state.spatial) {
      spatial ??= mountStrata(find('.ln-strata'), { select: n => go(n), status, context });
      spatial.render({ star, names, edges: graph.edges, displayEdges:sourceLinks, visible, active, focus: state.focus, masked: state.masked, level: state.level, pan: state.hand, localFamily:model.localFamily, offsets:model.offsets }, { fit: reset, belt:phone?belt:null });
      find('[data-act="actual"]').textContent = phone?'重置':'重置视角';
      return;
    }
    if (!flatScene.bounds || reset) {
      const b = world.getBBox();
      flatScene.bounds = b.width && b.height ? { x: b.x-14, y: b.y-10, w: b.width+28, h: b.height+20 } : { x: 0, y: 0, w: star.w, h: star.h };
    }
    viewport.place({ ...flatScene.bounds, center: selected, phone }, reset, moved);
  }

  function showLock() {
    root.dataset.locked = String(state.locked);
    lock.setAttribute('aria-pressed', root.dataset.locked);
    lock.querySelector('path').setAttribute('d', state.locked ? icons.lock : icons.unlock);
    lock.title = state.locked ? '已锁定中心，单击方名只看方笺。点此解锁' : '已解锁，单击方名换中心。点此锁定当前中心';
    const hint = state.locked ? '单击看方笺 · 双击换中心' : '单击方名换中心';
    find('.ln-hint').textContent = hint + (chainEdge ? ' · 点线看关系' : '');
  }

  // 点读只改选中态；不替换 SVG，也不让工具栏增减一行触发镜头重算。
  function showPreview(n) {
    state.preview = n !== active && names.has(n) ? n : null;
    root.dataset.preview = state.preview ?? '';
    const button = find('[data-act="recenter"]');
    button.disabled = state.preview == null;
    button.title = button.disabled ? '先单击邻方查看方笺' : `以${names.get(n)}为中心`;
    const selected = find(`.ln-node[data-id="${state.preview ?? active}"]`);
    const previous = find('.ln-node[aria-pressed="true"]');
    if (previous !== selected) {
      previous?.setAttribute('aria-pressed', 'false');
      previous?.classList.remove('ln-preview');
      selected?.setAttribute('aria-pressed', 'true');
      selected?.classList.toggle('ln-preview', state.preview != null);
    }
  }

  function readSheet(n) {
    showPreview(n);
    preview?.(n);
    viewport.keepCamera();
  }

  function drawChain(reset) {
    const chain = buildChain(graph, names, active, { ...state, compact:phone });
    const { columns, width, height, points, paths, skipCount, bottom } = chain;
    const center = points.get(active);
    const head = columns.map(col => columnHead(col, state, phone)).join('');
    const split = columns.slice(0, -1).map(({ x, w }) => `M${x+w/2} 12V${height-30}`).join('');
    const lines = paths.map(path => chainWire(path, prefix, chainEdge, context)).join('');
    const nodes = [...points.values()].map(p => chainNode(p, names.get(p.n))).join('');
    const note = points.size > 1 ? '' : `<text class="ln-column" text-anchor="middle" x="${center.x}" y="${center.y+76}">尚无上下游记录</text>`;
    const headHeight = phone ? 54 : 108;
    const mask = `<g data-mask><rect width="${width}" height="${headHeight}" fill="var(--ln-paper)"/><path d="M0 ${headHeight}H${width}" stroke="var(--ln-line)"/></g>`;
    world.innerHTML = `<path d="${split}" stroke="var(--ln-line)" stroke-dasharray="2 9"/>` + lines + nodes + note + `<g class="ln-head">${mask}${head}</g>`;
    title.textContent = phone ? names.get(active) : `${names.get(active)} · 演化链`;
    title.title = title.textContent;
    root.dataset.center = active;
    find('.ln-count').textContent = '';
    levels.replaceChildren();
    const select = (key, text) => `<select data-depth="${key}" aria-label="${text}步数">${[1, 2, 3].map(d => option(d, `${text} ${d} 步`, d === state[key])).join('')}</select>`;
    filters.innerHTML = (state.history.length ? button('prev', phone?'':'上一方', `aria-label="上一方" title="返回${escape(names.get(state.history.at(-1)))}"`) : '') + select('up', '上游') + select('down', '下游')
      + (skipCount ? button('skip', `${state.skip ? '收起' : '显示'}旁线 ${skipCount}`, `aria-pressed="${state.skip}" title="同列或跨列的间接关系"`) : '')
      + button('sheet', phone?'详情':'本方详情', `title="查看中心方：${escape(names.get(active))}"`)
      + button('recenter', phone?'换中心':'以此方为中心');
    find('.ln-legend').innerHTML = chainLegend;
    showLock();
    // 返回或收起分支后，右栏不能继续编辑一首图上已无法点读的方。
    if(state.preview!=null&&!points.has(state.preview)){
      state.preview=null;
      preview?.(active);
    }
    showPreview(state.preview);
    viewport.place({ x: 0, y: 0, w: width, h: bottom, center, head: find('.ln-head'), phone }, reset, false);
  }

  function showComparisons() {
    comparisons.replaceChildren();
    if (!compare || !names.has(active)) return;
    const label = root.ownerDocument.createElement('span');
    for (const {a, b} of model.comparisons ?? []) {
      if (active !== a && active !== b) continue;
      const other = active === a ? b : a;
      if (!names.has(other)) continue;
      const item = root.ownerDocument.createElement('button');
      item.type = 'button';
      item.className = 'ln-compare';
      item.dataset.compare = `${a}/${b}`;
      item.textContent = names.get(other);
      item.title = `并列对照：${names.get(active)} 与 ${names.get(other)}（不计代次）`;
      item.setAttribute('aria-label', item.title);
      item.onclick = event => { event.stopPropagation(); compare(a, b); };
      comparisons.append(item);
    }
    if (comparisons.childElementCount) {
      label.textContent = '并列对照';
      comparisons.prepend(label);
    }
    comparisons.scrollLeft = 0;
  }

  function draw(reset, moved = false) {
    if (!model) return;
    const focus = root.ownerDocument.activeElement;
    const data = root.contains(focus) && focus.matches(':focus-visible') && focus.dataset;
    empty.textContent = '';
    const layered = kind === 'orbit' && state.spatial;
    if (root.dataset.spatial !== String(layered)) belt.scrollLeft = 0;
    phone = isPhone();
    if (phone && levels.parentNode !== belt) belt.prepend(levels);
    if (!phone && levels.parentNode !== root) root.insertBefore(levels, surface);
    if (kind !== 'orbit') { toggle.replaceChildren(); flatScene = null; }
    root.dataset.spatial = String(layered);
    find('.ln-strata').hidden = !layered;
    find('.ln-graph').style.display = layered?'none':'';
    const meter=find('[data-act="actual"]');
    meter.title=layered?'重置立体视角':'原大显示并定位当前方';meter.setAttribute('aria-label',meter.title);
    viewport.enabled(!layered);
    if (!layered) spatial?.suspend();
    title.title = '';
    lock.hidden = kind !== 'chain' || !names.has(active);
    if (lock.hidden) {
      delete root.dataset.center;
      delete root.dataset.preview;
      delete root.dataset.locked;
    }
    showComparisons();
    if (kind === 'orbit') drawOrbit(reset, moved);
    else if (names.has(active)) drawChain(reset);
    else {
      world.replaceChildren();
      filters.replaceChildren();
      levels.replaceChildren();
      for (const key of ['.ln-title', '.ln-count', '.ln-hint', '.ln-legend']) find(key).textContent = '';
      empty.textContent = '请选择方剂查看演化链';
    }
    find('.ln-graph').setAttribute('aria-label', title.textContent);
    if (data) {
      const key = ['id', 'expand', 'act', 'depth', 'compare'].find(k => data[k] !== undefined);
      if (key) find(`[data-${key}="${data[key]}"]`)?.focus({ preventScroll: true });
    }
  }

  function recenter(n, push) {
    if (!names.has(n) || active === n) return;
    if (push) state.history.push(active);
    active = n;
    state.preview = null;
    state.expanded.clear();
    if (chainGo) chainGo(n);
    else draw(true);
  }

  function activate(hit, double = false) {
    if (double) {
      if (kind === 'chain' && state.locked) recenter(+hit.dataset.id, true);
      return;
    }
    if (!hit) {
      if (kind === 'orbit' && state.focus) { state.focus = false; draw(false); }
    } else if (hit.hasAttribute('data-chain-edge')) {
      const [a, b] = hit.dataset.chainEdge.split('/').map(Number);
      chainEdge?.(a, b);
    } else if (hit.hasAttribute('data-expand')) {
      const k = +hit.dataset.expand;
      if (state.expanded.has(k)) state.expanded.delete(k);
      else state.expanded.add(k);
      draw(true);
    } else {
      const n = +hit.dataset.id;
      if (kind === 'orbit') {
        state.focus = true;
        go(n);
      } else if (state.locked || n === active) readSheet(n);
      else recenter(n, true);
    }
  }

  const actions = {
    exit: () => { model = null; exit(); },
    lock: () => { state.locked = !state.locked; showLock(); },
    recenter: () => recenter(state.preview, true),
    sheet: () => { showPreview(null); detail(active); },
    in: () => state.spatial && kind === 'orbit' ? spatial.zoom(1.24) : viewport.zoom(1.24),
    out: () => state.spatial && kind === 'orbit' ? spatial.zoom(1 / 1.24) : viewport.zoom(1 / 1.24),
    fit: () => state.spatial && kind === 'orbit' ? spatial.fit() : viewport.fit(),
    actual: () => state.spatial && kind === 'orbit' ? spatial.reset() : viewport.actualSize(),
    spatial: () => { state.spatial = !state.spatial; state.hand = false; draw(state.spatial, true); },
    hand: () => {
      state.hand = !state.hand;
      if (!phone) { draw(false); return; }
      spatial.setPanMode(state.hand);
      const control = find('[data-act="hand"]');
      control.setAttribute('aria-pressed', String(state.hand));
      control.title = state.hand ? '恢复单指旋转' : '拖动平移整张星图';
      control.lastChild.textContent = state.hand ? '旋转' : '平移';
    },
    guide:()=>guide?.(),
    orbitRange: () => { state.orbitGlobal = !state.orbitGlobal; state.level = 'all'; state.focus = false;
      const first = model.visible?.[0] ?? model.nodes[0]?.n;
      if(!state.orbitGlobal && first != null && !model.visible?.includes(active))go(first);
      render(model, {fit:true}); },
    top: () => spatial.top(),
    prev: () => recenter(state.history.pop(), false),
    skip: () => { state.skip = !state.skip; draw(true); },
    focus: () => { state.focus = !state.focus; draw(false); },
    mask: () => { state.masked = !state.masked; draw(false); },
  };
  root.addEventListener('click', e => {
    const scope=e.target.closest('button[data-scope]');
    if(scope&&chooseScope){e.stopPropagation();chooseScope(scope.dataset.scope);return}
    const control = e.target.closest('button[data-act]');
    if (!control || control.disabled) return;
    e.stopPropagation();
    if(control.dataset.act==='families'&&pickGroup){pickGroup();return}
    actions[control.dataset.act]();
  });
  root.addEventListener('change', e => {
    const key = e.target.dataset.depth;
    if (!key) return;
    e.stopPropagation();
    if (key === 'links') {edgeMode=e.target.value;state.masked=false;draw(false);return;}
    if (key === 'level') { state.level = e.target.value; state.focus = false; }
    else { state[key] = +e.target.value; state.expanded.clear(); }
    draw(true);
  });
  root.addEventListener('input', e => {
    if (!e.target.hasAttribute('data-spread')) return;
    state.spread = +e.target.value; spatial?.setSpread(state.spread);
  });

  function render(next, { fit = false } = {}) {
    const newLibrary = libraryId !== next.libraryId || generic !== !!next.generic;
    if (newLibrary) {
      libraryId = next.libraryId;
      generic = !!next.generic;
      edgeMode = generic ? 'all' : 'main';
      state.orbitGlobal = false;
      state.history.length = 0;
      state.expanded.clear();
      state.skip = false;
      state.spread = 1;
      state.up = state.down = 2;
      layouts.clear(); pathCache.clear();
      orbitKey = flatKey = star = flatStar = undefined;
      viewport.reset();
      spatial?.destroy(); spatial = undefined;
    }
    const rangeChanged=next.kind === 'orbit' && next.scope!==model?.scope;
    const newChain = next.kind === 'chain' && next.chainSession !== model?.chainSession;
    const entering = newLibrary || reenter || !model || next.kind !== kind || rangeChanged || newChain;
    const changed = entering || model.active !== next.active;
    if (!changed && !fit && kind === 'chain' && names.has(active) && next.catalog === model.catalog
        && next.allEdges === model.allEdges && next.comparisons === model.comparisons) {
      model = next;
      showPreview(next.preview);
      return;
    }
    reenter = false;
    kind = next.kind;
    model = next;
    root.dataset.lens = kind;
    names = new Map(next.catalog.map(node => [node.n, node.name]));
    if (entering) {
      filters.scrollLeft = belt.scrollLeft = 0;
      state.locked = true;
      state.focus = false;
      state.masked = false;
      state.level = 'all';
      state.hand = false;
    }
    if (kind === 'orbit') {
      if(next.scopeControls)state.orbitGlobal=false;
      visible = new Set(state.orbitGlobal ? next.catalog.map(n => n.n) : next.visible ?? next.nodes.map(node => node.n));
      graph = indexEdges(state.orbitGlobal ? next.allEdges : next.edges);
      active = next.active;
      tierData=next.tiers??generations(next.catalog,next.allEdges,{generic});
      // 全库定代，按工作区或全库分别排版。范围内的显示筛选不改变方位。
      const records = state.orbitGlobal ? next.catalog : next.nodes;
      const links = state.orbitGlobal ? next.allEdges : next.edges;
      const key = JSON.stringify([model.scope,model.localFamily,records.map(r=>{const t=tierData.ranks.get(r.n);return [r.n,r.name,t.level,t.reach,!!t.manual]}),links.map(e=>[e.a,e.b,e.t,tierData.roles.get(keyOf(e))])]);
      if (key !== orbitKey) {
        star = layouts.get(key);
        if (!star) {
          star = buildOrbit(records, links,tierData);
          if (layouts.size > 3) layouts.delete(layouts.keys().next().value);
          layouts.set(key, star);
        }
        orbitKey = key;
        flatKey=undefined;
        state.level = 'all';
        fit = true;
      }
      const offsetKey=JSON.stringify(next.offsets?.flat ?? {});
      if (flatKey !== offsetKey) {
        flatStar = withFlatOffsets(star,next.offsets?.flat);
        flatKey = offsetKey;
        pathCache.clear();
      }
      const level = star.points.get(active)?.level;
      if (changed && state.level !== 'all' && (level < 0 || level > +state.level)) { state.level = 'all'; fit = true; }
    } else {
      graph = indexEdges(next.allEdges);
      state.preview = names.has(next.preview)&&next.preview!==next.active ? next.preview : null;
      if (entering || (changed && next.active !== active) || !names.has(active)) {
        active = next.active;
        state.history.length = 0;
        state.expanded.clear();
        state.skip = false;
      }
      if (changed) fit = true;
      state.history = state.history.filter(n => names.has(n));
    }
    draw(entering || fit, changed);
  }

  function locate(n) {
    if(!names?.has(n))return;
    if(kind==='chain'){
      if(active!==n)recenter(n,true);
      else { showPreview(null); chainGo?.(n); }
      viewport.actualSize();return;
    }
    if(!visible.has(n)&&!model.scopeControls)state.orbitGlobal=true;
    const layer=star?.points.get(n)?.level;
    if(layer==null||layer<0||layer>Number(state.level))state.level='all';
    state.focus=true;go(n);
    // 跨方群只扩大星轨范围，保持当前平面或立体模式。
    if(!state.focus){state.focus=true;draw(false)}
    if(state.spatial)spatial?.reveal(n);else viewport.actualSize();
  }

  return {
    locate,
    inspect(n) {
      if (kind === 'chain' && state.locked && names.has(n) && find(`.ln-node[data-id="${n}"]`)) readSheet(n);
      else locate(n);
    },
    render, fit: actions.fit, zoom: factor => state.spatial && kind === 'orbit' ? spatial.zoom(factor) : viewport.zoom(factor),
    snapshot: () => state.spatial && kind === 'orbit' ? spatial.snapshot() : viewport.snapshot(),
    destroy() {
      visibility.disconnect();
      viewport.destroy();
      spatial?.destroy();
      root.remove();
      model = null;
    },
  };
}
