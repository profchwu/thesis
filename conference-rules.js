// Conference rules are derived from the uploaded instructions, never a school name.
export const labels='紙張 上邊界 下邊界 左邊界 右邊界 正文欄數 欄寬 欄距 單行間距 末頁均衡 禁印頁碼 篇幅 題名通欄置中 題名字級 作者置中 作者字級 單位上標 單位置中 信箱置中 分欄起點 摘要標題 摘要長度 關鍵字上限 分隔符號 關鍵字標籤 中文字型 西文字型 正文字級 一級標題 次級標題 標題間距 半形編號 圖說 表說 圖表公式順序 清晰度及來源 致謝標題 計畫編號 文獻字級 文獻格式'.split(' ');
export const keys={paper:1,top:2,bottom:3,left:4,right:5,line:9,cjk:26,latin:27,size:28};
export function samplePage(items,width,height){
  const list=items.filter(t=>t.str.trim()).map(t=>[t.str.trim(),...['x','y','w','h'].map((_,i)=>Math.round([t.transform[4],t.transform[5],t.width,t.height][i]*10)/10)]);
  return {width,height,list};
}
export function conferenceRules(raw,pages=[]){
  const t=raw.normalize('NFKC').replace(/\s+/g,'');
  if(!/(?:雙欄|兩欄|二欄|2欄|two-?column|2-?column)/i.test(t))return;
  const v={},basis={},rules={};
  const set=(id,x,b)=>{if(x!=null&&x!==''){v[id]=x;basis[id]=b||String(x)}};
  const get=(re,i=1)=>t.match(re)?.[i];
  const unit='(\\d+(?:\\.\\d+)?)(公分|厘米|cm|mm|毫米|字元|字|pt|英吋|inches|inch|in)';
  const length=(expr)=>{
    const m=t.match(new RegExp('(?:'+expr+')(?:邊界|邊距|margin)?(?:留白|設為|各|為|:|是|of|is|=)*'+unit,'i'));
    if(!m)return;
    const n=+m[1],u=m[2].toLowerCase();
    return /字/.test(u)?n+'字元':+(n*(/mm|毫米/.test(u)?.1:/in|英吋/.test(u)?2.54:u==='pt'?2.54/72:1)).toFixed(4);
  };
  set(1,/A4/i.test(t)?'A4':/Letter/i.test(t)?'Letter':null);
  ['上|top','下|bottom','左|left','右|right'].forEach((x,i)=>set(i+2,length(x)??length(i<2?'上下|vertical':'左右|horizontal')??length('四邊|四周|各邊|allmargins')));
  set(6,2,'雙欄');set(7,length('欄寬|columnwidth'));set(8,length('兩欄間距|欄距|欄間距|columngap|columnspacing|gutter'));
  set(9,/單行間距|單倍行距|single.?spac/i.test(t)?1:get(/(\d+(?:\.\d+)?)倍行距/));
  if(/(?:最後一頁|末頁).{0,20}(?:平均|均衡|平衡)|balanc.{0,20}columns/i.test(t))set(10,'平均分欄');
  if(/(?:勿|不|禁止|免|無|不要).{0,6}頁碼|(?:no|omit|without|donotinclude)pagenumbers/i.test(t))set(11,'不印頁碼');
  set(12,+(get(/(?:雙欄|限|至|不得超過|最多|上限|以|限制為|不超過)(\d+)頁/)||get(/(\d+)pages/i))||null);
  const first=pages[0],lines=first?.list||[];
  const centered=re=>lines.some(([s,x,y,w])=>re.test(s)&&Math.abs(x+w/2-first.width/2)<first.width*.16);
  const title=lines[0],titleCentered=title&&Math.abs(title[1]+title[3]/2-first.width/2)<first.width*.13;
  const sample=/作者姓名/.test(t)&&/服務單位/.test(t)&&/摘要/.test(t);
  if(titleCentered||/題名.{0,12}置中|標題請置中|title.{0,20}center/i.test(t))set(13,'通欄置中');
  const point=(pattern)=>Number(get(new RegExp('(?:'+pattern+')[^。;]{0,25}?(\\d+(?:\\.\\d+)?)(?:點|pt|磅)','i')))||null;
  set(14,point('論文標題|篇名|題名|papertitle|^title'));
  if(centered(/作者姓名|author/i)||/作者.{0,10}置中/.test(t))set(15,'置中');
  set(16,point('作者資料|作者姓名|作者|authors?'));
  if(/上標/.test(t)||sample&&lines.some(([s,x,y,w,h])=>/^\d$/.test(s)&&h<10))set(17,'上標對應');
  if(centered(/服務單位|affiliation/i)||/單位.{0,6}置中/.test(t))set(18,'置中');
  if(centered(/@|e-?mail/i)||/信箱.{0,6}置中/.test(t))set(19,'置中');
  const afterAbstract=/摘要.{0,8}(?:單欄|通欄)|abstract.{0,12}singlecolumn/i.test(t);
  if(sample||/摘要|abstract|正文|body/i.test(t))set(20,afterAbstract?'正文起雙欄':'摘要起雙欄');
  if(/摘要|abstract/i.test(t)&&(/標題請置中|摘要.{0,10}置中/.test(t)||lines.some(([s,x,y,w])=>s==='摘要'&&Math.abs(x+w/2-first.width*.28)<20)))set(21,'置中粗體');
  const range=t.match(/(?:摘要|abstract)[^。]{0,18}?(\d+)(?:[-~–—至到](\d+))?(?:個?字|words)/i);
  if(range)set(22,[range[2]?+range[1]:0,+(range[2]||range[1])]);
  set(23,+(get(/(?:關鍵[詞字]|keywords?).{0,12}?(\d+)(?:個|為限|words)?/i)||get(/(\d+)(?:個關鍵[字詞]|keywords)/i))||null);
  const delim=get(/關[鍵鏈][詞字][^。]{0,45}?(分號|逗號|[;,])[^。]{0,6}(?:隔|分開)/);
  if(delim)set(24,/分號|;/.test(delim)?';':',');
  if(/關鍵[字詞].{0,8}粗體/.test(t)||lines.some(([s])=>/^關鍵字[:：]?$/.test(s))||/關 鍵 字/.test(raw))set(25,'粗體');
  set(26,get(/(標楷體|新細明體|細明體|微軟正黑體|宋體|黑體)/));
  set(27,get(/(TimesNewRoman|Arial|Calibri|Cambria|Georgia)/i)?.replace(/TimesNewRoman/i,'Times New Roman'));
  set(28,point('論文內容|內文|正文|本文字|bodytext|maintext'));
  const heading=point('章節標題|第一層標題|一級標題|headings?');
  set(29,heading);set(30,point('第二層|二級標題|subheadings?')||heading);
  if(/前後.{0,8}[一1]行/.test(t))set(31,'前後一行');
  if(/半型阿拉伯數字|半形阿拉伯數字/.test(t))set(32,'半形數字');
  const cap=point('圖表說明|圖表標題|captions?');
  if(/圖說.{0,14}下方|figurecaption/i.test(t))set(33,point('圖說字級')||cap);
  if(/表格說明.{0,14}上方|表說.{0,14}上方|tablecaption/i.test(t))set(34,point('表說字級')||cap);
  if(/依.{0,9}(次序|順序).{0,4}(標號|編號)/.test(t))set(35,'分別依序');
  if(/清晰|正確來源/.test(t))set(36,'檢查解析度與來源註記');
  if(/致謝|謝誌/.test(t))set(37,'置中粗體');
  if(/計畫編號|計劃編號/.test(t))set(38,'計畫成果須列編號');
  set(39,point('參考文獻|references'));
  if(/\[1\].+\[2\]/.test(t)||/方括號|方括弧/.test(t))set(40,'[n] 編號、懸掛縮排');
  for(const [k,id] of Object.entries(keys))if(v[id]!=null)rules[k]={value:String(v[id]),enabled:true,evidence:'研討會規範 · '+labels[id-1]+' '+basis[id]};
  const style=(name,def)=>{const s=t.match(new RegExp('(?:'+name+')[^。;]{0,26}','i'))?.[0]||'';return /粗體|bold/i.test(s)?'b':/斜體|italic/i.test(s)?'i':/標準體|normal/i.test(s)?'plain':def};
  return {v,rules,fee:get(/超頁.{0,10}?(\d+)元/),title:style('論文標題|篇名|題名|papertitle','b'),author:style('作者資料|作者姓名為|authors?','i'),left:/第一層標題.{0,18}靠左/.test(t)};
}
