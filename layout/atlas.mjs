import { radialLayout } from './radial.mjs';

// 全库以连线为骨架；分群只影响间距和标字，不作为谱系连线。
const twist = Math.PI * (3 - Math.sqrt(5));
const round = n => Math.round(n * 100) / 100;
const cache = new Map();
const lineageTypes = new Set(['加味', '减味', '加减', '加量', '减量', '合方', '衍化', '演化']);
const isLineageEdge = e => (e.types || [e.t]).some(t => lineageTypes.has(t));

function graph(ids, edges, families, root, compact) {
  const points = new Map(ids.map(n => [n, { n, up: 0, down: 0, root: n === root, rank: 0, weight: 0 }]));
  const links = [], groups = [];
  for (const [a, b, strength, priority] of edges) {
    const p = points.get(a), q = points.get(b);
    if (!p || !q || p === q) continue;
    p.down++; q.up++;
    links.push({ p, q, strength, priority });
  }
  for (const [k, [n, ...members]] of families.entries()) {
    const p = points.get(n);
    if (!p) continue;
    p.rank = k + 1;
    if (!compact) for (const member of members) {
      const q = points.get(member);
      if (q && p !== q && q.up + q.down) groups.push({ p, q, strength: .45, family: true });
    }
  }
  for (const p of points.values()) {
    const leading = p.rank && p.rank <= 12;
    // A selected representative is semantically connected to its family even
    // when the supplied group has no intra-group edge (e.g. a user catalogue
    // with a pending relation).  Keep it visually solid instead of `unlinked`.
    p.isolated = !p.root && !p.up && !p.down;
    p.weight = p.down + .3 * p.up + (p.rank ? 4 : 0) + (leading ? 18 - p.rank * .5 : 0);
    p.hub = p.root || (!p.isolated && (compact ? p.down >= 2 : leading || p.down >= 7));
    p.r = p.root ? (compact ? 42 : 48) : compact ? (p.hub ? 17 : 10) :
      p.hub ? Math.min(26, 14 + Math.sqrt(p.weight) * 1.65) : p.isolated ? 6 : (p.down ? 9 : 7.5);
  }
  return { points: [...points.values()], links: [...links, ...groups] };
}

// 主方一侧保留可容纳方名的空间。相斥只在近邻生效，位置确定后不再模拟。
function settle(points, links, mode, compact) {
  const ratio = 1.6, phase = mode === 'B' ? 2.32 : .24;
  const count = points.length, factor = Math.max(1, Math.sqrt(625 / count));
  const sx = compact ? 390 : 980 / factor, sy = sx / ratio;
  for (const [i, p] of points.entries()) {
    const theta = phase + i * twist;
    const r = p.root ? 0 : Math.sqrt((i + .5) / count);
    p.x = sx * r * Math.cos(theta); p.y = sy * r * Math.sin(theta);
    p.fx = p.fy = 0;
    p.mass = 1 + Math.sqrt(p.up + p.down) * .55;
    p.gap = compact ? 70 : p.isolated ? 36 : p.hub ? 67 : 31;
  }
  const loops = compact ? 185 : 115;
  for (let k = 0; k < loops; k++) {
    const alpha = (1 - k / loops) ** 1.5;
    const soft = k < loops * .84;
    if (soft) {
      for (const { p, q, strength } of links) {
        const dx = p.x - q.x, dy = p.y - q.y;
        const len = Math.sqrt(dx * dx + dy * dy) || 1;
        const size = compact ? (p.root || q.root ? 205 : 163) : p.gap + q.gap + 12;
        const t = Math.min(.22, (len - size) / len * .09) * strength * alpha;
        p.fx -= dx * t; p.fy -= dy * t;
        q.fx += dx * t; q.fy += dy * t;
      }
    }
    for (let i = 0; i < count; i++) {
      const p = points[i];
      for (let j = 0; j < i; j++) {
        const q = points[j];
        const dx = p.x - q.x, dy = p.y - q.y;
        const d2 = dx * dx + dy * dy;
        const gap = p.gap + q.gap;
        if (!soft && d2 >= gap * gap) continue;
        const d = Math.sqrt(d2) || .001;
        if (soft) {
          const t = alpha * (compact ? 860 : 84) / (d2 + 160);
          p.fx += dx * t; p.fy += dy * t;
          q.fx -= dx * t; q.fy -= dy * t;
        }
        if (d < gap) {
          const t = (gap - d) / d / (p.mass + q.mass) * (soft ? .45 : 1);
          p.x += dx * t * q.mass; p.y += dy * t * q.mass;
          q.x -= dx * t * p.mass; q.y -= dy * t * p.mass;
        }
      }
    }
    if (soft) for (const p of points) {
      // The selected representative is the one stable anchor shared by the
      // whole atlas.  Letting force integration move it makes fit/zoom drift
      // and causes every branch to appear to chase the selected node.
      if (p.root) { p.x = 0; p.y = 0; p.fx = p.fy = 0; continue; }
      const pull = p.root ? .42 : compact ? .024 : .011;
      p.x += p.fx / p.mass - p.x * pull * alpha;
      p.y += p.fy / p.mass - p.y * pull * ratio * ratio * alpha;
      if (!compact) {
        p.x = Math.max(-sx, Math.min(sx, p.x));
        p.y = Math.max(-sy, Math.min(sy, p.y));
      }
      p.fx = p.fy = 0;
    }
  }
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const rangeX = Math.max(...xs) - Math.min(...xs), rangeY = Math.max(...ys) - Math.min(...ys);
  const w = compact ? Math.min(1100, 480 + 19 * count) : 1980;
  const h = compact ? Math.min(700, 285 + 12 * count) : 1240;
  for (const p of points) {
    p.x = round(p.x * w / (rangeX || w)); p.y = round(p.y * h / (rangeY || h));
  }
  const root = points.find(p => p.root);
  if (root) { root.x = 0; root.y = 0; }
}

