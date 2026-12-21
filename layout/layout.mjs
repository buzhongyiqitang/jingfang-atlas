import { atlasLayout } from './atlas.mjs';
import { boardLayout } from './board.mjs';
import { fanLayout } from './fan.mjs';

export function initialZones() {
  return [
    { id: 'stem', name: '共用方干', color: 'jade', members: [143, 1, 6], collapsed: false },
    { id: 'add', name: '加味与加量', color: 'blue', members: [5, 12, 4, 7, 10], collapsed: false },
    { id: 'remove', name: '去芍药类方', color: 'blue', members: [16, 17, 19, 20], collapsed: false },
    { id: 'qin', name: '黄芩类方', color: 'gold', members: [203, 14, 15, 318], collapsed: false },
    { id: 'mix', name: '麻黄汤与越婢汤', color: 'red', members: [28, 30, 29, 205, 333], collapsed: false }
  ];
}

// Coordinates are the centres of the dots. The label faces away from the incoming line.
const A = {
  3: [486, 305, 'b'],
  143: [229, 78, 'l'], 6: [272, 175, 'l'], 1: [145, 249, 'l'],
  12: [406, 72, 'r'], 5: [406, 184, 'r'], 4: [586, 156, 't'], 7: [728, 78, 't'], 10: [824, 104, 'r'],
  16: [220, 380, 'r'], 17: [103, 392, 't'], 19: [103, 493, 'b'], 20: [168, 564, 'r'],
  14: [507, 451, 'r'], 15: [498, 503, 'r'], 203: [450, 545, 'b'], 318: [529, 569, 'r'], 18: [757, 684, 'b'],
  28: [801, 304, 't'], 30: [802, 390, 'b'], 29: [801, 499, 'b'], 205: [923, 335, 'b'], 333: [923, 542, 'b']
};

const B = {
  3: [480, 317, 'b'],
  143: [225, 86, 'l'], 6: [284, 168, 'l'], 1: [174, 235, 'l'],
  12: [400, 86, 'r'], 5: [400, 198, 'r'], 4: [595, 172, 't'], 7: [708, 86, 't'], 10: [836, 86, 'r'],
  16: [218, 398, 'r'], 17: [98, 490, 'b'], 19: [287, 490, 'b'], 20: [203, 578, 'b'],
  14: [499, 433, 'r'], 15: [495, 498, 'r'], 203: [450, 558, 'b'], 318: [534, 573, 'r'], 18: [802, 684, 'b'],
  28: [795, 318, 't'], 30: [795, 382, 'b'], 29: [795, 516, 'b'], 205: [923, 354, 'b'], 333: [923, 553, 'b']
};

const outer = {
  2: [-44, 88, 'l'], 25: [-44, 199, 'l'], 8: [-44, 310, 'l'], 9: [-44, 431, 'l'], 13: [-44, 558, 'l'],
  36: [142, -61, 'l'], 37: [453, -61, 'r'], 38: [827, -61, 'r'], 11: [1050, 210, 'r'],
  21: [-34, 684, 'b'], 22: [189, 684, 'b'], 23: [413, 684, 'b'], 33: [1030, 684, 'b']
};
const hubs = new Set([1, 143, 16, 203, 205, 318, 333]);
// The stage reuses the same points when filtering and temporarily moves them while dragging.
const labels = new WeakMap();

export function arrange(nodes, positions = {}, mode = 'A', model) {
  if(model?.districts?.length&&model.familyLevels)return fanLayout(nodes,model);
  if (model?.districts?.length) return boardLayout(nodes,mode,model);
  if (model?.atlas) return atlasLayout(nodes, positions, mode, model);
  const plan = mode === 'B' ? B : A;
  const result = new Map();
  let index = 0;
  for (const { n, name } of nodes) {
    let seed = plan[n] || outer[n];
    if (!seed) {
      // A moved point still owns its slot. Personal and library additions have independent rows.
      const personal = n >= 10000;
      const slot = personal ? n - 10000 : index++;
      seed = [36 + (slot % 4) * 300, (personal ? -168 : 784) + (personal ? -96 : 96) * Math.floor(slot / 4), 'b'];
    }
    const [x, y] = positions[`${mode}-${n}`] ?? seed;
    const p = { n, x, y, r: n === 3 ? 48 : hubs.has(n) ? 20 : 10, side: seed[2] };
    if (n !== 3 && name) labels.set(p, labelRect(p, name));
    result.set(n, p);
  }
  return result;
}

