const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const nodes=(el,k)=>Array.from(el.getElementsByTagNameNS(W,k));
const val=el=>el?.getAttributeNS(W,'val');
const norm=s=>s.normalize('NFKC').replace(/\s/g,'').toUpperCase();
const label=p=>norm(nodes(p,'t').map(n=>n.textContent).join(''));
const prop=(p,k)=>Array.from(p.firstElementChild?.children||[]).find(e=>e.namespaceURI===W&&e.localName===k);
export async function compactPages(doc,pdfFile,protectedBreaks){
  const pdfjs=await import('./vendor/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.mjs',import.meta.url).href;
  const pdf=await pdfjs.getDocument({data:new Uint8Array(await pdfFile.arrayBuffer()),isEvalSupported:false}).promise;
  try{
    const blocks=Array.from(nodes(doc,'body')[0].children);
    const keys=blocks.map(p=>p.localName==='p'?label(p).slice(0,28):'');
    let cursor=0,body=false;
    const pages=[];
    for(let i=1;i<=pdf.numPages;i++){
      const page=await pdf.getPage(i),items=(await page.getTextContent()).items.filter(t=>t.str?.trim());
      const h=page.view[3]-page.view[1];
      const runs=items.filter(t=>t.transform[5]<h*.92&&t.transform[5]>h*.075);
      const pageText=norm(runs.map(t=>t.str).join(''));
      if(!body&&/^(?:第[一壹1]章|CHAPTER1)/.test(pageText))body=true;
      if(!body||!runs.length){pages.push(null);continue;}
      let start=blocks.findIndex((p,j)=>j>=cursor&&keys[j].length>=4&&pageText.startsWith(keys[j]));
      if(start>=0){
        cursor=start+1;
        for(let j=start-1;j>=0&&!val(prop(blocks[start],'pageBreakBefore'));j--){
          if(blocks[j].localName!=='p'||label(blocks[j])||nodes(blocks[j],'sectPr').length)break;
          if(val(prop(blocks[j],'pageBreakBefore'))==='1'){start=j;break;}
        }
      }
      const positions=[];
      for(let j=Math.max(0,start);start>=0&&j<blocks.length;j++){
        if(keys[j].length<5)continue;
        const at=pageText.indexOf(keys[j]);if(at<0)continue;
        if(positions.length&&at<=positions.at(-1).offset)continue;
        let offset=0;
        const run=runs.find(t=>(offset+=norm(t.str).length)>at);
        if(run)positions.push({j,offset:at,y:(h*.915-run.transform[5])/(h*.82)});
      }
      const thumb=document.createElement('canvas'),view=page.getViewport({scale:.36});
      thumb.width=Math.ceil(view.width);thumb.height=Math.ceil(view.height);
      const ctx=thumb.getContext('2d',{willReadFrequently:true});
      await page.render({canvasContext:ctx,viewport:view}).promise;
      const upper=Math.round(view.height*.085),lower=Math.round(view.height*.925);
      const pixels=ctx.getImageData(0,upper,thumb.width,lower-upper).data;
      let last=0;
      for(let y=lower-upper-1;y>=0&&!last;y--){
        let dark=0;
        for(let x=Math.round(view.width*.09);x<view.width*.94;x++){
          const off=(y*thumb.width+x)*4;
          if(pixels[off]*.3+pixels[off+1]*.59+pixels[off+2]*.11<155&&++dark>1){last=y+1;break;}
        }
      }
      thumb.width=thumb.height=0;
      pages.push({start,positions,fill:last/(lower-upper)});
      page.cleanup();
    }
    let saved=0;
    const removable=page=>{
      const p=blocks[page?.start];
      return p&&!protectedBreaks.has(p)&&val(prop(p,'pageBreakBefore'))==='1'&&!nodes(p,'sectPr').length;
    };
    // Repack runs bounded by known Word paragraph starts. A section, an
    // author-defined break, or a page starting inside a table ends the run.
    for(let i=0;i<pages.length;){
      if(!pages[i]||pages[i].start<0){i++;continue;}
      let end=i+1;
      while(end<pages.length&&removable(pages[end])&&pages[end].start>pages[end-1].start)end++;
      if(end-i<2){i=end;continue;}
      let length=0;
      const candidates=[];
      for(let n=i;n<end;n++){
        const pg=pages[n];
        if(n>i)candidates.push({j:pg.start,at:length});
        for(const {j,y} of pg.positions){
          const p=blocks[j],q=p.previousElementSibling;
          if(j<=pg.start||j>=(pages[n+1]?.start??-1)||y<.05||y>pg.fill-.03||
            !q||q.localName!=='p'||(prop(q,'keepNext')&&val(prop(q,'keepNext'))!=='0')||
            nodes(q,'drawing').length||nodes(p,'drawing').length||/^圖\d/.test(keys[j])||
            nodes(p,'sectPr').length||p.firstElementChild?.localName!=='pPr')continue;
          candidates.push({j,at:length+y});
        }
        length+=pg.fill+.022;
      }
      const picks=[];let used=0;
      while(length-used>.98){
        const next=candidates.filter(c=>c.at>used+.10&&c.at<=used+.98).at(-1);
        if(!next)break;
        picks.push(next.j);used=next.at;
      }
      if(length-used<=.98&&picks.length<end-i-1){
        for(let n=i+1;n<end;n++)prop(blocks[pages[n].start],'pageBreakBefore').remove();
        for(const j of picks){
          const p=blocks[j],pr=p.firstElementChild;
          const br=prop(p,'pageBreakBefore')||doc.createElementNS(W,'w:pageBreakBefore');
          br.setAttributeNS(W,'w:val','1');
          if(!br.parentNode)pr.insertBefore(br,Array.from(pr.children).find(n=>!['pStyle','keepNext','keepLines'].includes(n.localName))||null);
        }
        saved+=end-i-1-picks.length;
      }
      i=end;
    }
    // A bibliography is a continuous text list. Keep its headings, original
    // breaks and object positions, but let the page engine wrap the entries.
    let bibliography=false;
    for(const p of blocks){
      if(p.localName!=='p'){bibliography=false;continue;}
      const title=label(p);
      const br=prop(p,'pageBreakBefore');
      const caption=p.nextElementSibling;
      // Keep an inline figure with its caption at a chapter end. If they fit
      // below the last paragraph, Word has no reason to start a figure-only page.
      if(br&&val(br)==='1'&&!protectedBreaks.has(p)&&prop(p,'keepNext')&&val(prop(p,'keepNext'))!=='0'&&
          nodes(p,'drawing').length&&p.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing','inline').length&&
          caption?.localName==='p'&&/^圖\d/.test(label(caption))&&
          nodes(caption,'br').some(b=>b.getAttributeNS(W,'type')==='page')&&
          /^第[一二三四五六七八九十壹貳參肆伍\d]+章/.test(label(caption.nextElementSibling||caption))){
        br.remove();saved++;
      }
      if(/^(參考文獻|參考書目|REFERENCES|BIBLIOGRAPHY)$/.test(title)){bibliography=true;continue;}
      if(nodes(p,'sectPr').length||/^(附錄|APPENDIX|第[一二三四五六七八九十壹貳參肆伍\d]+章)/.test(title))bibliography=false;
      if(bibliography&&title.length>25&&br?.parentNode&&val(br)==='1'&&!protectedBreaks.has(p)&&!nodes(p,'drawing').length){
        br.remove();saved++;
      }
    }
    return saved;
  }finally{await pdf.destroy();}
}
