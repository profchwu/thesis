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

function paragraph(text, { size = 21, bold = false, color = '253735', after = 72, page = false } = {}) {
  return '<w:p><w:pPr>' + (page ? '<w:pageBreakBefore/>' : '') +
    '<w:spacing w:after="' + after + '" w:line="270" w:lineRule="auto"/></w:pPr><w:r><w:rPr>' +
    '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft JhengHei"/>' +
    (bold ? '<w:b/>' : '') + '<w:color w:val="' + color + '"/><w:sz w:val="' + size +
    '"/></w:rPr><w:t xml:space="preserve">' + escapeXml(text) + '</w:t></w:r></w:p>';
}

export async function createLayoutReport({ original, source, date, start, changes, settings, warnings, rows, schoolNotes = [] }) {
  const title = (text, page = false) => paragraph(text, { size: 33, bold: true, color: '214F48', after: 180, page });
  const scores=rates(rows),attachment=rows.find(r=>r.id===22);
  const matrix=[];
  for(const [a,b] of [[1,7],[8,13],[14,21],[22,27],[28,33],[34,37],[38,40]]){
    matrix.push(title('逐項檢核　'+a+'–'+b,true));
    for(const row of rows.slice(a-1,b)){
      matrix.push(paragraph(row.id+'　'+row.name+'　｜　'+row.status,{bold:true,color:'214F48',after:30}),
        paragraph('規範　'+(row.expected||'未取得明確依據')+'　　輸出　'+(row.actual||'未辨識'),{after:18}),
        paragraph('位置　'+row.where,{size:19,after:100}));
    }
  }
  const body = [
    title('論文排版報告書'),
    paragraph('原始論文　' + original), paragraph('排版檔案　' + outputNames(original).thesis),
    paragraph('格式依據　' + source), paragraph('產生時間　' + date),
    paragraph('套用範圍　自第 ' + (start + 1) + ' 段起。分節及封面依選取規則處理。'),
    paragraph('格式辨識率　'+scores.recognition+'　　 自動排版達成率　'+scores.automatic+'　　 含人工確認　'+scores.achievement,{bold:true,size:24}),
    paragraph('辨識率按 40 個共通檢核點計。排版達成率按其餘 39 項計，納入輸出抽核符合及人工確認符合；未選取、待確認及不符均不計分。各校另訂事項列於送審前確認。',{size:19}),
    paragraph('送審附件另列　考試審定書：'+attachment.status,{bold:true}),
    paragraph('核對位置　'+attachment.where,{size:19}),
    paragraph('實際修改', { size: 26, bold: true, color: '214F48', after: 100 }),
    ...changes.map(s => paragraph('•　' + s)),
    ...(changes.length ? [] : [paragraph('選取設定與原檔一致，無新增修改。')]),
    title('套用設定與依據', true),
    ...settings.flatMap(({ label, value, evidence }) => [
      paragraph(label + '　' + value, { bold: true, after: 16 }),
      paragraph(evidence || '使用者指定', { size: 19, color: '4B605A', after: 90 })
    ]),
    ...matrix,
    title('送審前確認', true),
    ...schoolNotes.map(s=>paragraph(s)),
    ...warnings.filter(s=>!s.startsWith('〔')).map(s => paragraph(s)),
    paragraph('完整段落位置請參閱同次排版的修改明細。', { bold: true })
  ].join('');
  const zip = new JSZip();
  zip.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels','<Relationships xmlns="'+REL+'"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml','<w:document xmlns:w="'+W+'"><w:body>'+body+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1100" w:right="1200" w:bottom="1100" w:left="1200"/></w:sectPr></w:body></w:document>');
  return zip.generateAsync({ type: 'blob', mimeType: MIME, compression: 'DEFLATE' });
}
