// Only for display of catalog fields. Never rewrite an edited field on read.
const internal = /撰写区|旧项目|知识库|转录本|整理本|初稿|草稿|第[一二三四五六七八九十\d]+稿|内部查询表|A818方条纹|经典经方方解\s*\d+[-–—]\d+页|讲稿|年会资料/i;
const address = /(?:条目起于|正文同题见|正文药列见|参内部方阵表|本地本)?[ \t]*(?:第[ \t]*)?[\d０-９]+(?:[ \t]*[、,，至到~～—–-][ \t]*(?:第[ \t]*)?[\d０-９]+)*[ \t]*行(?:[ \t]*第?[ \t]*[\d０-９]+[ \t]*列)?/g;
const volume = /《(?:[^《》\n]|《[^《》\n]+》)+》/g;
const file = /(?:(?:file:\/\/\/|[a-z]:[\\/]|\\\\|\.{0,2}\/)[^\n，。；：、“”‘’]*?|[^\s，。；：、·《》“”‘’（）()【】]*(?:[（(][^\n）)]*[）)])?)\.(?:md|markdown|txt|docx?|xlsx?|pdf|json|csv|tsv)(?:#L\d+(?:-L?\d+)?|:\d+(?::\d+)?)?/gi;

export function cleanText(text) {
  const raw = String(text ?? '');
  if (!/[\d０-９][ \t]*行|本地|转录|撰写区|旧项目|知识库|整理本|内部查询表|增广补正|\.(?:md|markdown|txt|docx?|xlsx?|pdf|json|csv|tsv)\b/i.test(raw)) return raw;
  let s = raw.replace(volume, title => internal.test(title) ? '' : title)
    .replace(/\d+\s*号本地(?:条文|三卷)?(?:录本|残录)[，；]?/g, '')
    .replace(/(?:撰写区|旧项目|知识库|本地)?(?:转录本|整理本)|本地(?=古籍|方解|方剂库|方表|录本|记录|条文|转录)/g, '')
    .replace(/本?转录作/g, '录作')
    .replace(/正文同题见第\s*\d+\s*行。|，参内部方阵表第\s*\d+\s*行|，正文药列见\s*\d+\s*行/g, '')
    .replace(address, '');
  if (/\.[a-z]/i.test(s)) s = s.replace(file, '');
  if (s === raw) return raw;
  return s.replace(/[(（【《][ \t]*(?:见|参见|参|据|来源|出处)?[：:]?[ \t]*[)）】》]/g, '')
    .replace(/^(?:见|参见|据|来源|出处)[：:]?\s*[。；]?$/gm, '')
    .replace(/[ \t]*[·，、；][ \t]*(?=[，。；、]|$)/gm, '')
    .replace(/([：:])[ \t]*[，、；]/g, '$1')
    .replace(/^[ \t]*[，。·、；：]+[ \t]*/gm, '').trim();
}

export function sourceText(text) {
  const raw = String(text ?? '');
  if (internal.test(raw)) return '';
  const s = cleanText(raw).trim();
  if (!s.match(volume) || /[\\/]|本地|方阵表|讲义|增广补正|经方探源|经典经方方解|\.\w+\b/.test(s)) return '';
  return s;
}

// Before custom was recorded, personal links could inherit catalog locators automatically.
export function proofSource(item) {
  const raw = String(item?.src ?? '');
  if (item?.custom) return raw;
  if (item?.user && !/(?:经典经方方解|撰写区|旧项目|知识库|转录本|整理本|\d+\s*行\s*·\s*(?:方解|原文|方干)|[《·].*\d+\s*行)/.test(raw)) return raw;
  return sourceText(raw || item?.file);
}

// Only remove editorial markers, not book names in formula names or “根据本方…” in a quotation.
function catalogText(text) {
  return cleanText(text).replace(/(?:【|（|\[)?(?:本轮新增|(?:释方)?补校(?:关系)?|据方解整理)(?:】|）|\])?[ \t]*[·：:]?[ \t]*/g, '').trim();
}

export function sheetText(row, key) {
  const value = row?.[key] ?? '';
  return row?.user || row?.editedFields?.includes(key) ? value : catalogText(value);
}

export function proofQuote(edge) {
  if (edge?.user || edge?.custom) return edge.quote ?? '';
  const primary = catalogText(edge?.quote);
  if (primary) return primary;
  for (const p of edge?.proofs || []) {
    const text = p.user || p.custom ? p.quote : catalogText(p.quote);
    if (text) return text;
  }
  return '';
}

// Keep every distinct proof readable while avoiding the duplicated top-level copy
// that older catalogs retained alongside proofs[].
export function proofEntries(edge) {
  const rows = edge ? [edge, ...(edge.proofs || [])] : [];
  const seen = new Set();
  return rows.filter(row => {
    const quote = row?.user || row?.custom ? String(row?.quote ?? '') : catalogText(row?.quote);
    const note = row?.user || row?.custom ? String(row?.note ?? '') : catalogText(row?.note);
    const src = row?.user || row?.custom ? proofSource(row) : sourceText(row?.src);
    const key = `${quote}\u0000${note}\u0000${src}\u0000${row?.kind ?? ''}`;
    if (seen.has(key) || (!quote && !note && !src)) return false;
    seen.add(key);
    return true;
  }).map(row => ({
    ...row,
    quote: row?.user || row?.custom ? String(row?.quote ?? '') : catalogText(row?.quote),
    note: row?.user || row?.custom ? String(row?.note ?? '') : catalogText(row?.note),
    src: row?.user || row?.custom ? proofSource(row) : sourceText(row?.src),
  }));
}

export const personalSource = edge => edge?.user || edge?.custom ? proofSource(edge) : '';
export const doseNotice = '数值照录，仅作研读，不是用药建议。';
