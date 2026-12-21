import { arrange } from '../layout/layout.mjs';

// 取完整图的原始位置，不让选中、折叠、拖点或镜头改变排版顺序和参照系。
function layoutPoints(scene, model) {
  if (!model.positions || !Object.keys(model.positions).length) return scene.all;
  const points = arrange(model.nodes, {}, model.mode, model);
  if (scene.portrait) for (const p of points.values()) [p.x, p.y] = [-p.y, p.x];
  return points;
}

function reference(points, root, portrait) {
  // 用固定的阅读版心选择一次方向。不是当前视口，缩放和平移时都不重算。
  const w = portrait ? 350 : 1066, h = portrait ? 650 : 700;
  const x = root?.x ?? 0, y = root?.y ?? 0;
  const radius = (axis, centre) => Math.max(1, ...points.map(p => Math.abs(p[axis]-centre)+p.r));
  const margin = portrait ? 33 : 52;
  const s = root ? Math.min(1.48, (w/2-margin)/radius('x', x), (h/2-margin)/radius('y', y)) : 1;
  return { x, y, s, rx:root ? (w/2-5)/s : Infinity, ry:root ? (h/2-5)/s : Infinity };
}

function split(chars, columns) {
  const lines = [];
  for (let i=0; i<chars.length; i+=columns) lines.push(chars.slice(i,i+columns).join(''));
  return lines;
}

function font(e, s) {
  if (e.seal) return Math.max(12.5, Math.min(26, e.inside*s));
  return Math.max(12, Math.min(21, Math.max(13,s*17)) + Number(e.p.hub) - e.tight);
}

function size(e, s) {
  const em = font(e,s)/s;
  return {rx:e.columns*em/2 + 2/s, ry:e.lines.length*em*.575 + 2/s};
}

function projected(e, s) {
  const {x,y} = e, {rx,ry} = size(e,s);
  if (e.pinned || e.seal || s<=e.start) return {x,y,rx,ry};
  // 字号封顶后沿原射线收近。到矩形边或角的距离保留点半径和 3px 间隙。
  const a = Math.abs(x), b = Math.abs(y), r = e.p.r+3/s;
  const kx = (rx+r)/a, ky = (ry+r)/b;
  let k = Math.min(kx,ky);
  if (kx*b>ry && ky*a>rx) {
    const d = a*a+b*b;
    k = (a*rx+b*ry+Math.sqrt(Math.max(0,r*r*d-(a*ry-b*rx)**2)))/d;
  }
  k = Math.min(1,k);
  return {x:x*k, y:y*k, rx, ry};
}

function candidates(e, s) {
  const {p, chars} = e;
  const first = chars.length <= 7 ? chars.length : Math.ceil(chars.length/2);
  const layouts = [];
  for (const columns of new Set([first, Math.min(first,5), 4, 3])) {
    if (!columns || columns>first || (columns!==first && chars.length>3*columns)) continue;
    const lines = split(chars,columns), tight = Number(layouts.length>0);
    const {rx,ry} = size({...e, lines, columns, tight},s);
    const dx = rx+p.r+3/s, dy = ry+p.r+3/s;
    const side = p.fanSide || (p.x<e.paper.x ? -1 : 1), vertical = p.y<e.paper.y ? -1 : 1;
    const offsets = [[0,vertical*dy], [0,-vertical*dy], [side*dx,0], [-side*dx,0]];
    if (p.slotHeight < 2*dy+ry) offsets.unshift([side*dx,0]);
    for (const sy of [vertical,-vertical]) for (const sx of [side,-side]) {
      offsets.push([sx*rx*.55,sy*dy], [sx*(rx+p.r*.72+1/s), sy*(ry+p.r*.72+1/s)]);
    }
    for (const [x,y] of offsets) layouts.push({x,y,rx,ry,lines,columns,tight});
  }
  return layouts;
}

function obstructed(p, box, dots, prior, s) {
  const x = p.x+box.x, y = p.y+box.y;
  for (const q of dots) {
    if (p.n !== q.n && Math.abs(q.x-x) < box.rx+q.r+1/s && Math.abs(q.y-y) < box.ry+q.r+1/s) return true;
  }
  for (const b of prior) {
    if (Math.abs(b.x-x) < box.rx+b.rx+2/s && Math.abs(b.y-y) < box.ry+b.ry+1/s) return true;
  }
  return false;
}

function fits(e, box) {
  const {p, paper} = e, f = p.frame;
  const x = p.x+box.x, y = p.y+box.y;
  if (f) return x-box.rx>f.x && x+box.rx<f.x+f.w && y-box.ry>f.y+f.head && y+box.ry<f.y+f.h;
  return Math.abs(x-paper.x)+box.rx <= paper.rx && Math.abs(y-paper.y)+box.ry <= paper.ry;
}

function place(entries, dots, paper, overview) {
  // 暂时排不下的名字留给下一档；已排好的只缩小占位，永不换侧或重折行。
  const pending = new Set(entries), placed = [];
  const scales = overview ? [.5,.75,1,1.4,2,3,4.6] : [paper.s, paper.s*1.25, paper.s*1.75, 3,4.6];
  for (const s of scales) {
    const prior = placed.map(e => {
      const b = projected(e,s);
      return {x:e.p.x+b.x, y:e.p.y+b.y, rx:b.rx, ry:b.ry};
    });
    for (const e of pending) {
      const {p, chars} = e;
      if (overview && !p.hub && s < (p.isolated ? 1 : .7)) continue;
      let box;
      if (e.seal) {
        const rows = chars.length<=4 ? 1 : chars.length<=10 ? 2 : Math.ceil(chars.length/6);
        const columns = Math.max(1,Math.ceil(chars.length/rows));
        e.inside = Math.min(p.r*.56, (p.r-7)*2/Math.hypot(columns, rows*1.15));
        e.columns = columns;
        e.lines = split(chars,columns);
        box = {x:0, y:0, ...size(e,s)};
      } else {
        const options = candidates(e,s);
        box = options.find(b => fits(e,b) && !obstructed(p,b,dots,prior,s));
        if (!box && s === scales.at(-1)) box = options[0];
        if (!box) continue;
      }
      Object.assign(e,box);
      e.start = s;
      pending.delete(e);
      placed.push(e);
      prior.push({x:p.x+box.x, y:p.y+box.y, rx:box.rx, ry:box.ry});
    }
    if (!pending.size) break;
  }
  return placed;
}

