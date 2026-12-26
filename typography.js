const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const all=(node,k)=>Array.from(node.getElementsByTagNameNS(W,k));
const get=(n,k)=>n?.getAttributeNS(W,k);
const one=(n,k)=>Array.from(n?.children||[]).find(c=>c.namespaceURI===W&&c.localName===k);
const key=p=>all(p,'t').map(t=>t.textContent).join('').normalize('NFKC').replace(/\s/g,'');
const chapter=/^第[壹貳參肆伍陸柒捌玖拾一二三四五六七八九十0-9]+章/;
const section=/^第[一二三四五六七八九十百0-9]+節/;
const third=/^[一二三四五六七八九十百]+、/;

// Role definitions are the measured point sizes and paragraph spacings of
// this school's example. Line multipliers are expressed in 240ths in Word.
export function typography(doc,start,settings,api){
  const spec=settings.typography;
  if(!spec)return;
  const ps=all(doc,'p'),body=ps.filter(p=>p.parentElement.localName==='body');
  const text=body.map(key),begin=body.indexOf(ps[start]);
  if(begin<0)throw Error('找不到正文起點，無法核對標題格式。');
  const index=re=>text.findIndex(t=>re.test(t));
  const zh=index(/^摘要$/),en=index(/^abstract$/i),toc=index(/^目錄$/);
  const degree=index(/^[碩博]士論文/),author=index(/^研究生:/),date=index(/^中華民國.+年.+月/);
  const zhTitle=zh>0?text.slice(0,zh).findLastIndex(t=>/^研究生:/.test(t)):-1;
  const enAuthor=en>0?text.slice(0,en).findLastIndex(t=>/^student[s]?:/i.test(t)):-1;
  const prevTitle=n=>n>0?text.slice(0,n).findLastIndex(Boolean):-1;
  const ref=text.findIndex((t,i)=>i>=begin&&t==='參考文獻'),appendix=text.findIndex((t,i)=>i>=begin&&t==='附錄');
  function role(t,i){
    if(i<begin){
      if(i<=date&&degree>=0&&author>degree){
        if(i<=degree)return ['school','program','degree'][i-degree+2];
        if(i<author)return i===prevTitle(author)?'titleEnd':'title';
        return i===date?'date':'author';
      }
      if(t==='誌謝'||t==='致謝')return 'thanks';
      if(i===zh)return 'zh';
      if(i===en)return 'en';
      if(i===prevTitle(zhTitle))return 'zhTitle';
      if(i===prevTitle(enAuthor))return 'enTitle';
      if(i>=zhTitle&&zhTitle>author&&i<zh)return i===zh-1?'zhSchool':'zhAuthor';
      if(i>=enAuthor&&enAuthor>zh&&i<en)return i===en-1?'enSchool':/^(master|doctoral|department|graduate|college)/i.test(t)?'programEn':'enAuthor';
      if(toc>=0&&i>=toc)return /^(表|圖)?目錄$/.test(t)?'directory':section.test(t)?'subEntry':'entry';
      return 'body';
    }
    if(i===ref)return 'references';
    if(i===appendix)return 'appendix';
    if(appendix>=0&&i>appendix)return /^附錄[一二三四五六七八九十0-9]/.test(t)?'appendixLabel':'body';
    if(ref>=0&&i>ref)return /^一、中文/.test(t)?'zhRefs':/^二、英文/.test(t)?'enRefs':'body';
    if((i===begin&&/^(緒論|前言|導論|INTRODUCTION)$/i.test(t))||(chapter.test(t)&&t.length<65))return 'chapter';
    if(section.test(t)&&t.length<65)return 'section';
    if(third.test(t)&&t.length<72&&!/[。！？]$/.test(t))return 'subhead';
    if(/^[圖表]\d+[-.‐‑–—]\d+/.test(t)&&t.length<95)return 'caption';
    if(/^\(續下頁\)$/.test(t))return 'notice';
    if(/^資料來源[:：]/.test(t)&&/^圖\d/.test(text[i-1]))return 'figureSource';
    return 'body';
  }
  const report={total:0,roles:{},bad:[]};
  const ids=new Map(ps.map((p,i)=>[p,i+1]));
  const selected={school:14,program:15,degree:16,title:19,titleEnd:19,author:20,date:21,
    zh:23,en:25,chapter:37,section:37,subhead:37,appendix:36,appendixLabel:36,references:35,
    cell:39,notice:39,figureSource:38};
  function check(p,name){
    const rule=spec[name];
    if(!rule)return;
    const option=name==='caption'?(/^圖/.test(key(p))?38:39):selected[name];
    if(option&&settings.structureProfile&&!settings.structureProfile[option])return;
    const [points,line,before,after,align,bold]=rule;
    const runs=all(p,'r').filter(r=>one(r,'t')?.textContent.trim()&&!r.closest('del,oMath'));
    if(!runs.length)return;
    const problems=new Set();
    function attr(n,prop,k,v){
      if(api)api.set(api.ensure(n,prop),k,v);
      else if(get(one(n,prop),k)!==String(v))problems.add(prop+'.'+k);
    }
    const pp=api?api.ensure(p,'pPr'):one(p,'pPr');
    if(settings.line){
      for(const [k,v] of Object.entries({before:before*20,after:after*20,line:line||Math.round(settings.line*240),lineRule:name==='appendix'?'atLeast':'auto',beforeAutospacing:0,afterAutospacing:0}))attr(pp,'spacing',k,v);
      for(const k of ['beforeLines','afterLines']){
        if(api)one(pp,'spacing').removeAttributeNS(W,k);
        else if(get(one(pp,'spacing'),k)!=null)problems.add(k);
      }
      attr(pp,'contextualSpacing','val',0);
      attr(pp,'snapToGrid','val',0);
    }
    if(align)attr(pp,'jc','val',align);
    if(['section','chapter','subhead','directory','zh','en','references','appendix'].includes(name)){
      for(const k of ['left','right','firstLine','firstLineChars','leftChars','rightChars'])attr(pp,'ind',k,0);
      if(api)for(const k of ['hanging','hangingChars'])one(pp,'ind').removeAttributeNS(W,k);
      attr(pp,'keepNext','val',1);
    }
    for(const run of runs){
      const pr=api?api.ensure(run,'rPr'):one(run,'rPr');
      if(settings.size){
        const size=(points||settings.size)*2;
        attr(pr,'sz','val',size);attr(pr,'szCs','val',size);
      }
      if(bold!=null){
        attr(pr,'b','val',bold);attr(pr,'bCs','val',bold);
        attr(pr,'color','val','000000');
        if(api)for(const k of ['themeColor','themeShade','themeTint'])one(pr,'color').removeAttributeNS(W,k);
      }
    }
    report.total++;
    report.roles[name]=(report.roles[name]||0)+1;
    if(problems.size)report.bad.push({paragraph:ids.get(p),name,problems:[...problems]});
  }
  for(const [i,p] of body.entries()){
    if(!text[i]||all(p,'drawing').length||all(p,'pict').length)continue;
    check(p,role(text[i],i));
  }
  for(const p of ps){
    if(p.parentElement.localName==='tc')check(p,'cell');
    else if(p.parentElement.localName==='txbxContent'&&/^圖\d+[-.‐‑–—]\d+/.test(key(p)))check(p,'caption');
  }
  return report;
}
