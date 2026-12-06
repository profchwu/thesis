import assert from 'node:assert/strict';
import {auditTables,diagramBelow} from '../printed-locations.js';

const table={number:1,title:'表1-1 收入',where:'第 7 段',rows:[['項目','金額'],['甲','100']],headerCount:1,firstCells:2,lastCells:2,continues:true};
const continued={...table,number:2,title:'表1-1 收入（續）',continues:false,continuation:true,rows:[['項目','金額'],['乙','200']]};
const pages=['表1-1收入 項目金額 甲100 （續下頁）','表1-1收入（續） 項目金額 乙200'].map((text,i)=>({text,number:String(i+1),lines:text.split(' ').map(text=>({text}))}));
const points={tables:{1:{S:{0:0,1:0},E:{0:0,1:0}},2:{S:{0:1,1:1},E:{0:1,1:1}}}};
const check=()=>auditTables({tables:[table,continued]},pages,0,[],points);
assert.equal(check().pass,true);
pages[0].lines.pop();
assert.equal(check().failed,true);
pages[0].lines.push({text:'（續下頁）'});
continued.rows[0]=['錯誤表頭'];
assert.equal(check().failed,true);
const flow={contained:true,title:'圖1-1 流程',labels:['開始步驟','結束步驟']};
const diagram={lines:[{text:'圖1-1流程',y:30},{text:'開始步驟',y:100}],items:[{str:'開始步驟',transform:[0,0,0,0,0,100]},{str:'結束步驟',transform:[0,0,0,0,0,70]}]};
assert.equal(diagramBelow(flow,diagram),true);
diagram.items[1].transform[5]=10;
assert.equal(diagramBelow(flow,diagram),false);
