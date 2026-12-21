const groups={
  方干:['方干','半方干','去味方干','大半方干'],
  加减:['加减','加量','减量','加味','减味','衍化'],
  合方:['合方'],
  对照:['对照'],
};
const main=Object.keys(groups);
export const mainType=t=>main.find(k=>groups[k].includes(t));
const options=(list,value)=>list.map(k=>`<option value="${k}"${k===value?' selected':''}>${k}</option>`).join('');
const detailLabel=(k,t)=>k===t?'细分':`细分 · ${t}`;

export function typeField(quick,t='加减'){
  const k=mainType(t),list=groups[k];
  return `<div class="relation-type"><label>关系类型<select ${quick?'id="qType"':'name="t"'}>${options(main,k)}</select></label>
    <details class="relation-detail"${list.length===1?' hidden':''}><summary>${detailLabel(k,t)}</summary>
    <select name="subtype" aria-label="细分类型">${options(list,t)}</select></details></div>`;
}

// 暂时切到另一主项再切回来，也要保留上一次选中的细分。
export function bindType(scope,onChange){
  const field=scope.querySelector('.relation-type'),select=field.querySelector('select');
  const details=field.querySelector('details'),summary=details.querySelector('summary'),sub=details.querySelector('select');
  const remembered=new Map([[select.value,sub.value]]);
  const read=()=>mainType(sub.value)===select.value?sub.value:select.value;
  function update(){
    remembered.set(select.value,read());
    summary.textContent=detailLabel(select.value,read());
    onChange(read());
  }
  select.onchange=()=>{
    const k=select.value,list=groups[k];
    details.open=false;
    details.hidden=list.length===1;
    sub.innerHTML=options(list,remembered.get(k)??k);
    update();
  };
  sub.onchange=update;
  return read;
}

export function relationCommand(previous,edge,confirmed=false){
  const compare=edge.t==='对照',before=previous?{a:previous.a,b:previous.b}:null;
  const convert=before&&compare!==(previous.t==='对照');
  if(convert&&!confirmed)throw Error('请确认改判并移除原记录。');
  if(before&&(before.a===edge.a&&before.b===edge.b||compare&&before.b===edge.a&&before.a===edge.b)&&
    ['t','tag','quote','src'].every(k=>(previous[k]??'')===(edge[k]??'')))return null;
  return {type:convert?'convertRelation':compare?'editComparison':'editRelation',before,edge};
}
