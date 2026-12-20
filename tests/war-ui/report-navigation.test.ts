import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function fixture(motion='off',reduced=false,exists=true,navHeight=0){
 const events:any[]=[];const parent={open:false};
 const target={style:{} as any,tagName:'SECTION',closest:()=>parent,focus:(options:any)=>events.push(['focus',options]),scrollIntoView:(options:any)=>events.push(['scroll',options])};
 const module={exports:{} as any};
 const source=readFileSync(new URL('../../src/components/war/report-navigation.ts',import.meta.url),'utf8');
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module,exports:module.exports,document:{documentElement:{dataset:{effectsMotion:motion}},getElementById:()=>exists?target:null,querySelector:()=>navHeight?{getBoundingClientRect:()=>({height:navHeight})}:null},window:{matchMedia:()=>({matches:reduced}),getComputedStyle:()=>({top:'16px'})}});
 return {events,parent,target,go:()=>module.exports.navigateWarSection('war-report-payouts')};
}
for(const [motion,reduced,behavior] of [['on',false,'smooth'],['off',false,'instant'],['on',true,'instant']] as const){
 test(`section navigation motion=${motion}, reduced=${reduced}`,()=>{
  const f=fixture(motion,reduced);assert.equal(f.go(),true);assert.equal(f.parent.open,true);
  assert.equal(f.events[0][0],'focus');assert.equal(f.events[0][1].preventScroll,true);
  assert.equal(f.events[1][0],'scroll');assert.equal(f.events[1][1].behavior,behavior);assert.equal(f.events[1][1].block,'start');
 });
}
test('missing sections are safe and do not scroll',()=>{const f=fixture('on',false,false);assert.equal(f.go(),false);assert.deepEqual(f.events,[]);});

test('enlarged sticky navigation uses its measured height and sticky top as clearance',()=>{
 const f=fixture('off',false,true,395);f.go();
 assert.equal(f.target.style.scrollMarginBlockStart,'427px');
});
