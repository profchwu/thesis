// Embed a small workbook made from the values already displayed by a linked
// chart. Keep the chart, its styling, its label cache and its edit-data feature.
const C='http://schemas.openxmlformats.org/drawingml/2006/chart';
const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const S='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const PKG='http://schemas.openxmlformats.org/package/2006/relationships';
const TYPES='http://schemas.openxmlformats.org/package/2006/content-types';
const kids=(node,key)=>Array.from(node.children).filter(n=>n.localName===key);
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const serialize=d=>new XMLSerializer().serializeToString(d);
const parse=s=>new DOMParser().parseFromString(s,'application/xml');

function cachedRanges(chart){
  const ranges=[];
  for(const f of chart.getElementsByTagNameNS('*','f')){
    const parent=f.parentElement;
    const kind={numRef:'numCache',strRef:'strCache',datalabelsRange:'dlblRangeCache'}[parent.localName];
    const cache=kind&&kids(parent,kind)[0];
    if(!cache)return null;
    const count=Number(kids(cache,'ptCount')[0]?.getAttribute('val'));
    if(!Number.isSafeInteger(count)||count<1||count>1048576)return null;
    const cells=[];
    for(const pt of kids(cache,'pt')){
      const i=Number(pt.getAttribute('idx')),v=kids(pt,'v')[0]?.textContent;
      if(!Number.isSafeInteger(i)||i<0||i>=count||v===undefined)return null;
      if(kind==='numCache'&&v!==''&&!Number.isFinite(Number(v)))return null;
      cells.push({i,v,numeric:kind==='numCache'&&v!==''});
    }
    ranges.push({f,count,cells});
  }
  return ranges.length&&ranges.length<=16384?ranges:null;
}
function column(i){
  let s='';
  for(i++;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;
  return s;
}
async function workbook(ranges){
  const zip=new JSZip(),rows=new Map();
  for(const [j,{f,count,cells}] of ranges.entries()){
    const col=column(j);
    f.textContent='ChartData!$'+col+'$1'+(count>1?':$'+col+'$'+count:'');
    for(const {i,v,numeric} of cells){
      if(!rows.has(i))rows.set(i,[]);
      rows.get(i).push('<c r="'+col+(i+1)+'"'+(numeric?'><v>'+esc(v)+'</v>':' t="inlineStr"><is><t xml:space="preserve">'+esc(v)+'</t></is>')+'</c>');
    }
  }
  zip.file('[Content_Types].xml','<Types xmlns="'+TYPES+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
  const rel=(type,target)=>'<Relationships xmlns="'+PKG+'"><Relationship Id="rId1" Type="'+R+'/'+type+'" Target="'+target+'"/></Relationships>';
  zip.file('_rels/.rels',rel('officeDocument','xl/workbook.xml'));
  zip.file('xl/_rels/workbook.xml.rels',rel('worksheet','worksheets/sheet1.xml'));
  zip.file('xl/workbook.xml','<workbook xmlns="'+S+'" xmlns:r="'+R+'"><sheets><sheet name="ChartData" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file('xl/worksheets/sheet1.xml','<worksheet xmlns="'+S+'"><sheetData>'+[...rows].sort(([a],[b])=>a-b).map(([i,c])=>'<row r="'+(i+1)+'">'+c.join('')+'</row>').join('')+'</sheetData></worksheet>');
  return zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
}
export async function embedLinkedCharts(zip,changes,warnings){
  const types=parse(await zip.file('[Content_Types].xml').async('string'));
  let changed=false,serial=0;
  for(const file of zip.file(/^word\/charts\/_rels\/[^/]+\.xml\.rels$/)){
    const path=file.name.replace('/_rels/','/').replace(/\.rels$/,'');
    const rels=parse(await file.async('string'));
    const external=Array.from(rels.documentElement.children).filter(r=>r.getAttribute('TargetMode')==='External'&&/\/(oleObject|package)$/.test(r.getAttribute('Type')));
    if(!external.length||!zip.file(path))continue;
    const chart=parse(await zip.file(path).async('string'));
    const sources=chart.getElementsByTagNameNS(C,'externalData');
    const rel=external.find(r=>r.getAttribute('Id')===sources[0]?.getAttributeNS(R,'id'));
    if(!rel)continue;
    const ranges=sources.length===1&&cachedRanges(chart);
    if(!ranges){warnings.push(path+'：外部圖表缺少可重建的資料，請在 Word 檢查連結來源。');continue;}
    let name;
    do{name='thesisChartData'+(++serial)+'.xlsx';}while(zip.file('word/embeddings/'+name));
    const part='word/embeddings/'+name;
    zip.file(part,await workbook(ranges));
    rel.removeAttribute('TargetMode');rel.setAttribute('Type',R+'/package');rel.setAttribute('Target','../embeddings/'+name);
    const over=types.createElementNS(TYPES,'Override');
    over.setAttribute('PartName','/'+part);over.setAttribute('ContentType','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    types.documentElement.append(over);
    zip.file(path,serialize(chart));zip.file(file.name,serialize(rels));changed=true;
    changes.push(path+'：將圖表已儲存的數值及標籤內嵌至 Word；圖表改用文件內的資料表。');
  }
  if(changed)zip.file('[Content_Types].xml',serialize(types));
}
