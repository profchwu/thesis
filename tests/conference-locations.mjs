import assert from 'node:assert/strict';
import {conferenceLocations} from '../conference-locations.js';

const node=(localName,value='')=>({localName,getElementsByTagNameNS:()=>[{textContent:value}]});
const title=node('p','表 2-4 資料'),again=node('p','表 2-4 資料（續）');
const image=node('p'),caption=node('p','圖 1-1 架構');
const t1=node('tbl'),t2=node('tbl'),contents=node('p','表 2-4 資料');
const blocks=[contents,image,caption,title,t1,again,t2];
const ps=blocks.filter(b=>b.localName==='p');
const body={children:blocks,getElementsByTagNameNS:()=>ps};
blocks.forEach((b,i)=>{b.parentElement=body;b.previousElementSibling=blocks[i-1];b.nextElementSibling=blocks[i+1]});
const doc={getElementsByTagNameNS:()=>[body]};
const roles=['index','image','figure','table','table'];
const layout={
  paragraphs:{1:0,2:1,3:1,4:2,5:4},
  tables:{1:{S:{0:3},R:{0:3,1:2},E:{0:3}},2:{S:{0:4},R:{},E:{0:4}}}
};
const run=()=>conferenceLocations(doc,ps,roles,new Map(),layout);
const result=run();
assert.deepEqual(result.issues,[]);
assert.deepEqual(result.lines,['第 2 頁　圖1-1','第 3 頁　表2-4','第 4 頁　表2-4 跨頁','第 5 頁　表2-4（續1）']);
assert.equal(result.locate(3),'估第 3 頁 表2-4');
assert.equal(result.locate(4),'估第 5 頁 表2-4');
layout.paragraphs[2]=0;
assert.equal(run().issues.length,1);
delete layout.tables[2];
assert.equal(run().issues.length,2);
