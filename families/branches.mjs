const colors = ['jade', 'blue', 'red', 'gold', 'ink', 'blue'];

// 只并列主方的第一步衍方，不指定后代。合方的几条来路尽量同框。
const plans = {
  3: [
    ['去芍与龙牡', 16, 82, 81, 18],
    ['加芍与建中', 5, 66, 12],
    ['黄芪与新加', 9, 13],
    ['葛根与桂麻', 7, 31, 10, 8, 28, 30, 29],
    ['附子与续命', 6, 11, 4, 162],
    ['柴胡与芩连', 77, 14, 91, 253],
  ],
  205: [
    ['小青龙汤', 159],
    ['大青龙汤', 162],
    ['合桂枝与柴胡', 28, 30, 184],
    ['麻黄加术汤', 206],
  ],
  76: [
    ['柴胡配桂枝', 77, 215, 146],
    ['前胡与萸黄', 303, 305],
    ['柴胡配硝黄', 476, 217, 216],
    ['去半夏加栝蒌', 218, 479],
    ['香豉与防风', 219, 507, 184],
    ['四逆散与旋覆代赭', 475, 501],
  ],
  1002: [
    ['桂附与甘附', 21, 25, 142],
    ['四逆加人参', 431, 442],
    ['通脉与白通', 435, 492],
  ],
  1001: [
    ['四逆汤', 1002],
    ['干姜附子汤', 439],
    ['苓甘五味姜辛汤', 276],
    ['干姜建中与当归', 70, 437],
    ['苓术与王不留行', 204, 512],
  ],
  333: [
    ['桂枝二越婢一汤', 29],
    ['大青龙与文蛤', 162, 327],
    ['加半夏与加术', 331, 332],
  ],
  318: [
    ['黄芩配桂枝', 128, 14],
    ['黄芩配前胡', 273, 91],
    ['加半夏生姜', 317],
    ['阴旦与黄连阿胶', 316, 553],
  ],
  240: [
    ['甘草与柏皮', 242, 239],
    ['黄芩与芩芍', 338, 339],
    ['枳朴与大黄', 344, 336, 337, 354],
    ['姜薤与橘皮', 341, 243, 342, 405],
  ],
  439: [
    ['姜附配桂枝', 97, 100],
    ['姜附配参芪', 233, 488],
    ['龙骨与石脂', 445, 436],
    ['四逆与白通', 1002, 492],
  ],
  5: [['加大黄与建中', 12, 66], ['知母与解肌', 128, 93]],
  9: [['防己诸方', 137, 229, 230]],
  26: [['防己与附子', 196, 256]],
  68: [['韭子与大桂', 54, 62], ['前胡与干姜建中', 69, 70]],
  106: [['加桂、加参与酸枣仁', 105, 107, 505], ['竹叶石膏汤', 288]],
  143: [['芪芍与蛰虫', 60, 572], ['附子与乌头', 142, 180, 195], ['王不留行与甘遂', 512, 559]],
  201: [['桂枝与芩连', 200, 1003]],
  203: [['乌梅半夏与麦冬', 380, 467]],
  245: [['加苓与干姜', 244, 496, 440], ['半夏麻黄与小陷胸', 361, 414]],
  250: [['生姜泻心与黄连', 249, 253]],
  257: [['去芍麻辛附与三黄', 20, 194], ['当归与大黄附子', 364, 483]],
  288: [['竹叶加芪与生姜', 226, 466], ['竹皮与麦冬、栝蒌', 145, 467, 551]],
  313: [['加参苦酒与桃核', 312, 314]],
  412: [['小陷胸与附子泻心', 414, 482], ['葛根与干姜芩连', 513, 1003]],
  500: [['橘皮竹茹配豉与厚朴', 405, 563], ['竹茹配半夏', 565, 566]],
  159: [['加石膏与去麻黄', 160, 161], ['厚朴麻黄汤', 335]],
  66: [['黄芪与枳术', 67, 71], ['当归、前胡与干姜', 68, 69, 70]],
  16: [['加附子', 17, 24], ['加皂荚与麻辛附', 19, 20]],
  86: [['硝滑与石膏', 87, 88], ['紫石英煮散', 213]],
  532: [['去细辛加黄芩', 533, 534], ['加吴萸与姜', 535, 536, 538]],
};

function shortName(name) {
  const title = name.replace(/（.*$/, '').replace(/^(千金|圣济|圣惠|小品|古今录验|外台|深师|肘后)/, '');
  if ([...title].length <= 10) return title;
  const change = title.match(/(去.{1,8}加.{1,8}|加[^加]{1,8})汤$/u)?.[1];
  if (change && [...change].length <= 10) return change;
  if (change) return change.slice(change.lastIndexOf('加'));
  return [...title].length === 11 && title.endsWith('汤') ? title.slice(0, -1) : [...title].slice(0, 9).join('') + '…';
}

function combine(frames, members) {
  const target = frames.reduce((a,b) => a.members.length <= b.members.length ? a : b);
  target.members.push(...members);
  target.name = '';
}

function compact(frames) {
  // 只并平级短支，不拆同一首步的下游。仅余一组时保留归属，但图面不用框。
  while (frames.length > 1) {
    const i = frames.findIndex(f => f.members.length === 1);
    if (i < 0) break;
    combine(frames, frames.splice(i, 1)[0].members);
  }
}

function heading(members, levels, names) {
  const seeds = members.filter(n => levels.get(n) === 1).map(n => shortName(names.get(n)));
  if (seeds.length < 2) return seeds[0] || shortName(names.get(members[0]));
  const pair = seeds.join('与');
  return [...pair].length <= 10 ? pair : [...seeds[0]].slice(0, 9).join('') + '等';
}

// 截取浅层后，临时合并只剩一方的小框；展开时仍以完整分支为准。
export function displayBranches(frames, levels, names) {
  if (!frames?.length || !levels) return frames;
  if (frames.length === 1) return null;
  if (frames.every(f => f.members.length > 1)) return frames;
  const rows = frames.map(f => ({...f, members: [...f.members]}));
  compact(rows);
  if (rows.length < 2) return null;
  return rows.map(f => ({...f, name: f.name || heading(f.members, levels, names)}));
}

export function branches(group, nodes) {
  const visible = new Map(nodes.map(r => [r.n, r.name]));
  const edited = new Set(nodes.filter(r => r.user || r.editedFields?.some(k => k === 'name' || k === 'comp')).map(r => r.n));
  const trees = new Map();
  // 与研读路径共用最短来路。先分完整方群，最后才截取可见层级。
  for (const n of group.ids) {
    if (n === group.root) continue;
    const first = group.path(n)[0].b;
    if (!trees.has(first)) trees.set(first, []);
    trees.get(first).push(n);
  }

  const frames = [];
  for (const [name, ...seeds] of plans[group.root] ?? []) {
    const members = seeds.flatMap(n => trees.get(n) ?? []);
    if (!members.length) continue;
    // 同组内的直出方可能改为间接下游；消失或改录时不用旧题名。
    const intact = !edited.has(group.root) && seeds.every(n => members.includes(n) && !edited.has(n));
    frames.push({name: intact ? name : '', members});
    for (const n of seeds) trees.delete(n);
  }
  for (const members of trees.values()) {
    if (frames.length < colors.length) frames.push({name: '', members});
    else combine(frames, members);
  }
  compact(frames);
  return frames.map(({name, members}, i) => {
    const shown = members.filter(n => visible.has(n));
    if (!name && shown.length) name = heading(shown, group.levels, visible);
    return {id: `b${i + 1}`, name, color: colors[i], members: shown};
  }).filter(frame => frame.members.length);
}
