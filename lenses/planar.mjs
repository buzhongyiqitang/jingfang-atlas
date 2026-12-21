// Edges influence slots, never generations.
const TAU = Math.PI * 2;

// Keep the illustrated 桂枝汤 → 桂枝加芍药汤 → 桂枝加大黄汤 path on one ray.
// Only reserve slots when the corresponding edges and generations still exist.
function guideGuizhi(groups, byId) {
  const connects = (a, b) => byId.get(a)?.children.has(byId.get(b));
  if (!connects(3, 5) || !connects(5, 12) || byId.get(3).level !== 1 ||
      byId.get(5).level !== 2 || byId.get(12).level !== 3) return;
  for (const group of groups) {
    const { level, members } = group, count = members.length;
    if (level > 3) continue;
    function pin(n, slot) {
      const p = byId.get(n);
      if (p?.level !== level || slot >= count || members[slot].fixed) return;
      const from = members.indexOf(p);
      [members[slot], members[from]] = [p, members[slot]];
      p.fixed = true;
      group.guided = true;
    }
    if (level === 0) {
      pin(1, 0);
      pin(143, 1);
    } else if (level === 1) {
      pin(3, 0);
      if (connects(205, 28) || connects(205, 30)) pin(205, 1);
      if (connects(333, 29)) pin(333, 2);
    } else if (level === 2) {
      pin(5, 0);
      if (connects(3, 7)) pin(7, count - 1);
      if (connects(205, 28)) pin(28, Math.round(count / 10));
      if (connects(205, 30)) pin(30, Math.round(count / 6));
      if (connects(333, 29)) pin(29, Math.round(count / 4));
    } else pin(12, 0);
  }
}

function nearSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, x = p.x - a.x, y = p.y - a.y;
  const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy)));
  return (x - t * dx) ** 2 + (y - t * dy) ** 2 < 23 ** 2;
}

function arrange(groups, links, phase) {
  const slots = [];
  for (const { members, ring, guided } of groups) {
    const { cx, cy, rx, ry, level } = ring;
    const stagger = members.length > 1 ? (level % 2) / 2 : 0;
    members.forEach((p, i) => {
      let turn = (i + stagger + phase) / members.length;
      if (guided) {
        // Keep the reference arrows clear of the 桂枝汤 label as the rings turn together.
        const offset = (phase - 1.25) / 24;
        const compact = level === 1 && members.length === 4 && members[1].n === 205 && members[2].n === 333;
        turn = offset + (compact ? [0, 1, 2, 4][i] / 6 : (i - (level === 0 ? .5 : 0)) / members.length);
      }
      const angle = TAU * turn - Math.PI / 2;
      p.slot = { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle), index: slots.length };
      slots.push(p.slot);
    });
  }
  if (!links.length) return;
  const penalties = slots.map(a => slots.map(b => {
    if (a === b) return 0;
    let count = 0;
    for (const p of slots) if (p !== a && p !== b && nearSegment(p, a, b)) count++;
    return 120000 * count;
  }));
  function cost() {
    let sum = 0;
    for (const [a, b] of links) {
      const dx = a.slot.x - b.slot.x, dy = a.slot.y - b.slot.y;
      sum += (dx * dx + dy * dy) / a.children.size + penalties[a.slot.index][b.slot.index];
    }
    return sum;
  }
  let best = cost();
  for (let pass = 0; pass < 6; pass++) {
    let improved = false;
    for (const { members } of groups) {
      for (let i = 0; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
          const a = members[i], b = members[j];
          if (a.fixed || b.fixed) continue;
          [a.slot, b.slot] = [b.slot, a.slot];
          const value = cost();
          if (value < best - 1e-6) {
            best = value;
            improved = true;
          } else [a.slot, b.slot] = [b.slot, a.slot];
        }
      }
    }
    if (!improved) break;
  }
}

function label(p, side) {
  const { x, y } = p.slot;
  const dx = side === 'l' ? -1 : side === 'r' ? 1 : 0;
  const dy = side === 't' ? -1 : side === 'b' ? 1 : 0;
  const labelX = x + dx * (p.r + 12), labelY = y + dy * (p.r + 18);
  const labelAnchor = dx < 0 ? 'end' : dx > 0 ? 'start' : 'middle';
  return { text: { side, labelX, labelY, labelAnchor },
    x: labelX + dx * p.width / 2, y: labelY, half: p.width / 2, dx, dy };
}