// 主图先由主方和出度高的母方分配邻域，再排各邻域。若直接对整个图求力，
// 跨方群共用的方干会把所有主方挤在正中，未连方则会被推到四边。
function neighborhoods(points, links, mode, lengths) {
  const groups = points.filter(p => p.hub).map(hub => ({ hub, members: [hub] }));
  if (!groups.length) return settle(points, links, mode, false);
  const rootGroup = groups.find(g => g.hub.root);
  const owner = new Map(groups.map(g => [g.hub, g]));
  for (;;) {
    const choices = new Map();
    for (const { p, q, strength } of links) {
      const g = owner.get(p) ?? owner.get(q);
      if (!g || (owner.has(p) && owner.has(q))) continue;
      const child = owner.has(p) ? q : p;
      const priority = strength + (g.hub.rank ? .07 : 0) + (child === q ? .15 : 0) - g.members.length * .008;
      if (!choices.has(child) || choices.get(child).priority < priority) choices.set(child, { g, priority });
    }
    if (!choices.size) break;
    for (const [child, { g }] of choices) { owner.set(child, g); g.members.push(child); }
  }
  const rest = points.filter(p => !owner.has(p));
  // 余下的小连通片也要保留各自的相邻关系，不能按编号横穿画面。
  for (const p of rest) {
    if (owner.has(p)) continue;
    const members = [p], g = { members };
    owner.set(p, g);
    if (p.isolated) {
      for (const q of rest) if (q.isolated && !owner.has(q) && members.length < 15) {
        members.push(q); owner.set(q, g);
      }
    } else for (const m of members) for (const e of links) {
      const q = e.p === m ? e.q : e.q === m ? e.p : null;
      if (q && !owner.has(q)) { members.push(q); owner.set(q, g); }
    }
    groups.push(g);
  }
  const phase = mode === 'B' ? 2.11 : .23;
  groups.sort((a, b) => Boolean(b.hub) - Boolean(a.hub) || b.members.length - a.members.length);
  const between = links.filter(({ p, q }) => owner.get(p) !== owner.get(q));
  let ring = 0;
  for (const [i, g] of groups.entries()) {
    g.r = 30 * Math.sqrt(g.members.length + (g.hub ? 5 : 0));
    if (g === rootGroup) { g.x = 0; g.y = 0; continue; }
    const a = phase + ring * twist, r = Math.sqrt((ring + 1) / groups.length);
    g.x = 1060 * r * Math.cos(a); g.y = 690 * r * Math.sin(a);
    ring++;
  }
  for (let i = 0; i < 135; i++) {
    // 交换两个邻域的中心，缩短共用方干、合方在邻域之间的长线。
    if (i === 60 || i === 89) {
      const adjacent = new Map(groups.map(g => [g, []]));
      for (const { p, q, strength } of between) {
        const a = owner.get(p), b = owner.get(q);
        adjacent.get(a).push([b, strength]); adjacent.get(b).push([a, strength]);
      }
      const cost = (a, b) => adjacent.get(a).reduce((sum, [g, strength]) =>
        g === b ? sum : sum + strength * Math.hypot(b.x - g.x, b.y - g.y), 0);
      for (const a of groups) {
        let best = null, gain = 0;
        for (const b of groups) {
          if (a === b || Math.abs(a.r - b.r) > 85) continue;
          const drop = cost(a, a) + cost(b, b) - cost(a, b) - cost(b, a);
          if (drop > gain) { gain = drop; best = b; }
        }
        if (best) { [a.x, best.x] = [best.x, a.x]; [a.y, best.y] = [best.y, a.y]; }
      }
    }
    for (const { p, q, strength } of between) {
      const a = owner.get(p), b = owner.get(q), t = .0015 * strength * (1 - i / 135);
      const dx = (b.x - a.x) * t, dy = (b.y - a.y) * t;
      if (a !== rootGroup) { a.x += dx; a.y += dy; }
      if (b !== rootGroup) { b.x -= dx; b.y -= dy; }
    }
    for (const [j, g] of groups.entries()) {
      for (let k = 0; k < j; k++) {
        const h = groups[k];
        const x = g.x - h.x, y = g.y - h.y, d = Math.sqrt(x * x + y * y) || 1;
        if (d >= g.r + h.r + 18) continue;
        const t = .5 * ((g.r + h.r + 18) / d - 1);
        if (g !== rootGroup) { g.x += x * t; g.y += y * t; }
        if (h !== rootGroup) { h.x -= x * t; h.y -= y * t; }
      }
      if (g === rootGroup) { g.x = 0; g.y = 0; }
      else {
        g.x = Math.max(g.r - 990, Math.min(990 - g.r, g.x));
        g.y = Math.max(g.r - 620, Math.min(620 - g.r, g.y));
      }
    }
  }
  const hubs = [];
  for (const [i, g] of groups.entries()) {
    for (const [j, p] of g.members.entries()) {
      const a = i + phase + j * twist, r = 27 * Math.sqrt(j + .3) + (g.hub ? 45 : 0);
      p.x = g.x + (p.hub ? 0 : r * Math.cos(a)); p.y = g.y + (p.hub ? 0 : r * Math.sin(a));
      p.group = i;
      if (p.hub) hubs.push({ p, width: Math.min(8, lengths.get(p.n)) * 16 + 5 });
    }
  }
  for (let k = 0; k < 65; k++) {
    for (const { p, q, strength } of links) {
      const same = p.group === q.group;
      const t = (1 - k / 65) * (same ? .045 : .0014) * strength;
      const dx = (q.x - p.x) * t, dy = (q.y - p.y) * t;
      if (!p.hub) { p.x += dx; p.y += dy; }
      if (!q.hub) { q.x -= dx; q.y -= dy; }
    }
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p.hub) continue;
      for (let j = 0; j < i; j++) {
        const q = points[j];
        if (q.hub) continue;
        const dx = p.x - q.x, dy = p.y - q.y, d2 = dx * dx + dy * dy;
        const gap = (p.isolated || q.isolated ? 41 : 45) + (p.group === q.group ? 0 : 13);
        if (d2 >= gap * gap) continue;
        const t = (gap / Math.sqrt(d2 || .0001) - 1) * .5;
        p.x += dx * t; p.y += dy * t; q.x -= dx * t; q.y -= dy * t;
      }
      for (const { p: hub, width } of hubs) {
        const dx = p.x - hub.x, dy = p.y - hub.y;
        if (Math.abs(dx) > 185 || Math.abs(dy) > 220) continue;
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        if (d < 53) { p.x += dx * (53 / d - 1); p.y += dy * (53 / d - 1); }
        if (Math.abs(dx) < width + 13 && dy > 12 && dy < 85) {
          if (width + 13 - Math.abs(dx) < 85 - dy) p.x = hub.x + Math.sign(dx) * (width + 13);
          else p.y = hub.y + 85;
        }
        if (hub.rank && hub.rank <= 12 && dx > 16 && dx < 128 && Math.abs(dy) < width * 1.8 + 14) {
          if (dx <= 44) p.x = hub.x + 16;
          else p.x = hub.x + 128;
        }
      }
      p.x = Math.max(-990, Math.min(990, p.x)); p.y = Math.max(-620, Math.min(620, p.y));
    }
  }
  for (const p of points) { p.x = round(p.x); p.y = round(p.y); }
  if (rootGroup) { rootGroup.hub.x = 0; rootGroup.hub.y = 0; }
}

