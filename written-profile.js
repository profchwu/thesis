/* Structural requirements explicitly stated in a school's written instructions. */
export function writtenProfile(text){
  const t=text.normalize('NFKC').replace(/\s+/g,' ');
  const out={};
  function read(id,re,value){const match=t.match(re);if(match)out[id]={value,at:'規範原文「'+match[0].trim()+'」'};}
  read(19,/封面[^。]{0,125}(?:中、?英文並列|中英文題名)/,'中英文');
  read(20,/研究生姓名.{0,12}指導教授姓名/,'研究生、指導教授');
  read(22,/考試委員審定書|學位考試審定書|簽署.{0,8}審定書/,'考試審定書');
  read(23,/中文摘要/,'摘要');read(25,/英文摘要/,'ABSTRACT');
  read(28,/封面(?:頁)?(?:不印|不顯示|不列)頁碼/,'無 PAGE 欄位');
  read(29,/(?:前置頁|摘要)[^。；]{0,30}大寫羅馬數字/,'upperRoman');
  read(29,/(?:前置頁|摘要)[^。；]{0,30}小寫羅馬數字/,'lowerRoman');
  read(30,/(?:正文|本文)[^。；]{0,22}(?:阿拉伯數字[^。；]{0,9})?(?:從|由|自)\s*1\s*(?:開始|起算)/,'decimal/1');
  read(34,/各章(?:均|應|皆|須)?(?:另起一頁|另頁開始|另頁起)/,'章首另頁');
  read(38,/圖的標題在圖的下方|圖說(?:應|須)?(?:置於|位於)圖下方/,'圖在前，圖說在後');
  read(39,/續下頁[^。]{0,60}[（(]續[）)]/,'續下頁／（續）');
  read(19,/(?:中文及英文|中英文|中、英文)(?:論文)?(?:題名|題目|標題)(?:並列)?/,'中英文');
  read(37,/(?:章(?:標題)?(?:為|採用|使用)?(?:第一層|標題\s*1))[^。；]{0,12}節(?:標題)?(?:為|採用|使用)?(?:第二層|標題\s*2)/,'1 / 2');
  for(const [id,label] of [[31,'章節目錄'],[32,'表目錄'],[33,'圖目錄']]){
    read(id,new RegExp(label+'(?:應|須|需)?(?:列出|標示|包含|註明)(?:對應)?頁碼'),'目錄與對應頁碼');
  }
  read(38,/圖(?:的標題|說|題)(?:應|須)?(?:置於|位於|在)圖(?:的)?上方/,'圖說在前，圖在後');
  return out;
}
export function schoolNotes(text){
  const parts=text.normalize('NFKC').split(/[。；\n]/).map(s=>s.trim()).filter(Boolean);
  const topics=[['封面與書名頁',/空白頁|書名頁/],['附件',/授權書|推薦書/],['摘要',/關鍵詞\s*\d|不超過.{0,2}頁/],['圖表',/各章節依序編碼|表的標題在表的上方/],['印製與裝訂',/雙面黑白印刷|上光膠裝/]];
  return topics.flatMap(([area,re])=>{const lines=parts.filter(s=>re.test(s));return lines.length?[area+'核對　'+lines.slice(0,3).join('。')]:[];});
}
