import {rates} from './layout-audit.js';
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function outputNames(original) {
  const stem = original.replace(/\.docx$/i, '');
  return { thesis: stem + '排版後.docx', report: stem + '排版報告書.docx' };
}

function escapeXml(value) {
  return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function paragraph(text, {size=20,bold=false,color='243A31',after=18,before=0,keep=false}={}) {
  return '<w:p><w:pPr>'+(keep?'<w:keepNext/>':'')+'<w:spacing w:before="'+before+'" w:after="'+after+'" w:line="230" w:lineRule="auto"/></w:pPr><w:r><w:rPr>'+
    '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft JhengHei"/>'+(bold?'<w:b/>':'')+
    '<w:color w:val="'+color+'"/><w:sz w:val="'+size+'"/></w:rPr><w:t xml:space="preserve">'+escapeXml(text)+'</w:t></w:r></w:p>';
}
function compactLocation(where){
  return where.replace(/\d+(?:、\d+){2,}/g,list=>{
    const ranges=[];
    for(const n of list.split('、').map(Number)){
      const last=ranges.at(-1);
      if(last&&last[1]+1===n)last[1]=n;else ranges.push([n,n]);
    }
    return ranges.map(([a,b])=>a===b?String(a):a+'–'+b).join('、');
  });
}
function matrix(rows) {
  const widths=[1900,1120,3900,3286];
  function line(values,header,index,status){
    const fill=header?'285B49':index%2?'F1F6F3':'FFFFFF';
    const cells=values.map((v,i)=>{
      const attention=i===1&&status!=='符合'&&status!=='人工確認符合';
      const ink=header?'FFFFFF':attention?'883F1B':'243A31';
      return '<w:tc><w:tcPr><w:tcW w:w="'+widths[i]+'" w:type="dxa"/><w:shd w:fill="'+(attention&&!header?'FFF1E5':fill)+'"/></w:tcPr>'+
        paragraph(v,{bold:header||i===1,color:ink,after:0})+'</w:tc>';
    });
    return '<w:tr><w:trPr><w:cantSplit/>'+(header?'<w:tblHeader/>':'')+'</w:trPr>'+cells.join('')+'</w:tr>';
  }
  const records=rows.map((r,i)=>{
    const finding=r.expected&&r.expected===r.actual?r.actual:'規範　'+(r.expected||'待釐清')+'；輸出　'+(r.actual||'未辨識');
    return line([r.id+'　'+r.name,r.status,finding,compactLocation(r.status==='符合'&&r.id!==38?r.where.replace(/(第\s*\d+\s*段)「[^」]*」/g,'$1'):r.where)],false,i,r.status);
  });
  return '<w:tbl><w:tblPr><w:tblW w:w="10206" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar>'+
    ['top','bottom','left','right'].map(k=>'<w:'+k+' w:w="'+(['top','bottom'].includes(k)?35:68)+'" w:type="dxa"/>').join('')+
    '</w:tblCellMar></w:tblPr><w:tblGrid>'+widths.map(w=>'<w:gridCol w:w="'+w+'"/>').join('')+'</w:tblGrid>'+
    line(['檢核項目','結果','規範與輸出','核對位置'],true,0,'')+records.join('')+'</w:tbl>';
}
export async function createLayoutReport({original,source,date,start,changes,settings,warnings,rows,conferenceScore,differences=[],schoolNotes=[]}){
  const heading=t=>paragraph(t,{size:23,bold:true,color:'285B49',before:76,after:32,keep:true});
  const scores=conferenceScore||rates(rows),attachment=rows.find(r=>r.id===22);
  const body=[
    paragraph('論文排版報告書',{size:34,bold:true,color:'194938',after:64,keep:true}),
    paragraph(original+'　｜　'+date),paragraph('格式依據　'+source+'　｜　正文起點　第 '+(start+1)+' 段'),
    paragraph('排版檔案　'+outputNames(original).thesis),
    ...(conferenceScore?[paragraph('研討會雙欄　規範辨識 '+scores.recognition+'　自動排版符合 '+scores.automatic,{bold:true}),...conferenceScore.notices.map(t=>paragraph(t,{bold:true,color:'843C1A'})),paragraph('自動排版只計可套用的格式。篇幅、摘要長度、缺資料、須改原文及未指定項目不計入。'),...conferenceScore.manual.map(t=>paragraph(t,{color:'843C1A'}))]:[
    paragraph('格式辨識　'+scores.recognition+'　　 自動達成　'+scores.automatic+'　　 含人工確認　'+scores.achievement,{size:22,bold:true,color:'20573E',before:65}),
    paragraph('辨識率涵蓋 40 項；排版達成率分母為 '+scores.total+' 項，'+scores.separate+'。'),
    paragraph('審定書　'+attachment.status+'　｜　'+attachment.where,{bold:true,color:'843C1A'})]),
    heading('逐項檢核'),matrix(rows),
    ...(conferenceScore?.locations?.length?[heading('圖表與續表位置（瀏覽器量測）'),...conferenceScore.locations.map(t=>paragraph(t,{size:19,after:6}))]:[]),
    heading('套用設定與依據'),
    ...settings.map(s=>paragraph(s.label+'　'+s.value+'　｜　'+(s.evidence||'使用者指定'))),
    heading('實際修改'),...(changes.length?changes:['選取的設定與原檔一致。']).map(t=>paragraph(t)),
    ...(differences.length?[heading('原稿題名差異　'+differences.length+' 筆（正文不含自動編號，未改寫）'),...differences.map(t=>paragraph(t))]:[]),
    heading('送審前確認'),...[...schoolNotes,...warnings.filter(s=>!s.startsWith('〔'))].map(t=>paragraph(t))
  ].join('');
  const zip = new JSZip();
  zip.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels','<Relationships xmlns="'+REL+'"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml','<w:document xmlns:w="'+W+'"><w:body>'+body+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="750" w:right="850" w:bottom="750" w:left="850"/></w:sectPr></w:body></w:document>');
  return zip.generateAsync({ type: 'blob', mimeType: MIME, compression: 'DEFLATE' });
}