function crosses(box, a, b, pad = 0) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const half = box.half + pad, height = 11 + pad;
  return Math.abs(2 * box.x - a.x - b.x) <= 2 * half + Math.abs(dx) &&
    Math.abs(2 * box.y - a.y - b.y) <= 2 * height + Math.abs(dy) &&
    Math.abs(dx * (box.y - a.y) - dy * (box.x - a.x)) <= height * Math.abs(dx) + half * Math.abs(dy);
}

function placeLabels(rows, links, w, h, corner) {
  for (const p of rows) {
    const { x, y } = p.slot;
    if (x + p.r > corner.x && y - p.r < corner.y) return false;
    if (rows.some(q => q !== p && (x - q.slot.x) ** 2 + (y - q.slot.y) ** 2 < (p.r + q.r + 14) ** 2)) return false;
    p.options = [];
    for (const side of ['t', 'b', 'l', 'r']) {
      const box = label(p, side);
      if (box.x - box.half < 12 || box.x + box.half > w - 12 || box.y < 23 || box.y > h - 23) continue;
      if (box.x + box.half > corner.x && box.y - 12 < corner.y) continue;
      if (rows.some(q => p !== q && Math.abs(q.slot.x - box.x) < q.r + box.half + 10 &&
          Math.abs(q.slot.y - box.y) < q.r + 21)) continue;
      box.cost = 1 - box.dx * (2 * x / w - 1) - box.dy * (2 * y / h - 1);
      // The main ray runs upward and the 葛根 branch leaves to the left.
      if (p.fixed && p.n === 3 && side !== 'r') box.cost += 50;
      for (const [a, b] of links) {
        const priority = a.fixed && b.fixed;
        if (crosses(box, a.slot, b.slot, priority ? 3 : 0)) box.cost += priority ? 12 : 3;
      }
      p.options.push(box);
    }
    if (!p.options.length) return false;
    p.options.sort((a, b) => a.cost - b.cost);
  }
  const order = [...rows].sort((a, b) => a.options.length - b.options.length || b.width - a.width);
  let budget = Math.max(500, 2 * order.length);
  function assign(i) {
    if (i === order.length) return true;
    if (--budget < 0) return false;
    const p = order[i];
    candidates: for (const box of p.options) {
      for (let j = 0; j < i; j++) {
        const other = order[j].box;
        if (Math.abs(box.y - other.y) < 30 && Math.abs(box.x - other.x) < box.half + other.half + 12) continue candidates;
      }
      p.box = box;
      if (assign(i + 1)) return true;
    }
    return false;
  }
  return assign(0);
}

function sidebar(panels, h, cell) {
  if (!panels.length) return { width: 0, height: 0 };
  const capacity = Math.max(1, Math.floor(((h - 24) / panels.length - 52) / 44));
  let columns = 0, height = 0;
  for (const panel of panels) {
    const cols = Math.ceil(panel.members.length / capacity);
    panel.rows = Math.ceil(panel.members.length / cols);
    columns = Math.max(columns, cols);
    height += 52 + panel.rows * 44;
  }
  return { width: columns * cell, height };
}

