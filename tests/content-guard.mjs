import {verifyOriginal} from '../content-guard.js';
import {typography} from '../typography.js';

// Run in the site's browser context with JSZip loaded. Fixtures are synthetic.
export async function runContentTests(){
  const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const ns='xmlns:w="'+W+'" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
  const p=t=>'<w:p><w:r><w:t>'+t+'</w:t></w:r></w:p>';
  const doc='<w:document '+ns+'><w:body>'+p('碩士論文初稿')+p('測試， 012')+
    '<w:p><w:r><w:tab/><w:noBreakHyphen/></w:r><m:oMath><m:r><m:t>x²</m:t></m:r></m:oMath></w:p>'+
    '<w:tbl><w:tr><w:tc>'+p('1.20')+'</w:tc><w:tc>'+p('3.1%')+'</w:tc></w:tr></w:tbl>'+
    '<w:p><w:r><w:pict><w:txbxContent>'+p('圖9-1')+'</w:txbxContent></w:pict></w:r></w:p>'+
    p('表4-1(績)')+'</w:body></w:document>';
  const make=(a,b)=>{
    const zip=new JSZip();
    for(const [name,body] of Object.entries({'document.xml':doc,'footnotes.xml':'<w:footnotes '+ns+'>'+p('註釋7')+'</w:footnotes>',
      'header1.xml':'<w:hdr '+ns+'>'+p('頁首6')+'</w:hdr>','media/image1.png':'binary-42',
      'charts/chart1.xml':'<chart><v>4.123</v></chart>'}))zip.file('word/'+name,body.replace(a,b));
    return zip.generateAsync({type:'blob'});
  };
  const source=await (await make()).arrayBuffer();
  await verifyOriginal(source,await make('<w:r>','<w:r><w:rPr><w:sz w:val="24"/></w:rPr>'));
  let caught=0;
  for(const [a,b] of [['初稿',''],['測試','試驗'],['，',','],[' 012','012'],['012','12'],['1.20','1.21'],['3.1%','3.10%'],['x²','x³'],['圖9-1','圖9-2'],['績','續'],['<w:noBreakHyphen/>',''],['<w:tab/>',''],['註釋7','註釋8'],['頁首6','頁首1'],['binary-42','binary-43'],['4.123','4.124']]){
    try{await verifyOriginal(source,await make(a,b));throw Error('Undetected change: '+a);}
    catch(e){if(!e.message.includes('原稿內容保護'))throw e;caught++;}
  }
  const table=n=>'<w:tbl><w:tr><w:tc>'+p('人數')+'</w:tc></w:tr><w:tr><w:tc>'+p(n)+'</w:tc></w:tr></w:tbl>';
  const pair=p('表4-1 統計')+table('123')+p('(續下頁)')+'<w:p/>'+
    '<w:p><w:r><w:t>表4-1 統計(</w:t></w:r><w:r><w:t>績</w:t></w:r><w:r><w:t>)</w:t></w:r></w:p>'+table('34');
  const pack=body=>new JSZip().file('word/document.xml','<w:document '+ns+'><w:body>'+body+'</w:body></w:document>').generateAsync({type:'blob'});
  const corrected=pair.replace('績','續');
  const input=await (await pack(pair)).arrayBuffer();
  await verifyOriginal(input,await pack(corrected),[],true);
  for(const [before,after,allowed] of [
    [pair,corrected,false],[pair,pair,true],[pair,corrected.replace('34','35'),true],
    [pair,corrected.replace('統計(','樣本('),true],[pair,corrected.replace('續</w:t>','續 </w:t>'),true],
    ...[pair.replaceAll('4-1','4-10'),pair.replaceAll('4-1','4-1-1'),pair.replaceAll('4-1','4-2'),pair.replace('人數','人次'),
      pair.replace('續下頁','下頁'),pair.replace('統計(','其他('),pair+pair].map(s=>[s,s.replace('績','續'),true])
  ]){
    try{
      await verifyOriginal(await (await pack(before)).arrayBuffer(),await pack(after),[],allowed);
      throw Error('Unexpected table marker exception');
    }catch(e){if(!e.message.includes('原稿內容保護'))throw e;caught++;}
  }
  const xml=new DOMParser().parseFromString('<w:document '+ns+'><w:body>'+p('第壹章 緒論')+p('第一節 研究目的')+p('正文原文')+'</w:body></w:document>','application/xml');
  const settings={typography:(await (await fetch('./kinmen.json')).json()).samples.typography,size:12,line:1.5};
  const ensure=(el,name)=>{
    let n=Array.from(el.children).find(x=>x.localName===name);
    if(!n){n=xml.createElementNS(W,'w:'+name);el.prepend(n);}
    return n;
  };
  const set=(el,k,v)=>el.setAttributeNS(W,'w:'+k,v);
  typography(xml,0,settings,{ensure,set});
  const audit=()=>typography(xml,0,settings);
  if(audit().total!==3||audit().bad.length)throw Error('role matching failed');
  for(const [idx,name,k,v] of [[0,'sz','val',48],[1,'b','val',0],[2,'spacing','line',240],[1,'spacing','before',0],[0,'spacing','after',0],[0,'jc','val','left'],[2,'spacing','afterLines',100]]){
    const node=xml.getElementsByTagNameNS(W,name)[idx],prior=node.getAttributeNS(W,k);
    set(node,k,v);
    if(audit().bad.length!==1)throw Error('Bad '+name+'.'+k+' undetected');
    if(prior==null)node.removeAttributeNS(W,k);else set(node,k,prior);
    caught++;
  }
  return {caught};
}