function properCross(a, b, c, d) {
  const orient = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const ab = orient(a, b, c), ad = orient(a, b, d), cd = orient(c, d, a), cb = orient(c, d, b);
  return ((ab > 1e-7 && ad < -1e-7) || (ab < -1e-7 && ad > 1e-7)) &&
    ((cd > 1e-7 && cb < -1e-7) || (cd < -1e-7 && cb > 1e-7));
}

function crossingCount(points, links) {
  let count = 0;
  const visible = links.filter(link => !link.family);
  for (let i = 0; i < visible.length; i++) {
    const a = visible[i].p, b = visible[i].q;
    for (let j = 0; j < i; j++) {
      const c = visible[j].p, d = visible[j].q;
      if (a === c || a === d || b === c || b === d || !properCross(a, b, c, d)) continue;
      // Main lineage edges are the user's primary reading path. Optimise them
      // first, while retaining a small penalty for crossing structural edges.
      count += visible[i].priority && visible[j].priority ? 10 :
        visible[i].priority || visible[j].priority ? 3 : 1;
    }
  }
  return count;
}

// A bounded 2-opt pass removes obvious straight-line crossings without
// perturbing the graph's anchors.  It is deliberately skipped for the full
// 600+ node panorama; its neighbourhood solver already amortises that cost.
function untangle(points, links) {
  if (points.length > 180 || links.length < 2) return;
  // Keep only the representative fixed. Swapping any other node (including a
  // branch hub) is a bounded discrete pass, so related branches remain in the
  // same neighbourhood while long wires can still be untangled.
  const movable = points.filter(p => !p.root);
  let best = crossingCount(points, links);
  const limit = movable.length <= 80 ? movable.length : 12;
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (let i = 0; i < movable.length; i++) {
      const p = movable[i];
      const candidates = movable.length <= 80 ? movable.slice(i + 1) :
        movable.slice(i + 1).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y)).slice(0, limit);
      for (const q of candidates) {
        [p.x, q.x] = [q.x, p.x]; [p.y, q.y] = [q.y, p.y];
        const next = crossingCount(points, links);
        if (next < best) { best = next; changed = true; }
        else { [p.x, q.x] = [q.x, p.x]; [p.y, q.y] = [q.y, p.y]; }
      }
    }
    if (!changed) break;
  }
}

