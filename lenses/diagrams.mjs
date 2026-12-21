import { planar } from './planar.mjs';
import { generations, filterLinks, isPrimary, isStep, keyOf, levelTitle } from './generation.mjs';

export const cap = 8;
const guizhiFirst = [5, 7, 16, 28, 30, 29, 14, 15];

export function shorten(name, limit) {
  const letters = Array.from(name);
  return letters.length > limit ? letters.slice(0, limit - 1).join('') + '…' : name;
}

export function indexEdges(edges) {
  const incoming = new Map(), outgoing = new Map();
  for (const edge of edges) {
    if (!incoming.has(edge.b)) incoming.set(edge.b, []);
    if (!outgoing.has(edge.a)) outgoing.set(edge.a, []);
    incoming.get(edge.b).push(edge);
    outgoing.get(edge.a).push(edge);
  }
  function walk(center, reverse, limit = Infinity) {
    const graph = reverse ? incoming : outgoing;
    const depth = new Map([[center, 0]]), links = new Set();
    for (const [n, d] of depth) {
      if (d >= limit) continue;
      for (const edge of graph.get(n) ?? []) {
        const next = reverse ? edge.a : edge.b;
        links.add(edge);
        if (!depth.has(next)) depth.set(next, d + 1);
      }
    }
    depth.delete(center);
    return { depth, links };
  }
  return { edges, incoming, outgoing, walk };
}

// 先在全库定层，当前范围只决定哪些方号参加排版。
export function buildOrbit(nodes, edges, data=generations(nodes,edges)) {
  const main=edges.filter(e=>isPrimary(data.roles.get(keyOf(e))));
  const positioning=filterLinks(edges,data.roles,'main');
  const layout=planar(nodes.map(({n,name})=>({n,name:shorten(name,15)})),positioning,data.ranks);
  if (data.generic) {
    for (const ring of layout.rings) ring.label = levelTitle(ring.level,true);
    for (const point of layout.points.values()) point.generic = true;
  }
  return {...layout,roles:data.roles,main,generic:data.generic};
}

export function offsetFor(offsets,n) {
  const pair = offsets?.[n];
  return Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite) ? pair : null;
}

// 微调只叠加在本次显示坐标上，不回写自动排版缓存。
export function withFlatOffsets(star, offsets) {
  if (!offsets) return star;
  let points;
  for (const [n,p] of star.points) {
    const pair = offsetFor(offsets,n);
    if (!pair) continue;
    const [dx,dy] = pair;
    points ??= new Map(star.points);
    points.set(n,{...p,x:p.x+dx,y:p.y+dy,labelX:p.labelX+dx,labelY:p.labelY+dy});
  }
  return points ? {...star,points} : star;
}

// Clip the curve first, then test that curve against the intervening stars.
export function orbitPath(p, q, points, center) {
  const dx = q.x - p.x, dy = q.y - p.y, length = Math.hypot(dx, dy) || 1;
  const nx = -dy / length, ny = dx / length;
  const frame = (node, sign, bend) => {
    const ux = sign * dx * .37 + nx * bend, uy = sign * dy * .37 + ny * bend;
    const s = (node.r + (node.core || node.n === center ? 10 : 4)) / (Math.hypot(ux, uy) || 1);
    return [node.x + ux * s, node.y + uy * s];
  };
  const dense = points.size > 96, crowded = points.size > 256;
  const steps = crowded ? 28 : dense ? 48 : 100;
  let obstacles = [];
  for (const star of points.values()) {
    if (star === p || star === q) continue;
    if (dense && Math.abs((star.x - p.x) * nx + (star.y - p.y) * ny) > (crowded ? 280 : 200)) continue;
    obstacles.push(star);
  }
  const candidates = crowded ? 11 : dense ? 17 : 55;
  if (crowded && obstacles.length > 20) {
    obstacles = obstacles.map(star => {
      const t = Math.max(0, Math.min(1, ((star.x-p.x)*dx + (star.y-p.y)*dy) / (length*length)));
      return { star, d: Math.hypot(star.x-p.x-t*dx, star.y-p.y-t*dy) };
    }).sort((a, b) => a.d - b.d).slice(0, 20).map(row => row.star);
  }
  let best, cost = Infinity;
  for (let i = 0; i < candidates; i++) {
    const bend = Math.ceil(i / 2) * (i % 2 ? 16 : -16);
    const [x1, y1] = frame(p, 1, bend), [x2, y2] = frame(q, -1, bend);
    const cx = (p.x + q.x) / 2 + nx * bend * 1.36;
    const cy = (p.y + q.y) / 2 + ny * bend * 1.36;
    let score = 0;
    for (let j = 1; j < steps && score < cost; j++) {
      const t = j / steps, u = 1 - t;
      const x = u * u * x1 + 2 * u * t * cx + t * t * x2;
      const y = u * u * y1 + 2 * u * t * cy + t * t * y2;
      for (const star of obstacles) {
        const gap = star.r + 8 - Math.max(Math.abs(x - star.x), Math.abs(y - star.y));
        if (gap > 0) score += gap * gap;
      }
    }
    if (score < cost) {
      cost = score;
      best = `M${x1} ${y1}Q${cx} ${cy} ${x2} ${y2}`;
    }
    if (!cost) break;
  }
  return best;
}

