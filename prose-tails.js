const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const all=(p,n)=>Array.from(p.getElementsByTagNameNS(W,n));
const text=p=>all(p,'t').map(t=>t.textContent).join('').trim();

export async function fitProseTails(doc,blocks,layout,proof,dense){
  const ids=new Map(all(doc,'p').map((p,i)=>[p,i+1]));
  const groups=[];let group=[];
  for(const p of blocks){
    if(p.localName==='p'&&/^第[一二三四五六七八九十壹貳參肆伍陸柒捌玖拾0-9]+章/.test(text(p).replace(/\s/g,''))){
      groups.push(group);group=[];
    }
    group.push(p);
    if(all(p,'sectPr').length){groups.push(group);group=[];}
  }
  groups.push(group);
  const pdfjs=await import('./vendor/pdf.mjs');
  const pdf=await pdfjs.getDocument({data:new Uint8Array(await proof.arrayBuffer()),isEvalSupported:false}).promise;
  const paragraphs=new Set(),inserted=[];
  // OOXML run spacing is in twentieths of a point. Keep custom tracking.
  const followingProperties=new Set('w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange'.split(' '));
  try{
    for(const span of groups){
      if(!span.length||span.some(p=>p.localName!=='p'||dense.has(p)||all(p,'drawing').length||all(p,'pict').length))continue;
      const prose=span.filter(p=>text(p).replace(/\s/g,'').length>=35&&!all(p,'instrText').length&&!all(p,'tab').length);
      if(!prose.length||prose.some(p=>all(p,'spacing').some(n=>n.parentElement.localName==='rPr')))continue;
      const id=ids.get(prose.at(-1)),end=layout.ends[id]??layout.paragraphs[id];
      if(!Number.isInteger(end)||end<=layout.paragraphs[ids.get(prose[0])])continue;
      const page=await pdf.getPage(end+1),h=page.view[3]-page.view[1];
      const lines=(await page.getTextContent()).items.filter(t=>t.str?.trim()&&t.transform[5]>h*.085&&t.transform[5]<h*.92);
      if(!lines.length||lines.some(t=>t.transform[5]<h*.60))continue;
      for(const p of prose){
        if(!/[\u3400-\u9fff]/.test(text(p))||all(p,'pStyle').some(s=>s.getAttributeNS(W,'val')?.startsWith('ThesisIndex')))continue;
        const families=all(p,'rFonts').map(f=>f.getAttributeNS(W,'eastAsia')).filter(Boolean);
        if(!families.length||!families.every(f=>/^(?:標楷體|DFKai-SB)$/i.test(f)))continue;
        for(const r of Array.from(p.children).filter(n=>n.localName==='r'&&all(n,'t').length)){
          let pr=r.firstElementChild;
          if(pr?.localName!=='rPr'){pr=doc.createElementNS(W,'w:rPr');r.prepend(pr);inserted.push(pr);}
          if(all(pr,'spacing').length)continue;
          const spacing=doc.createElementNS(W,'w:spacing');spacing.setAttributeNS(W,'w:val','-5');
          pr.insertBefore(spacing,Array.from(pr.children).find(n=>followingProperties.has(n.localName))||null);
          inserted.push(spacing);paragraphs.add(p);
        }
      }
    }
  }finally{await pdf.destroy();}
  return {paragraphs,undo(){for(const n of inserted.reverse())n.remove();}};
}
