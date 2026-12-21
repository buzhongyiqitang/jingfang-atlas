const turn = 2 * Math.PI;

// 仅选一条最短来路分配扇区。画线仍用原始主线，合方的其他来路不丢失。
export function radialLayout(nodes, { familyRoot, familyLevels, layoutEdges = [] }) {
  const tree = new Map(nodes.map(({ n }) => [n, { n, level: familyLevels.get(n), children: [] }]));
  const root = tree.get(familyRoot);
  for (const { a, b } of layoutEdges) {
    const parent = tree.get(a), child = tree.get(b);
    if (parent && child && child.level === parent.level + 1 && (!child.parent || a < child.parent.n)) {
      child.parent = parent;
    }
  }
  const rings = [];
  for (const node of tree.values()) {
    if (node !== root) (node.parent ?? root).children.push(node);
    (rings[node.level] ??= []).push(node);
  }
  for (const ring of [...rings].reverse()) for (const node of ring) {
    const children = node.children;
    children.sort((a, b) => b.depth - a.depth || a.n - b.n);
    node.depth = children.length ? children[0].depth + 1 : 0;
    node.total = children.reduce((sum, child) => sum + child.share, 0);
    node.share = Math.max(1, .35 + .65 * node.total);
  }

  // 较深的两支优先占据长轴的两端；短枝留在中间。直链沿用母方的角度。
  const alternate = root.children.filter((_, i) => i % 2);
  root.children = [...root.children.filter((_, i) => !(i % 2)), ...alternate];
  // 非树边常来自同层合方或两个分支共用的后代。让相关的两支相邻，避免长线穿过主方。
  for (const ring of rings.slice(1)) for (const node of ring) node.branch = node.parent?.branch ?? node;
  for (const { a, b } of [...layoutEdges].sort((x, y) => x.a - y.a || x.b - y.b)) {
    const from = tree.get(a)?.branch, to = tree.get(b)?.branch;
    if (!from || !to || from === to) continue;
    const siblings = root.children;
    const i = siblings.indexOf(from), j = siblings.indexOf(to);
    const gap = Math.abs(i - j);
    if (gap <= 1 || gap === siblings.length - 1) continue;
    const anchor = Math.min(i, j), [move] = siblings.splice(Math.max(i, j), 1);
    siblings.splice(gap <= siblings.length / 2 ? anchor + 1 : anchor || siblings.length, 0, move);
  }
  root.angle = 0;
  root.span = turn;
  for (const ring of rings) for (const node of ring) {
    if (!node.children.length) continue;
    const span = node === root ? turn : Math.min(node.span, 1.45);
    const unit = span / node.total;
    let start = node === root ? -node.children[0].share * unit / 2 : node.angle - span / 2;
    for (const child of node.children) {
      child.span = unit * child.share;
      child.angle = start + child.span / 2;
      start += child.span;
    }
  }

  const points = new Map();
  let major = 0;
  for (const [level, ring] of rings.entries()) {
    // 由最小夹角保证同层点击区互斥，短轴也须越过上一层的长轴。
    const arc = Math.min(Math.PI, ...ring.map(p => p.span));
    const minor = level ? Math.max(level === 1 ? 155 : major + 49, 27 / Math.sin(arc / 2)) : 0;
    major = level ? minor + 68 : 0;
    for (const node of ring) {
      const { n, angle } = node;
      const x = major * Math.cos(angle), y = minor * Math.sin(angle);
      const down = node.children.length, hub = down > 0 || node === root;
      const r = node === root ? Math.min(80, 46 + tree.size * .63) : hub ? 15 : 10;
      points.set(n, { n, x, y, r, hub, root: node === root, level, down, weight: down * 10 - level,
        side: y < 0 ? 't' : 'b', atlas: true, compact: true });
    }
  }
  return points;
}
