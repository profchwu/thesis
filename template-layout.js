const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const value = (el, key) => el?.getAttributeNS(W, key);
const kids = (el, key) => Array.from(el?.children ?? []).filter(x => x.namespaceURI === W && x.localName === key);
const first = (el, key) => kids(el, key)[0];
const all = (el, key) => Array.from(el.getElementsByTagNameNS(W, key));
const words = p => all(p, 't').map(x => x.textContent).join('').trim();

export function bodyIndex(doc, styles) {
  const baseStyles=new Map(all(styles ?? doc,'style').map(s=>[value(s,'styleId'),value(first(s,'basedOn'),'val')]));
  const names = new Map(all(styles ?? doc, 'style').map(s => [value(s,'styleId'), value(first(s,'name'),'val')]));
  const paragraphs = all(doc,'p');
  for (const [i,p] of paragraphs.entries()) {
    if (p.parentElement.localName !== 'body') continue;
    const id=value(first(first(p,'pPr'),'pStyle'),'val');
    const style=names.get(/^ThesisIndex/.test(id)?baseStyles.get(id):id)||'';
    if (/toc|目錄|table of figures/i.test(style) || all(p,'tab').length || all(p,'hyperlink').length) continue;
    const t = words(p).normalize('NFKC');
    if (/[.…．]{2}/.test(t)) continue;
    if (/^(第[一壹1]章|Chapter\s+1\b|1[.、\s]+(?:緒論|前言|Introduction))/i.test(t)) return i;
    if (/^(緒論|前言|導論|Introduction)$/i.test(t.replace(/\s/g,'')) && /heading 1|標題 1/i.test(style)) return i;
    const next = paragraphs[i+1];
    if (/^heading 1$/i.test(style) && next && /^第[一壹1]節/.test(words(next))) return i;
  }
  return -1;
}

// Use the first section's prose samples only when the uploaded file is a thesis template.
export function sampleRules(doc, styles) {
  const rules = {};
  const start = bodyIndex(doc, styles);
  if (start < 0 || !styles) return rules;
  const paras = all(doc,'p');
  const sections = all(doc,'sectPr').filter(s => s.parentElement.localName==='body' || paras.indexOf(s.parentElement.parentElement)>=start);
  const section = sections[0];
  const record = (key,v,source) => {
    if (v !== undefined && v !== null && v !== '') rules[key]={value:String(v),enabled:true,evidence:'Word 範例：'+source};
  };
  const size = first(section,'pgSz');
  const dims = ['w','h'].map(k => Number(value(size,k))).sort((a,b)=>a-b);
  if (Math.abs(dims[0]-11906)<8 && Math.abs(dims[1]-16838)<8) record('paper','A4','正文第一節紙張');
  if (Math.abs(dims[0]-12240)<8 && Math.abs(dims[1]-15840)<8) record('paper','Letter','正文第一節紙張');
  for (const key of ['top','bottom','left','right']) {
    const raw=value(first(section,'pgMar'),key);
    if(raw && Number.isFinite(Number(raw))) record(key,Math.round(Number(raw)*2.54/1440*100)/100,'正文第一節邊界');
  }
  const cover=all(doc,'sectPr')[0];
  const margins=['top','bottom','left','right'].map(k=>value(first(cover,'pgMar'),k));
  if(cover!==section && margins.every(v=>v && Number(v)>0)){
    record('coverMargins',margins.map(v=>+(Number(v)*2.54/1440).toFixed(2)).join(' / '),'獨立封面節的上、下、左、右邊界（公分）');
  }
  const stylesById = new Map(all(styles,'style').map(s=>[value(s,'styleId'),s]));
  const defaults = all(styles,'rPrDefault')[0];
  const samples=[];
  for(const p of paras.slice(start+1)) {
    const text=words(p);
    if (!text || p.parentElement.localName!=='body') continue;
    const pp=first(p,'pPr'), style=stylesById.get(value(first(pp,'pStyle'),'val'));
    if (/^heading/i.test(value(first(style,'name'),'val')??'') || /^第.{1,3}節/.test(text)) {
      if(samples.length) break;
      continue;
    }
    if(text.length<24 || all(p,'drawing').length) continue;
    const spacing=first(pp,'spacing');
    const line=value(spacing,'lineRule')==='auto'?Number(value(spacing,'line'))/240:null;
    const props=[];
    for(let s=style??all(styles,'style').find(s=>value(s,'type')==='paragraph'&&value(s,'default')==='1'),seen=new Set();s&&!seen.has(s);s=stylesById.get(value(first(s,'basedOn'),'val'))) {
      seen.add(s); props.push(first(s,'rPr'));
    }
    for(const r of kids(p,'r').filter(r=>words(r))) {
      const chain=[first(r,'rPr'),...props,first(defaults,'rPr')];
      const get=(tag,key)=>chain.map(pr=>value(first(pr,tag),key)).find(Boolean);
      samples.push({line,cjk:get('rFonts','eastAsia'),latin:get('rFonts','ascii'),size:Number(get('sz','val'))/2});
    }
  }
  for(const key of ['line','cjk','latin','size']) {
    const values=new Set(samples.map(s=>s[key]));
    if(samples.length && values.size===1 && samples[0][key]) record(key,samples[0][key],'第一章首段正文樣本');
  }
  return rules;
}
