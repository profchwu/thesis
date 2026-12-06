const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const all=(el,name)=>Array.from(el.getElementsByTagNameNS(W,name));
const value=el=>el?.getAttributeNS(W,'val');
const prop=(p,name)=>Array.from(p.firstElementChild?.children||[]).find(v=>v.localName===name&&v.namespaceURI===W);
const enabled=el=>el&&!['0','false','off'].includes(value(el));

// Minimize the number of pages first, then balance slack across those pages.
// Distances are measured in page-body heights on the browser's rendered copy.
function chooseStarts(options,capacity){
  const count=[0],cost=[0],previous=[-1];
  for(let j=1;j<options.length;j++){
    count[j]=cost[j]=Infinity;
    for(let i=j-1;i>=0;i--){
      const length=options[j].at-options[i].at;
      if(length>capacity&&!(options[i].edge!==undefined&&options[j].edge===options[i].edge+1))continue;
      const pages=count[i]+1,penalty=cost[i]+(1-length)**2;
      if(pages<count[j]||(pages===count[j]&&penalty<cost[j])){
        count[j]=pages;cost[j]=penalty;previous[j]=i;
      }
    }
  }
  const result=[];
  if(!Number.isFinite(count.at(-1)))return null;
  for(let j=previous.at(-1);j>0;j=previous[j])result.push(options[j].p);
  return result;
}

export async function packTablePages(doc,proof,layout,protectedBreaks,setBreak,dense,shortPagesOnly=false){
  if(!layout.tops)return false;
  const blocks=Array.from(all(doc,'body')[0].children),positions=new Map();
  for(const [i,p] of all(doc,'p').entries()){
    const id=i+1;
    if(Number.isFinite(layout.tops[id]))positions.set(p,{page:layout.paragraphs[id],top:layout.tops[id]});
  }
  const edges=[];
  for(const [i,p] of blocks.entries()){
    const loc=positions.get(p);
    if(loc&&enabled(prop(p,'pageBreakBefore'))&&dense.has(p))edges.push({i,p,...loc});
  }
  const pdfjs=await import('./vendor/pdf.mjs');
  const pdf=await pdfjs.getDocument({data:new Uint8Array(await proof.arrayBuffer()),isEvalSupported:false}).promise;
  let changed=false;
  try{
    for(let i=0;i<edges.length-1;){
      let end=i+1;
      while(end<edges.length){
        const a=edges[end-1],b=edges[end],span=blocks.slice(a.i,b.i);
        if(b.page!==a.page+1||protectedBreaks.has(b.p)||!span.every(p=>dense.has(p))||
          span.some(p=>all(p,'sectPr').length||all(p,'br').some(br=>br.getAttributeNS(W,'type')==='page')||
          (p!==a.p&&(enabled(prop(p,'pageBreakBefore'))||protectedBreaks.has(p)))))break;
        end++;
      }
      const last=end-1;
      if(last-i<3){i=Math.max(i+1,last);continue;}
      const options=[],short=[];let length=0;
      for(let k=i;k<last;k++){
        const edge=edges[k],page=await pdf.getPage(edge.page+1);
        const h=page.view[3]-page.view[1],w=page.view[2]-page.view[0];
        const sect=blocks.slice(edge.i).map(p=>p.localName==='sectPr'?p:prop(p,'sectPr')).find(Boolean);
        const margins=sect&&all(sect,'pgMar')[0];
        const top=Number(margins?.getAttributeNS(W,'top'))/20,bottom=Number(margins?.getAttributeNS(W,'bottom'))/20;
        if(!(top>0&&bottom>0&&h-top-bottom>100)){options.length=0;break;}
        const body=h-top-bottom;
        const canvas=document.createElement('canvas'),view=page.getViewport({scale:.5});
        canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        await page.render({canvasContext:ctx,viewport:view}).promise;
        const y=Math.round(top*.5),height=Math.floor(body*.5);
        const data=ctx.getImageData(0,y,canvas.width,height).data;
        let used=0;
        for(let row=height-1;row>=0&&!used;row--){
          let dark=0;
          for(let x=Math.ceil(w*.05);x<canvas.width-w*.03;x++){
            const n=(row*canvas.width+x)*4;
            if(data[n]*.3+data[n+1]*.59+data[n+2]*.11<155&&++dark>1){used=(row+1)/height;break;}
          }
        }
        canvas.width=canvas.height=0;page.cleanup();
        if(used<.3)short.push(k);
        options.push({p:edge.p,at:length,edge:k});
        for(const p of blocks.slice(edge.i+1,edges[k+1].i)){
          const loc=positions.get(p),prev=p.previousElementSibling;
          if(!loc||loc.page!==edge.page||enabled(prop(prev||p,'keepNext'))||
              /^\s*(?:圖|Fig(?:ure)?\.?)[\s\d]/i.test(all(p,'t').map(t=>t.textContent).join('')))continue;
          const at=length+(edge.top-loc.top)/body;
          if(at>options.at(-1).at+.015&&at<length+used-.01)options.push({p,at});
        }
        length+=used+.004;
      }
      if(options.length){
        options.push({p:edges[last].p,at:length,edge:last});
        const windows=shortPagesOnly?short.map(k=>[Math.max(i,k-2),Math.min(last,k+3)]):[[i,last]];
        let through=i;
        for(const [first,stop] of windows){
          if(first<through)continue;
          const begin=options.findIndex(o=>o.edge===first),until=options.findIndex(o=>o.edge===stop);
          const plan=chooseStarts(options.slice(begin,until+1),shortPagesOnly ? .94 : 1);
          if(!plan||plan.length>stop-first-1||(!shortPagesOnly&&plan.length===stop-first-1))continue;
          const old=edges.slice(first+1,stop).map(b=>b.p);
          if(plan.length===old.length&&old.every(p=>plan.includes(p)))continue;
          for(const p of old)prop(p,'pageBreakBefore').remove();
          for(const p of plan)setBreak(p);
          changed=true;through=stop;
        }
      }
      i=last;
    }
  }finally{await pdf.destroy();}
  return changed;
}