export function edgeNote(edge) {
  const tag = typeof edge.tag === 'string' ? Array.from(edge.tag.trim()).slice(0, 24).join('') : '';
  const quote = (edge.custom || edge.user) && typeof edge.quote === 'string' ? edge.quote.trim() : '';
  return [tag, quote].filter(Boolean).join(' · ');
}

export function relationInfo(edge, names) {
  const types = edge.types || [edge.t], arrow = isStep(edge);
  const parts = types.filter(t => t.endsWith('方干'));
  const steps = types.filter(t => !parts.includes(t));
  const ink = arrow ? (types.includes('合方') ? 'mix' : 'add') : (parts.includes('方干') ? 'base' : 'half');
  const role = arrow ? (ink === 'mix' ? '合方' : '演化') + (parts.length ? ' · 含方干参照' : '') : '结构参照';
  const caption = [...steps, ...parts].join(' · ');
  const a = names.get(edge.a), b = names.get(edge.b);
  const label = [arrow && `${a} → ${b}（${steps.join('、')}）`, ...parts.map(t => `${b}的${t}：${a}`), edgeNote(edge)].filter(Boolean).join(' · ');
  return { ink, arrow, role, caption, label, parts, types };
}

export function buildChain(graph, names, center, { up = 2, down = 2, expanded = new Set(), skip = false, compact = false } = {}) {
  const layers = new Map([[0, [center]]]);
  for (const dir of [-1, 1]) {
    const { depth } = graph.walk(center, dir < 0, dir < 0 ? up : down);
    for (const [n, d] of depth) {
      if (!layers.has(d * dir)) layers.set(d * dir, []);
      layers.get(d * dir).push(n);
    }
  }

  // Only reveal descendants with a visible path back through the previous generation.
  const groups = new Map([[0, { k: 0, ids: [center], full: 1, available: 1 }]]);
  const adjacent = new Map();
  for (const dir of [-1, 1]) {
    for (let d = 1; d <= (dir < 0 ? up : down); d++) {
      const k = d * dir, previous = groups.get(k - dir).ids;
      const rank = new Map(), via = new Map();
      previous.forEach((parent, i) => {
        const related = dir > 0 ? graph.outgoing : graph.incoming;
        for (const e of related.get(parent) ?? []) {
          const n = dir > 0 ? e.b : e.a;
          if (!rank.has(n)) {
            rank.set(n, d === 1 && !isStep(e) ? 1 : i);
            via.set(n, []);
          }
          via.get(n).push(e);
        }
      });
      const all = layers.get(k) ?? [];
      const ids = all.filter(n => rank.has(n));
      if (center === 3 && k === 1) guizhiFirst.forEach((n, i) => rank.set(n, i - cap));
      // 同为直接下游时，把还有较多分支的方排在第一屏，保留全部邻方。
      const reach = n => d === 1 && dir > 0 ? graph.outgoing.get(n)?.length || 0 : 0;
      ids.sort((a, b) => rank.get(a) - rank.get(b) || reach(b)-reach(a) || a - b);
      // 长列默认定位在本方，常读的邻方也放在首屏，而非画布顶端。
      if (d === 1 && ids.length > cap) ids.unshift(...ids.splice(Math.ceil(ids.length / 2) + 2));
      const shown = d === 1 || expanded.has(k) ? ids : ids.slice(0, cap);
      for (const n of shown) adjacent.set(n, via.get(n));
      groups.set(k, { k, ids: shown, full: all.length, available: ids.length });
    }
  }

  const columns = [...groups.values()].sort((a, b) => a.k - b.k);
  const rows = Math.max(...columns.map(col => col.ids.length));
  const height = Math.max(360, 144 + rows * 76);
  const points = new Map();
  const seen = new Set(), repeated = new Set(), relations = new Map();
  for (const name of names.values()) {
    if (seen.has(name)) repeated.add(name);
    seen.add(name);
  }
  let width = 0;
  for (const col of columns) {
    const sizes = col.ids.map(n => {
      const name = names.get(n), links = adjacent.get(n) || [];
      const label = shorten(name, compact ? 8 : 12) + (repeated.has(name) ? ` · ${n}` : '');
      const annotations = links.map(edge => {
        const item = relationInfo(edge, names);
        relations.set(edge, item);
        return item;
      });
      const relation = annotations.length === 1 ? annotations[0] : null;
      let caption = relation?.caption || '';
      if (col.k > 0 && relation?.parts.length) caption += `：${shorten(names.get(links[0].a), 8)}`;
      if (annotations.length > 1) {
        const types = new Set(annotations.flatMap(r => r.types));
        caption = `${links.length} 线 · ${[...types].join('、')}`;
      }
      if (compact) caption = shorten(caption, 7);
      const w = compact
        ? Math.max(col.k ? 98 : 108, Array.from(label).length * (col.k ? 17 : 18) + 18, Array.from(caption).length * 14 + 16)
        : Math.max(col.k ? 148 : 168, Array.from(label).length * (col.k ? 17 : 18) + 28, Array.from(caption).length * 14 + 24);
      return { n, label, w, caption, ink: relation?.ink, details: annotations.map(r => r.label).join('\n') };
    });
    col.w = compact ? Math.max(106, ...sizes.map(s => s.w)) + 38 : Math.max(col.ids.length ? 152 : 108, ...sizes.map(s => s.w)) + 52;
    col.x = width + col.w / 2;
    width += col.w;
    const gap = Math.min(84, (height - 198) / Math.max(1, sizes.length - 1));
    sizes.forEach((item, i) => {
      const y = height / 2 + 42 + (i - (sizes.length - 1) / 2) * gap;
      points.set(item.n, { ...item, h: col.k ? 60 : 54, k: col.k, x: col.x, y, col });
    });
  }
  let skipCount = 0, lanes = 0;
  const paths = [];
  for (const edge of graph.edges) {
    const p = points.get(edge.a), q = points.get(edge.b);
    if (!p || !q) continue;
    const long = q.k - p.k !== 1;
    if (long) {
      skipCount++;
      if (!skip) continue;
    }
    const lane = long && q.k !== p.k ? height - 4 + ++lanes * 9 : 0;
    const relation = relations.get(edge) ?? relationInfo(edge, names);
    paths.push({ edge, p, q, long, relation, d: chainPath(p, q, lane) });
  }
  return { points, columns, paths, skipCount, width, height, bottom: height + lanes * 9 };
}

function chainPath(p, q, lane) {
  const sign = p.k <= q.k ? 1 : -1;
  const a = p.x + sign * (p.w / 2 + 1), b = q.x - sign * (q.w / 2 + 2);
  if (p.k === q.k) {
    const x = p.x + p.col.w / 2 - 6, s = Math.sign(q.y - p.y);
    return `M${a} ${p.y}H${x - 9}q9 0 9 ${9*s}V${q.y - s*9}q0 ${9*s} -9 ${9*s}H${q.x + q.w/2 + 2}`;
  }
  if (!lane) return `M${a} ${p.y}C${(a+b)/2} ${p.y} ${(a+b)/2} ${q.y} ${b} ${q.y}`;
  const x1 = p.x + sign * (p.col.w / 2 - 4), x2 = q.x - sign * (q.col.w / 2 - 4);
  const r = sign * 9;
  return `M${a} ${p.y}H${x1-r}q${r} 0 ${r} 9V${lane-9}q0 9 ${r} 9H${x2-r}q${r} 0 ${r} -9V${q.y+9}q0 -9 ${r} -9H${b}`;
}