export function labelFor(p, name = '') {
  const chars = [...name];
  if (p.atlas ? p.root : p.n === 3) return { text: name, dx: 0, dy: 0, anchor: 'middle', size: 22 };
  const text = chars.length > 15 ? chars.slice(0, 14).join('') + '…' : name;
  const dx = p.side === 'l' ? -p.r - 9 : p.side === 'r' ? p.r + 9 : 0;
  const dy = p.side === 't' ? -p.r - 16 : p.side === 'b' ? p.r + 16 : 0;
  return { text, dx, dy, anchor: dx < 0 ? 'end' : dx > 0 ? 'start' : 'middle', size: 18 };
}

function labelRect(p, name) {
  const { text, dx, dy, size } = labelFor(p, name);
  const rx = [...text].length * size / 2;
  return { x: dx + Math.sign(dx) * rx, y: dy, rx, ry: size / 2 };
}

export function nodeBounds(p, name) {
  if (p.w && p.h) return { x: p.x - p.w / 2, y: p.y - p.h / 2, w: p.w, h: p.h };
  if (p.atlas || p.n === 3) return { x: p.x - p.r, y: p.y - p.r, w: 2 * p.r, h: 2 * p.r };
  const b = labelRect(p, name);
  const left = Math.min(-p.r, b.x - b.rx), top = Math.min(-p.r, b.y - b.ry - 2);
  return { x: p.x + left, y: p.y + top, w: Math.max(p.r, b.x + b.rx) - left, h: Math.max(p.r, b.y + b.ry + 2) - top };
}

export function getZoneBounds(zone, points, names) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const n of zone.members) {
    const p = points.get(n);
    if (!p) continue;
    const name = names.get(n);
    const { x, y, w, h } = nodeBounds(p, name);
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + w);
    bottom = Math.max(bottom, y + h);
    if (p.atlas && name && p.n !== 3) {
      const { text, dx, dy, size } = labelFor(p, name);
      const rx = [...text].length * size / 2;
      left = Math.min(left, p.x + dx - rx);
      top = Math.min(top, p.y + dy - size / 2);
      right = Math.max(right, p.x + dx + rx);
      bottom = Math.max(bottom, p.y + dy + size / 2);
    }
  }
  if (!Number.isFinite(left)) return null;
  // Optional outer breathing room for a caller-owned zone.  Keep the default
  // geometry byte-for-byte compatible while bounding accidental huge values.
  const padding = Number.isFinite(zone.padding) ? Math.max(0, Math.min(200, zone.padding)) : 0;
  left -= padding; top -= padding; right += padding; bottom += padding;
  const w = Math.max(right - left + 24, [...zone.name].length * 14 + 86);
  return { x: (left + right - w) / 2, y: top - 40, w, h: bottom - top + 52 };
}

function clip(p, dx, dy) {
  const t = p.w && p.h
    ? Math.min((p.w / 2 + 3) / Math.abs(dx), (p.h / 2 + 3) / Math.abs(dy))
    : (p.r + 3) / Math.hypot(dx, dy);
  return [p.x + dx * t, p.y + dy * t];
}

function obstacles(points, p, q) {
  const boxes = [];
  for (const k of points.values()) {
    if (k.n !== p.n && k.n !== q.n) {
      const rx = k.w ? k.w / 2 + 4 : k.r + 7, ry = k.h ? k.h / 2 + 4 : k.r + 7;
      boxes.push({ x: k.x, y: k.y, rx, ry, circle: !k.w });
    }
    // A terminal can be approached from the lettering side, so keep its own label too.
    const label = labels.get(k);
    if (label) boxes.push({ x: k.x + label.x, y: k.y + label.y, rx: label.rx + 4, ry: label.ry + 4, circle: false });
  }
  return boxes;
}

