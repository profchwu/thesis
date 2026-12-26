import {names} from './structure.js';

const keys=['paper','top','bottom','left','right','coverMargins','coverMargins','coverMargins','coverMargins','cjk','latin','size','line'];
const labels=['紙張','正文上邊界','正文下邊界','正文左邊界','正文右邊界','封面上邊界','封面下邊界','封面左邊界','封面右邊界','正文字型（中文）','正文字型（西文）','正文字級','正文行距',...names];
const visual=new Set([19,22,28,31,32,33,34,37,38,39]);
function value(sample,id){
  if(id>=14)return sample.structureProfile?.[id]?.value||'';
  const raw=sample[keys[id-1]]?.value||'';
  return id>=6&&id<=9?(raw.split('/')[id-6]||'').trim():String(raw);
}
function location(sample,id){
  const area=id===1?'正文起始節':id<=5?'正文各節頁面設定':id<=9?'封面獨立節':id<=13?'第一章一般正文段落':'正文起點及對應標題';
  const where=sample.structureProfile?.[id]?.at||area;
  const positions=Array.from(where.matchAll(/第 (\d+) 段「/g),m=>m[1]);
  if(positions.length<=3)return where;
  return where.split('、第 ')[0]+'；其餘段號 '+positions.slice(1).join('、');
}
export function assess(source,output,rules,enabled){
  return labels.map((name,index)=>{
    const id=index+1, expected=value(source,id),actual=value(output,id);
    const selected=id<14?!!rules[keys[index]]?.enabled:enabled.has(id);
    const manual=(visual.has(id)&&!output.structureProfile?.[id]?.verified)||!expected||!actual;
    let status=!selected?'未選取':manual?'待人工確認':expected===actual?'符合':'不符';
    if((id===10||id===11)&&selected&&enabled.has(39)){
      const key=keys[index],family=source.structureProfile?.[39]?.tableFonts?.[key];
      const checked=output.structureProfile?.[39]?.fontCheck;
      if(family===expected&&expected&&checked?.count){
        const mixed=checked[key].some(name=>name!==family);
        return {id,name:name.replace('正文','正文及圖表'),expected,actual:mixed?actual+'；圖表混用 '+checked[key].join('、'):actual,
          selected,status:mixed?'不符':status,where:'正文、表格與圖表標題（'+checked.count+' 個圖表文字片段）'};
      }
    }
    if(id===19&&expected==='中英文'&&selected&&output.structureProfile?.[19]?.absent)return {id,name,expected,actual:output.structureProfile[19].absent,selected,status:'不符',where:location(output,id)};
    if(id>=19&&id<=21&&selected&&source.structureProfile?.[id]?.points){
      const want=source.structureProfile[id].points,got=output.structureProfile?.[id]?.points;
      return {id,name,expected:expected+' '+want+' pt',actual:actual+' '+(got?got+' pt':'字級不一致或未指定'),
        selected,status:got===want?status:'不符',where:location(output,id)};
    }
    if(id===18&&selected&&expected&&actual===expected+'初稿')
      return {id,name,expected,actual,selected,status:'原稿保留',where:location(output,id),draft:true};
    if(id===22&&selected&&!actual&&output.structureProfile?.[22]?.missing)status='缺件';
    return {id,name,expected,actual,selected,status,where:location(output,id)};
  });
}
export function rates(rows){
  const count=rows.filter(r=>r.expected).length;
  const draft=rows.some(r=>r.id===18&&r.draft),total=draft?38:39;
  const separate=draft?'審定書及封面「初稿」另列':'審定書另列';
  const passed=rows.filter(r=>r.id!==22&&['符合','人工確認符合'].includes(r.status)).length;
  const automatic=rows.filter(r=>r.id!==22&&r.status==='符合').length;
  return {total,separate,automatic:automatic+'/'+total+'（'+(100*automatic/total).toFixed(1)+'%）',recognition:count+'/40（'+(count*2.5)+'%）',achievement:passed+'/'+total+'（'+(100*passed/total).toFixed(1)+'%）'};
}
