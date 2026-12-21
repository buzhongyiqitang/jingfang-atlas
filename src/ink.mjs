const paths={
 back:'M20 12H4m7-7-7 7 7 7',
 map:'M10 11 6 7m8 5 4-3m-5 6 3 4M2 4h5v4H2zM9 11h5v5H9zM17 4h5v5h-5zM15 18h5v4h-5z',
 orbit:'M21 12a9 9 0 1 1-9-9M17 12a5 5 0 1 1-5-5 5 5 0 0 1 5 5M12 12h.1M21 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
 chain:'M2 10h5v5H2zM17 3h5v5h-5zM17 16h5v5h-5zM7 12c7 0 2-7 10-7M7 13c7 0 2 6 10 6',
 book:'M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1v14',
 save:'M4 3h13l4 4v14H3V3zM7 3v6h9V3M7 21v-8h10v8',
 file:'M3 5h7l2 3h9v12H3zM4 12h16',help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4 2.8c-1 .4-1 1-1 2M12 17h.01',
 down:'m6 9 6 6 6-6',next:'m9 5 7 7-7 7',arrow:'M3 12h17M14 6l6 6-6 6',search:'M16 10a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0M14 15l7 6',
 undo:'M3 10h12a6 6 0 0 1 0 12h-3M9 4l-6 6 6 6',redo:'M21 10H9a6 6 0 0 0 0 12h3M15 4l6 6-6 6',
 history:'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v6l4 2',select:'M5 3l15 9-7 1 4 7-3 1-4-7-5 5z',
 hand:'M7 13V6a1.6 1.6 0 0 1 3.2 0v5-7a1.6 1.6 0 1 1 3.2 0v7-6a1.6 1.6 0 0 1 3.2 0v7-4a1.7 1.7 0 0 1 3.4 0v7a7 7 0 0 1-12 5L3 13c-1-2 1-3 2-2l2 2',
 link:'M8 17 18 6M11 6h7v7M8 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
 add:'M12 4v16M4 12h16',minus:'M4 12h16',cross:'m6 6 12 12M6 18 18 6',
 zone:'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M9 9h6v6H9z',
 snap:'M5 4v10a7 7 0 0 0 14 0V4h-5v10a2 2 0 0 1-4 0V4zM5 9h5m4 0h5',
 side:'M3 4h18v16H3zM15 4v16',edit:'m4 16 12-12 4 4-12 12-5 1zM13 7l4 4',
 fit:'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',more:'M4 12h.5m7.5 0h.5m7.5 0h.5',
 check:'M4 12l5 5L20 6',eye:'M2 12Q12-3 22 12 12 27 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',drive:'M6 4h12l4 11v5H2v-5zM2 15h20M6 17.5h.01M9 17.5h.01',
 alignX:'M12 2v20M5 6h14v4H5zM8 14h8v4H8z',alignY:'M2 12h20M6 5v14h4V5zM14 8v8h4V8z',
 spaceX:'M3 3v18M21 3v18M10 7h4v10h-4zM3 12h7m4 0h7',spaceY:'M3 3h18M3 21h18M7 10v4h10v-4zM12 3v7m0 4v7',
 group:'M3 4h7v6H3zM14 4h7v6h-7zM3 14h7v6H3zM14 14h7v6h-7z',
 focus:'M3 12h4m10 0h4M12 3v4m0 10v4M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M12 12h.1',
 note:'M4 3h16v13l-5 5H4zM15 21v-5h5M8 8h8m-8 4h5',delete:'M4 6h16M9 3h6M6 6l1 15h10l1-15M10 10v6m4-6v6',
};
export const icon=k=>`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[k]||paths.more}"/></svg>`;
export const esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
export const $=sel=>document.querySelector(sel);
export const no=n=>String(n).padStart(3,'0');
export const btn=(act,k,text='',title='',attrs='')=>`<button type="button" data-act="${act}" ${attrs} title="${esc(title||text)}" aria-label="${esc(title||text)}">${k?icon(k):''}${text?`<span>${esc(text)}</span>`:''}</button>`;
export const flag=x=>`aria-pressed="${!!x}"`;
export const split='<span class="divider"></span>';
export const dot=(color='jade')=>`<i class="dot" style="--tone:var(--${color})"></i>`;
export const num=(n,min,max)=>Math.max(min,Math.min(n,max));
export const shorten=(s,n=18)=>[...s].length>n?[...s].slice(0,n-1).join('')+'…':s;