// Cubics stay within their control polygon. Reject distant obstacles before sampling a candidate.
function penalty([x, y, ax, ay, bx, by, ex, ey], boxes, stop) {
  const left = Math.min(x, ax, bx, ex), right = Math.max(x, ax, bx, ex);
  const top = Math.min(y, ay, by, ey), bottom = Math.max(y, ay, by, ey);
  const nearby = [];
  for (const b of boxes) {
    if (b.x + b.rx >= left && b.x - b.rx <= right && b.y + b.ry >= top && b.y - b.ry <= bottom) nearby.push(b);
  }
  if (!nearby.length) return 0;
  const steps = Math.min(360, Math.ceil(Math.max(right - left, bottom - top) / 4) + 8);
  let cost = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    const cx = u * u * u * x + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * ex;
    const cy = u * u * u * y + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * ey;
    for (const b of nearby) {
      const dx = Math.abs(cx - b.x), dy = Math.abs(cy - b.y);
      if (dx >= b.rx || dy >= b.ry) continue;
      const depth = b.circle ? b.rx - Math.sqrt(dx * dx + dy * dy) : Math.min(b.rx - dx, b.ry - dy);
      if (depth <= 0) continue;
      cost += depth * depth * (b.circle ? 100 : 1);
      if (cost >= stop) return cost;
    }
  }
  return cost;
}

const angles = [[1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1],
  [1, -.5], [-1, .5], [.5, -1], [-.5, 1], [1, .5], [-1, -.5], [.5, 1], [-.5, -1]];

// Bias the two adjacent incoming and outgoing pairs apart at the central seal.
const arcs = { '143-3': -.085, '3-6': -.04, '3-14': -.10, '3-15': 0, '3-16': -.05, '3-29': -.04 };

export function pathFor(p, q, points, fast = false) {
  const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
  if (!d) return '';
  if(p.level===0&&q.frame){
    const dir=Math.sign(dx),gap=Math.min(Math.abs(q.frame.x),Math.abs(q.frame.x+q.frame.w));
    const [x,y]=clip(p,dir*gap,dy*.85);
    const [end,bottom]=clip(q,-dir,0);
    const gate=dir*(gap-12);
    return `M${x} ${y} C${gate} ${y+(bottom-y)*.52} ${gate*.74} ${bottom} ${end} ${bottom}`;
  }
  const nx = -dy / d, ny = dx / d;
  const curve = (a, b) => {
    const ax = dx / 3 + nx * a, ay = dy / 3 + ny * a;
    const bx = -dx / 3 + nx * b, by = -dy / 3 + ny * b;
    const [x, y] = clip(p, ax, ay), [ex, ey] = clip(q, bx, by);
    return [x, y, p.x + ax, p.y + ay, q.x + bx, q.y + by, ex, ey];
  };
  const atlas = p.atlas || q.atlas;
  const gentle = Math.min(370, d) * (atlas ? .065 : arcs[`${p.n}-${q.n}`] ?? .04);
  let best = curve(gentle, gentle);
  if (!fast && (!atlas || p.compact || q.compact)) {
    const boxes = obstacles(points, p, q);
    let cost = penalty(best, boxes, Infinity);
    // Try a shallow arc before bending opposite ends independently for an S-shaped passage.
    if (cost) search: for (const bend of [12, 24, 36, 52, 70, 92, 120, 155, 200, 255]) {
      if (bend > d * .58) break;
      for (const [a, b] of angles) {
        const next = curve(a * bend, b * bend);
        const value = penalty(next, boxes, cost);
        if (value < cost) { best = next; cost = value; }
        if (!cost) break search;
      }
    }
  }
  const [x, y, ax, ay, bx, by, ex, ey] = best.map(v => Math.round(v * 100) / 100);
  return `M${x} ${y}C${ax} ${ay} ${bx} ${by} ${ex} ${ey}`;
}
