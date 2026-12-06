import {exportPDF} from './ai-report.js';

const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const elements=(node,tag)=>Array.from(node.getElementsByTagNameNS(W,tag));
const text=node=>elements(node,'t').map(t=>t.textContent).join('');
const escape=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const css=`
*{box-sizing:border-box}body{margin:0;color:#243a31;font:14px/1.45 "Microsoft JhengHei","PingFang TC",sans-serif}
.report-page{background:white;width:794px;height:1123px;padding:40px 48px 54px;position:relative;overflow:hidden}
.page-content{height:100%;overflow:hidden}.report-block{overflow-wrap:anywhere}
.report-footer{position:absolute;bottom:18px;left:48px;right:48px;border-top:1px solid #c8d8cd;padding-top:5px;display:flex;justify-content:space-between;color:#50695b;font-size:11px}
p{margin:0;padding:1px 0}h1,h2{margin:0;color:#194938}h1{font-size:24px;padding-bottom:5px}h2{font-size:17px;padding:7px 0 3px}
.audit-grid{display:grid;grid-template-columns:19% 12% 38% 31%;font-size:13px}.audit-grid span{padding:3px 5px;min-width:0}
.audit-header{background:#285b49;color:white;font-weight:bold}.shade{background:#f1f6f3}.attention{background:#fff1e5;color:#843c1a;font-weight:bold}
`;
function chunks(s,size){
  const chars=Array.from(s),out=[];
  for(let i=0;i<chars.length;i+=size)out.push(chars.slice(i,i+size).join(''));
  return out;
}
export async function createLayoutPDF(word,progress){
  const zip=await JSZip.loadAsync(await word.arrayBuffer());
  const xml=new DOMParser().parseFromString(await zip.file('word/document.xml').async('string'),'application/xml');
  const blocks=[];
  for(const item of elements(xml,'body')[0].children){
    if(item.localName==='p'){
      const tag=elements(item,'keepNext').length?(blocks.length?'h2':'h1'):'p';
      for(const part of chunks(text(item),700)){
        const content=escape(part);
        blocks.push('<div class="report-block"><'+tag+'>'+(elements(item,'b').length?'<b>'+content+'</b>':content)+'</'+tag+'></div>');
      }
    }else if(item.localName==='tbl'){
      for(const [i,row] of elements(item,'tr').entries()){
        const cells=elements(row,'tc').map(text);
        const parts=cells.map(c=>chunks(c,280));
        for(let n=0;n<Math.max(...parts.map(p=>p.length));n++){
          const cellsHTML=parts.map((p,j)=>'<span class="'+(i&&j===1&&!['符合','人工確認符合'].includes(cells[1])?'attention':'')+'">'+escape(p[n]??(n&&j===0?'續　'+cells[0]:''))+'</span>').join('');
          blocks.push('<div class="report-block audit-grid '+(i?'audit-row '+(i%2?'shade':''):'audit-header')+'">'+cellsHTML+'</div>');
        }
      }
    }
  }
  return exportPDF('<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><style>'+css+'</style><body>'+blocks.join('')+'</body></html>',progress,{title:'論文排版報告書',subject:'論文格式與逐項排版檢核',footer:'論文完稿室｜排版報告書'});
}
