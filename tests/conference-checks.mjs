import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../conference-checks.js',import.meta.url),'utf8');
const {sequenceIssues,scoreConference,sourceNotes,bibHeading}=await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(source));
const p=textContent=>({
  localName:'p',getElementsByTagNameNS:()=>[{textContent}],closest:()=>null
});
const list=['表4-1','表4-1(績)','表4-2','表4-4','圖1-1','圖1-2'].map(p);
const roles=['table','table','table','table','figure','figure'];
const issues=sequenceIssues(roles,list);
assert.deepEqual(issues.conflicts,[3]);
assert.deepEqual(issues.hierarchy.sort(),[0,2,3,4,5]);
const notes=[list[1],{...p('內容'),localName:'tbl'},p('***p<.05'),p('統計說明。'),p('資料來源：本研究整理')];
notes.slice(1).forEach((node,i)=>notes[i].nextElementSibling=node);
assert.deepEqual(sourceNotes(list,roles),{total:5,found:1,missing:[2,3,4,5]});
assert.ok(bibHeading('一、中文部份'));
assert.ok(!bibHeading('中文文獻研究，2020'));
const rows=[{expected:'A4',status:'符合'},{expected:'10',status:'不符'},{expected:'8',separate:true,id:12},{expected:''}];
assert.equal(scoreConference(rows,[]).automatic,'1/2（50.0%）');
