// Decide which parser owns this upload before collecting any format rules.
export function documentType(text,name=''){
  const s=(name+'\n'+text).normalize('NFKC').replace(/\s/g,'');
  const degree=/學位論文|[碩博]士(?:班|學位)?論文|碩博士|畢業論文|研究生論文|學位考試|口試委員|審定書|dissertation|doctoral(thesis|degree)|master'?s?thesis/i.test(s);
  const conference=/研討會|學術會議|會議論文|論文集|conference|symposium|proceedings/i.test(s);
  if(degree&&conference)return '';
  if(degree)return 'degree';
  if(conference)return 'conference';
  if(/雙欄|兩欄|二欄|2欄|two-?column|2-?column/i.test(s))
    return /投稿|超頁|定稿|camera-ready/i.test(s)&&/作者|author/i.test(s)?'conference':'';
  if(/指導教授|書背|學校論文|論文裝訂|金門大學論文格式|thesis/i.test(s))return 'degree';
  return '';
}

export function manuscriptType(paragraphs){
  const top=paragraphs.slice(0,60).map(p=>p.text.replace(/\s/g,''));
  const degree=top.slice(0,18).some(t=>/^(?:[碩博]士(?:學位)?論文|學位論文|doctoraldissertation|master'?sthesis)/i.test(t))||
    top.some(t=>/指導教授/.test(t))&&top.some(t=>/^研究生[:：]/.test(t));
  if(degree)return 'degree';
  if(top.some(t=>/^(?:摘要|abstract)(?:[:：]|$)/i.test(t))&&top.some(t=>/^關鍵[字詞]|^keywords/i.test(t))&&
     top.some(t=>/@|conference|研討會/i.test(t)))return 'conference';
  return '';
}