function plan(ids, edges, families, root, mode, lengths) {
  const compact = ids.length <= 52;
  const { points, links } = graph(ids, edges, families, root, compact);
  points.sort((a, b) => b.root - a.root || b.weight - a.weight || a.n - b.n);
  if (points.length > 200) neighborhoods(points, links, mode, lengths);
  else if (points.length > 1) settle(points, links, mode, compact);
  else if (points.length) points[0].x = points[0].y = 0;
  untangle(points, links);
  return points.map(({ n, x, y, r, hub, root, rank, isolated, weight, down }) =>
    ({ n, x, y, r, hub, root, rank, isolated, weight, down, side: y < 0 ? 't' : 'b', atlas: true,
      // A representative remains a seal even in a full-panorama request.
      compact: compact || root }));
}

export function atlasLayout(nodes, positions, mode, model) {
  if (Number.isInteger(model.familyRoot) && model.familyRoot > 0 && model.familyLevels instanceof Map &&
    model.familyLevels.get(model.familyRoot) === 0 && nodes.some(p => p.n === model.familyRoot)) {
    return applyPositions(radialLayout(nodes, model), positions, mode);
  }
  const ids = nodes.map(p => p.n).sort((a, b) => a - b);
  const edges = (model.layoutEdges ?? model.edges ?? []).map(e =>
    [e.a, e.b, e.partial || e.t?.includes('方干') ? .46 : 1.45, isLineageEdge(e)])
    .sort(([a, b], [x, y]) => a - x || b - y);
  // 两点支新增于主方入口，不能改变全库原有的 55 个主方邻域和次序。
  const families = (model.families ?? []).filter(g => g.kind === 'lineage' && g.ids.length >= 3).map(g => [g.root, ...g.ids]);
  const lengths = new Map(nodes.map(n => [n.n, [...(n.name ?? '')].length]));
  const key = JSON.stringify([ids, ids.map(n => lengths.get(n)), edges, families, model.familyRoot, mode]);
  if (!cache.has(key)) {
    if (cache.size >= 12) cache.delete(cache.keys().next().value);
    cache.set(key, plan(ids, edges, families, model.familyRoot, mode, lengths));
  }
  // 拖动预览会原位更新坐标，不能把缓存对象直接交给画布。
  return applyPositions(new Map(cache.get(key).map(p => [p.n, p])), positions, mode);
}

function applyPositions(points, positions, mode) {
  const map = new Map();
  for (const p of points.values()) {
    const [x, y] = positions[`${mode}-${p.n}`] ?? [p.x, p.y];
    map.set(p.n, { ...p, x, y });
  }
  return map;
}