export function planar(nodes, edges, ranks) {
  const rows = [], layers = new Map(), byId = new Map();
  const maxReach = Math.max(4, ...Array.from(ranks.values(), r => r.reach || 0));
  for (const { n, name } of [...nodes].sort((a, b) => a.n - b.n)) {
    if (!Number.isFinite(n) || byId.has(n)) throw new TypeError(`方剂编号无效或重复：${n}`);
    const { level = -1, reach = 0, manual = false } = ranks.get(n) ?? {};
    const r = reach ? 10 + Math.round(11 * Math.sqrt(reach / maxReach)) : 9;
    const p = { n, level, reach, r, manual, width: 18 * Array.from(name).length, children: new Set() };
    if (!layers.has(level)) layers.set(level, []);
    layers.get(level).push(p);
    byId.set(n, p);
    rows.push(p);
  }
  const linked = rows.filter(p => p.level >= 0), dense = linked.length > 64;
  let links = [];
  if (!dense) {
    for (const { a, b } of edges) {
      const source = byId.get(a), target = byId.get(b);
      if (source?.level >= 0 && target?.level >= 0 && source !== target) source.children.add(target);
    }
    links = linked.flatMap(p => [...p.children].sort((a, b) => a.n - b.n).map(q => [p, q]));
    if (links.length > 120) links = [];
  }
  // Compress empty bands geometrically, preserving the actual level on every ring.
  let radius = 0;
  const groups = [...layers.keys()].filter(k => k >= 0).sort((a, b) => a - b).map(level => {
    const members = layers.get(level);
    radius = Math.max(radius + (level ? 64 : 48), members.length * 72 / TAU);
    return { level, members, radius };
  });
  if (links.length) guideGuizhi(groups, byId);
  const panels = [-2, -1].filter(k => layers.has(k)).map(level => ({ level, members: layers.get(level) }));
  const detached = rows.filter(p => p.level < 0);
  const cell = Math.max(150, ...detached.map(p => p.width + 2 * p.r + 48));
  const baseW = Math.max(1100, 2.65 * radius + 130);
  const inCorner = linked.length && detached.length === 1 && cell <= baseW / 3;
  const baseH = Math.max(740, 1.78 * radius + 110, Math.sqrt(detached.length * cell * 44 / 1.5) + 128);
  const phases = dense ? [0, .25] : [0, .25, -.25, .5, .125, -.125, .375, -.375];
  const maxWidth = Math.max(0, ...linked.map(p => p.width));
  for (let attempt = 0; attempt <= 6; attempt++) {
    // A final wide spacing accommodates even unusually long user-entered names.
    const scale = attempt === 6 ? Math.max(4, (maxWidth + 110) / 36) : 1.16 ** attempt;
    const h = Math.ceil(baseH * scale), panel = sidebar(panels, h, cell);
    const field = linked.length ? Math.ceil(Math.max(maxWidth + 48, baseW * scale)) : 0;
    const w = Math.max(1100, field + (inCorner ? 0 : panel.width));
    const corner = inCorner ? { x: w - cell, y: 96 } : { x: w, y: 0 };
    const cx = field / 2, cy = h / 2;
    for (const g of groups) {
      const part = g.radius / radius;
      g.ring = { level: g.level, cx, cy, rx: (cx - 78) * part, ry: (cy - 62) * part,
        label: g.level || g.members.some(p=>p.manual) ? `第 ${g.level + 1} 层` : '第一层 · 基础方干' };
    }
    const trays = [];
    const x = inCorner ? corner.x : field || (w - panel.width) / 2;
    let y = inCorner ? 12 : (h - panel.height) / 2;
    for (const panel of panels) {
      trays.push({ level: panel.level, x: x + 14, y: y + 20 });
      panel.members.forEach((p, i) => {
        p.slot = { x: x + Math.floor(i / panel.rows) * cell + p.r + 14, y: y + 56 + i % panel.rows * 44 };
        p.box = label(p, 'r');
      });
      y += 52 + panel.rows * 44;
    }
    let best = Infinity, winner;
    for (const phase of phases) {
      arrange(groups, links, phase);
      if (!placeLabels(linked, links, field, h, corner)) continue;
      let score = linked.reduce((sum, p) => sum + p.box.cost, 0);
      for (const [a, b] of links) {
        for (const p of linked) if (p !== a && p !== b && nearSegment(p.slot, a.slot, b.slot)) score += 8;
      }
      if (score >= best) continue;
      best = score;
      const points = new Map(rows.map(({ n, slot, r, level, reach, manual, box }) =>
        [n, { n, x: slot.x, y: slot.y, r, level, reach, manual, core: level === 0, ...box.text }]));
      winner = { points, rings: groups.map(g => g.ring), w, h, trays };
      if (dense || !linked.length) break;
    }
    if (winner) return winner;
  }
  throw new RangeError('无法完成星轨排布');
}
