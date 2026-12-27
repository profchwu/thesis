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