function visibility(entries, dots, overview) {
  // 逆向试算各标签在缩小时开始相碰的比例。只在建图时做，渲染时按比例渐入。
  const previous = [];
  for (const e of entries) {
    const {p} = e;
    const minimum = overview ? (p.hub ? .15 : p.isolated ? .9 : .63) : .12;
    let s = e.start;
    while (s > minimum) {
      const next = Math.max(minimum, s*.88);
      const b = {...size(e,next), x:e.x, y:e.y};
      const earlier = previous.map(a => ({x:a.p.x+a.x, y:a.p.y+a.y, ...size(a,next)}));
      if (obstructed(p,b,dots,earlier,next)) break;
      s = next;
    }
    // 后补的标签在安全比例以上才开始淡入，避免窄屏首帧挤入半透明的邻字。
    e.show = !overview && e.start>e.paper.s ? s/.88 : s;
    previous.push(e);
  }
}

function leader(line, p, {x,y,rx,ry}) {
  const length = Math.hypot(x,y);
  const start = (p.r+1)/length;
  const end = 1 - Math.min(rx/Math.abs(x), ry/Math.abs(y));
  line.style.display = end<=start ? 'none' : '';
  if (end>start) {
    line.setAttribute('x1',x*start);
    line.setAttribute('y1',y*start);
    line.setAttribute('x2',x*end);
    line.setAttribute('y2',y*end);
  }
}

export function atlasLabels(scene, model, draw) {
  const all = layoutPoints(scene,model), root = all.get(model.familyRoot);
  const dots = [...all.values()], paper = reference(dots,root,scene.portrait);
  const overview = !root && dots.length>200;
  const entries = dots.map(p => {
    const portal = model.portals?.has(p.n) && p.hub;
    const name = scene.names.get(p.n);
    return {p, paper, portal, name, chars:Array.from(name+(portal?' ›':'')), seal:!!p.root};
  }).sort((a,b) => Number(b.seal)-Number(a.seal) || b.p.weight-a.p.weight || a.p.n-b.p.n);
  const placed = place(entries,dots,paper,overview);
  visibility(placed,dots,overview);
  const visible = new Map();
  for (const e of placed) {
    const {p,lines,portal} = e, node = scene.nodes.get(p.n);
    if (!node) continue;
    const pin = model.labelPins?.[`${model.mode ?? 'A'}-${p.n}`];
    const pinned = Array.isArray(pin) && pin.length===2 && pin.every(Number.isFinite);
    e.pinned = pinned;
    if (pinned) [e.x,e.y] = pin;
    const {x,y} = e;
    node.labelAnchor = {x,y,rx:e.rx,ry:e.ry};
    const line = pinned && (x || y) ? draw(node.g,'line',{class:'label-leader'}) : null;
    const text = draw(node.g,'text',{
      class:'name', 'text-anchor':'middle', transform:`translate(${x} ${y})`,
      'data-label-dx':x, 'data-label-dy':y, ...(pinned ? {'data-label-pinned':'true'} : {}),
    });
    if (portal) {
      text.classList.add('portal');
      draw(text,'title',{},`查看${e.name}的衍方`);
    }
    for (const [i,value] of lines.entries()) draw(text,'tspan',{x:0,y:(i-(lines.length-1)/2)*1.15+'em'},value);
    const always = pinned || e.seal || (overview && p.rank && p.rank<=3);
    visible.set(p.n,{e,node,text,line,always});
    if (model.phone) node.caption = {lines,portal,motion(s) {
      if (!always && !scene.selected.has(p.n) && scene.active!==p.n && s<e.show*.94) return null;
      return {...projected(e,s),size:font(e,s)/s};
    }};
  }

  // 平移只改变 world 的 transform。由最外层 SVG 连续裁切，包括节点已出界而标签仍可见的情形。
  let lastScale;
  return ({s}, dirty) => {
    const same = s===lastScale;
    if (same && !dirty) return;
    lastScale = s;
    const entries = same ? Array.from(dirty,n=>visible.get(n)).filter(Boolean) : visible.values();
    for (const {e,node,text,line,always} of entries) {
      const fixed = always || scene.selected.has(e.p.n) || (scene.active === undefined ? model.active : scene.active) === e.p.n;
      const t = fixed ? 1 : Math.min(1, Math.max(0, (s/e.show-.88)/.12));
      if (!t && !node.label && text.style.display==='none') continue;
      text.style.display = t ? '' : 'none';
      text.style.opacity = String(t*t*(3-2*t));
      text.style.pointerEvents = t<.5 ? 'none' : '';
      node.label = t ? projected(e,s) : null;
      if (!t) continue;
      const {x,y} = node.label;
      text.setAttribute('transform',`translate(${x} ${y})`);
      text.setAttribute('data-label-dx',x);
      text.setAttribute('data-label-dy',y);
      text.setAttribute('font-size',font(e,s)/s);
      if (e.seal) node.g.classList.toggle('outside',!!(e.x || e.y) || e.inside*s<12.5);
      if (line) leader(line,node.p,node.label);
    }
  };
}
