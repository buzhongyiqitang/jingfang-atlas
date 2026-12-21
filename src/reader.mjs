import './checklist.css';
import {esc, icon, no} from './ink.mjs';
import {bindSearch, searchIndex, typing} from './match.mjs';
import {isStep} from '../lenses/generation.mjs';
import {comparisonSection,evidence} from './panels.mjs';
import {sheetText,proofEntries,doseNotice} from './clean.mjs';

const groups = {up: '演化上游', stem: '方干参照', down: '直接衍方', based: '以本方为方干'};
const normalize = s => String(s).normalize('NFKC').toLowerCase().replace(/\s+/g, '');
const action = (key, label, symbol) => `<button type="button" data-reader-action="${key}">${icon(symbol)}${label}</button>`;

export function mountReader({getView, reveal, edit, editEdge, associate, compare, editComparison, removeComparison, restoreComparison, viewComparison}) {
  const comparisonsActions = {compare, editComparison, removeComparison, restoreComparison, viewComparison};
  const dialog = document.createElement('dialog');
  dialog.id = 'catalogReader';
  dialog.setAttribute('aria-labelledby', 'readerTitle');
  dialog.innerHTML = `
    <header class="rd-bar">
      ${action('index', '方目', 'book')}
      <h2 id="readerTitle">全库校核</h2>
      <span id="readerCount" role="status"></span>
      <button type="button" data-reader-action="back" hidden>${icon('back')}返回</button>
      <button type="button" data-reader-action="close" title="关闭（Esc）" aria-label="关闭全库校核">${icon('cross')}</button>
    </header>
    <div class="rd-body">
      <section class="rd-index" aria-label="方目">
        <label class="rd-field">${icon('search')}
          <input type="search" id="readerQuery" placeholder="方名、别名或编号" aria-label="搜索方名、别名或编号" autocomplete="off" enterkeyhint="search" aria-controls="readerList" aria-keyshortcuts="/ Control+f">
          <kbd>/</kbd>
        </label>
        <div id="readerList" aria-label="方剂列表" role="group"></div>
      </section>
      <section class="rd-sheet" aria-label="直接关系">
        <div id="readerHead"></div>
        <div id="readerContent" tabindex="0" role="region" aria-label="关系核对"></div>
      </section>
    </div>`;
  document.body.append(dialog);
  const find = selector => dialog.querySelector(selector);
  const query = find('#readerQuery'), list = find('#readerList');
  const head = find('#readerHead'), content = find('#readerContent');
  const back = find('[data-reader-action="back"]');
  const history = [];
  let records, selected, resume, lookup;

  function indexView() {
    const {catalog, edges, comparisons = [], comparisonEdits = []} = getView();
    records = new Map(catalog.map(row => [row.n, {
      ...row, aliases: [...row.aliases ?? [], ...row.variants ?? []],
      links: {up: [], stem: [], down: [], based: [], compare: [], hidden: []},
    }]));
    lookup = searchIndex([...records.values()]);
    for (const edge of edges) {
      const a = records.get(edge.a), b = records.get(edge.b);
      if (!a || !b) continue;
      const step = isStep(edge);
      a.links[step ? 'down' : 'based'].push(edge);
      b.links[step ? 'up' : 'stem'].push(edge);
    }
    function indexComparison(edge, key) {
      const a = records.get(edge.a), b = records.get(edge.b);
      if (!a || !b) return;
      a.links[key].push(edge);
      b.links[key].push(edge);
    }
    for (const edge of comparisons) indexComparison(edge, 'compare');
    for (const {before, edge} of comparisonEdits) if (before && !edge) indexComparison(before, 'hidden');
  }

  function renderList(position) {
    const term = normalize(query.value).replace(/^(?:#|第)?(\d+)号?$/, '$1');
    const hits = lookup(term);
    // Keep the edited row in place even if its new name no longer matches the search.
    if (term && position?.index >= 0 && records.has(position.n)) {
      const i = hits.findIndex(hit => hit.n === position.n);
      if (i >= 0) hits.splice(i, 1);
      hits.splice(position.index, 0, records.get(position.n));
    }
    find('#readerCount').textContent = `${hits.length} 方`;
    list.innerHTML = hits.map(row => `<button type="button" tabindex="-1" data-reader-n="${row.n}">
      <small>${no(row.n)}</small><span>${esc(row.name)}</span></button>`).join('') ||
      `<div class="rd-empty">${records.size ? `没有匹配的方剂${action('reset', '清空搜索', 'cross')}` : '方库为空'}</div>`;
    list.scrollTop = 0;
    return hits[0]?.n;
  }

  function relation(edge, n) {
    const other = records.get(edge.a === n ? edge.b : edge.a);
    const label = esc((edge.types || [edge.t]).join(' / '));
    const proof = proofEntries(edge);
    return `<div class="rd-relation">
      <button type="button" data-reader-jump="${other.n}"><small>${no(other.n)}</small><span>${esc(other.name)}</span></button>
      <span class="rd-kind">${label}</span>
      ${editEdge ? `<button type="button" data-reader-action="editEdge" data-a="${edge.a}" data-b="${edge.b}" aria-label="编辑关系：${esc(other.name)}">编辑关系</button>` : ''}
      ${proof.length ? `<details class="rd-proof"><summary>依据 <small>${proof.length}</small></summary>${evidence(edge,false)}</details>` : ''}
    </div>`;
  }

  function sheetFields(row) {
    const fields = [['comp','组成'],['original','原文'],['root','方干'],['eye','方眼'],['force','方势'],['method','法度'],['pattern','病属'],['analysis','方解']];
    return fields.map(([key,label]) => {
      const text = sheetText(row,key);
      if (!text) return '';
      const commentary = key === 'analysis' ? ' commentary' : '';
      const body=key === 'analysis' ? text.split(/\n\s*\n/).map(part => `<p class="prose">${esc(part)}</p>`).join('') : `<div class="prose">${esc(text)}</div>`;
      return `<section class="rd-text${commentary}" data-field="${key}"><h4>${label}</h4>${body}${key==='comp'&&!row.user?`<small>${doseNotice}</small>`:''}</section>`;
    }).join('');
  }

  function show(n, position) {
    selected = records.get(n);
    back.hidden = !history.length;
    const old = list.querySelector('[tabindex="0"]');
    old?.removeAttribute('aria-current');
    if (old) old.tabIndex = -1;
    const row = list.querySelector(`[data-reader-n="${n}"]`);
    row?.setAttribute('aria-current', 'true');
    if (row) row.tabIndex = 0;
    if (position) list.scrollTop = position.left;
    else row?.scrollIntoView({block: 'nearest'});
    if (!selected) {
      head.hidden = true;
      head.replaceChildren();
      content.replaceChildren();
      return;
    }
    head.hidden = false;
    head.innerHTML = `
      <div class="rd-heading"><small>第 ${no(n)} 方</small><h3 id="readerName" tabindex="-1">${esc(selected.name)}</h3></div>
      <div class="rd-actions">
        ${reveal ? action('reveal', '图中定位', 'focus') : ''}
        ${edit ? action('edit', '编辑方笺', 'edit') : ''}
        ${associate ? action('addUp', '添加上游', 'add') + action('addDown', '添加下游', 'add') : ''}
      </div>`;
    const {links} = selected;
    const direct = [['up','down'], ['stem','based']].map(keys => {
      const sections = keys.filter(key => links[key].length).map(key => `<section data-reader-group="${key}">
        <h4>${groups[key]}<small>${links[key].length}</small></h4>
        ${links[key].map(edge => relation(edge, n)).join('')}
      </section>`).join('');
      return sections && `<div class="rd-column">${sections}</div>`;
    }).join('');
    content.innerHTML = sheetFields(selected) + comparisonSection(n, records, links.compare, links.hidden, comparisonsActions) +
      (direct || (links.compare.length ? '' : '<p class="rd-empty">暂无直接关系</p>'));
    content.scrollTop = position?.right ?? 0;
  }

  function snapshot() {
    const index = [...list.children].indexOf(list.querySelector('[aria-current]'));
    return {n: selected.n, term: query.value, index, left: list.scrollTop, right: content.scrollTop};
  }
  function read(n, position) {
    dialog.dataset.pane = 'record';
    if (position && query.value !== position.term) {
      query.value = position.term;
      live.reset();
      renderList(position);
    }
    show(n, position);
    find('#readerName')?.focus({preventScroll: true});
  }
  function index(focusQuery = true) {
    dialog.dataset.pane = 'index';
    if (focusQuery) {
      query.focus();
      query.select();
    }
    list.querySelector('[aria-current]')?.scrollIntoView({block: 'nearest'});
  }
  function refresh() {
    history.length = 0;
    show(renderList());
  }
  function close() {
    if (dialog.open) dialog.close();
  }
  function open(n) {
    indexView();
    // Only an editor round trip resumes a search. Opening another project starts fresh.
    const saved = resume && (n == null || n === resume.n) && records.has(resume.n) ? resume : null;
    resume = null;
    if (!saved) history.length = 0;
    query.value = saved?.term ?? '';
    live.reset();
    const first = renderList(saved);
    const current = saved?.n ?? n;
    dialog.dataset.pane = records.has(current) ? 'record' : 'index';
    if (!dialog.open) dialog.showModal();
    show(records.has(current) ? current : first, saved);
    const focus = query.getClientRects().length ? (saved ? list.querySelector('[aria-current]') : query) : find('#readerName');
    if (focus !== query || !document.documentElement.classList.contains('phone')) focus?.focus({preventScroll: true});
  }

  const live = bindSearch(query, refresh);
  dialog.addEventListener('click', e => {
    e.stopPropagation();
    const button = e.target.closest('button');
    if (!button) return;
    const {readerAction: key, readerN, readerJump, a, b} = button.dataset;
    if (key === 'close') return close();
    if (key === 'index') return index(!document.documentElement.classList.contains('phone'));
    if (key === 'reset') {
      query.value = '';
      live.reset();
      refresh();
      return index();
    }
    if (live.sync()) return;
    if (readerN) {
      history.length = 0;
      return read(Number(readerN));
    }
    if (!selected) return;
    const n = selected.n;
    if (readerJump) {
      history.push(snapshot());
      if (!list.querySelector(`[data-reader-n="${readerJump}"]`)) {
        query.value = '';
        live.reset();
        renderList();
      }
      return read(Number(readerJump));
    }
    if (key === 'back') {
      const prev = history.pop();
      return read(prev.n, prev);
    }
    if (key === 'reveal') {
      close();
      return reveal(n);
    }
    if (['edit', 'editEdge', 'addUp', 'addDown'].includes(key) || comparisonsActions[key]) {
      resume = snapshot();
      close();
      if (key === 'compare') return compare(n);
      if (comparisonsActions[key]) return comparisonsActions[key](+a, +b, n);
      if (key === 'edit') return edit(n);
      if (key === 'editEdge') return editEdge(+a, +b, n);
      return associate(n, key === 'addUp');
    }
  });
  dialog.addEventListener('keyup', e => e.stopPropagation());
  dialog.addEventListener('keydown', e => {
    e.stopPropagation();
    if (live.composing || typing(e)) return;
    const {key, target} = e;
    if (key === '/' && target !== query || (e.ctrlKey || e.metaKey) && key.toLowerCase() === 'f') {
      e.preventDefault();
      return index();
    }
    if (e.altKey && key === 'ArrowLeft' && history.length) {
      e.preventDefault();
      return back.click();
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (key === 'Escape') {
      e.preventDefault();
      close();
    } else if (target === query && ['Enter', 'ArrowDown', 'ArrowUp'].includes(key)) {
      e.preventDefault();
      const row = list.querySelector('[aria-current]') ?? list.querySelector('[data-reader-n]');
      if (key === 'Enter') row?.click();
      else row?.focus();
    } else if (target.dataset.readerN && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) {
      e.preventDefault();
      const next = {ArrowUp: target.previousElementSibling ?? query, ArrowDown: target.nextElementSibling,
        Home: list.firstElementChild, End: list.lastElementChild}[key];
      if (next?.dataset.readerN) {
        history.length = 0;
        show(Number(next.dataset.readerN));
      }
      next?.focus();
    }
  });
  return {open, close};
}
