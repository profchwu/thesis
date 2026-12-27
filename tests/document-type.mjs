import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {documentType,manuscriptType} from '../document-type.js';
import {conferenceRules} from '../conference-rules.js';

for(const id of ['kinmen','nthu']){
  const {text,name}=JSON.parse(readFileSync(new URL('../'+id+'.json',import.meta.url)));
  assert.equal(documentType(text,name),'degree');
}
assert.equal(documentType('博士論文的附錄可為雙欄'),'degree');
assert.equal(documentType('碩士論文與研討會論文格式比較'),'');
assert.equal(documentType('A4，雙欄，本文 10 點'),'');
assert.equal(documentType('Conference paper submitted in two columns'),'conference');
assert.equal(conferenceRules('研討會單欄稿件'),undefined);
const source='研討會論文雙欄。A4，上邊界留白2.5cm，下邊界留白3c m，左右邊界留白各1.9cm，欄寬18.91字元，兩欄間距1.89字元。論文標題為粗體14點。論文內容為標準體10點。參考文獻9點。';
const {v}=conferenceRules(source);
assert.deepEqual([v[1],v[2],v[3],v[4],v[5],v[7],v[8]],['A4',2.5,3,1.9,1.9,'18.91字元','1.89字元']);
assert.deepEqual([v[14],v[28],v[39]],[14,10,9]);
const other=conferenceRules('研討會雙欄，左右各2cm，欄距6mm。題名16pt。正文11pt。中文新細明體，英文Arial。').v;
assert.deepEqual([other[4],other[8],other[14],other[26],other[27],other[28],other[39]],[2,.6,16,'新細明體','Arial',11,undefined]);
const manuscript=(...lines)=>manuscriptType(lines.map(text=>({text})));
assert.equal(manuscript('研究題目','碩 士 論 文','研討會論文集'),'degree');
assert.equal(manuscript('博士學位論文','摘要','關鍵字：測試'),'degree');
assert.equal(manuscript('會議測試','demo@example.org','摘 要','關鍵詞：測試'),'conference');
assert.equal(manuscript('引用方法與實務研討會','前言'),'');
assert.equal(manuscript('摘要','前言'),'');
console.log('Document routing and conference rules passed.');
