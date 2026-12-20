import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWarMetrics, classifyOutgoingAttacks, computeEffectiveShares, computeShareTier, tierToMultiplier, type RawAttack } from '../src/lib/warMetrics';
import { assignAccolades } from '../src/lib/accolades';
import { flattenAttackToDrizzle } from '../src/lib/import-mappers';
const attack=(id:number,chain:number,mod_war=1,result='Hospitalized',attacker_id=1):RawAttack=>({id,chain,mod_war,result,started:id,attacker_id,attacker_name:`Member ${attacker_id}`,attacker_faction_id:42,defender_id:99,defender_name:'Opponent',defender_faction_id:43,defender_faction_name:'Opponent',respect_gain:1,mod_fair_fight:2,mod_group:1,mod_retaliation:1,mod_overseas:1,mod_chain:1});
test('every outgoing ranked-war result earns one point without respect, chain or a war multiplier',()=>{
 const results=['Attacked','Mugged','Hospitalized','Assist','Lost','Stalemate','Escape','Timeout','Interrupted'];
 const rows=results.map((result,index)=>flattenAttackToDrizzle({
  id:index+1,started:index+1,
  attacker:{id:1,name:'Helper',faction:{id:42}},
  defender:{id:99,name:'Target',faction:{id:43,name:'War opponent'}},
  result,is_ranked_war:true,is_interrupted:result==='Interrupted',chain:0,respect_gain:0,
  modifiers:{war:1},
 }));
 const report=buildWarMetrics(rows,[],42,new Map([[1,'Leader']]));
 assert.deepEqual(classifyOutgoingAttacks(rows,42).map(a=>a.category),Array(9).fill('inside'));
 assert.equal(report.attacks.inside,9);
 assert.equal(report.attacks.totalValid,9);
 assert.equal(report.attacks.totalInvalid,0);
 assert.equal(report.attacks.members[0].validScore,9);
 assert.equal(report.attacks.members[0].lostWarAttacks,1);
 assert.equal(report.attacks.members[0].lostWarScore,1,'loss points are already included in the total score');
 assert.equal(report.attacks.members[0].total,9,'each attack earns credit once');
 assert.equal(report.meta.opposingFactionName,'War opponent');
});
test('ranked-war credit excludes outside attempts and incoming assists while preserving enemy hits taken',()=>{
 const rows=[
  {...attack(1,0,1,'Lost'),is_ranked_war:true},
  {...attack(2,0,1,'Assist'),is_ranked_war:false},
  {...attack(3,0,1,'Lost'),is_ranked_war:false},
  {...attack(4,0,1,'Assist',2),attacker_faction_id:43,defender_faction_id:42,defender_id:1,is_ranked_war:true},
  {...attack(5,0,2,'Hospitalized',2),attacker_faction_id:43,defender_faction_id:42,defender_id:1,is_ranked_war:true},
 ];
 const report=buildWarMetrics(rows,[],42,new Map([[1,'Leader']]));
 assert.equal(report.attacks.total,3);
 assert.equal(report.attacks.totalValid,1);
 assert.equal(report.attacks.totalInvalid,2);
 assert.equal(report.attacks.members[0].validScore,1);
 assert.equal(report.attacks.members[0].lostWarAttacks,1,'outside losses and incoming hits are separate');
 assert.equal(report.attacks.members[0].lostWarScore,1);
 assert.equal(report.attacks.members[0].losses,1,'incoming assists are not extra defeats');
});
test('legacy war multipliers still count and ranked-war losses cannot unlock outside chain credit',()=>{
 const rows=[attack(1,1),{...attack(2,10,1,'Lost'),is_ranked_war:true},attack(3,11),attack(4,0,2),{...attack(5,0,2),is_ranked_war:false}];
 assert.deepEqual(classifyOutgoingAttacks(rows,42).map(a=>a.category),['invalid_outside','inside','invalid_outside','inside','inside']);
});
test('ranked-war credit works with missing multipliers and null flags do not invent war credit',()=>{
 const rows=[
  {...attack(1,0,1,'Assist'),mod_war:null,is_ranked_war:true},
  {...attack(2,0,1,'Lost'),is_ranked_war:null},
  {...attack(3,0,2),is_ranked_war:null},
 ];
 assert.deepEqual(classifyOutgoingAttacks(rows,42).map(a=>a.category),['inside','invalid_outside','inside']);
 const report=buildWarMetrics(rows,[],42,new Map([[1,'Leader']]));
 assert.equal(report.attacks.members[0].validScore,2);
 assert.equal(report.attacks.members[0].lostWarAttacks,0);
});
test('chain bonus validates only its own chain group and valid outside results',()=>{
 const rows=[attack(1,1),attack(2,9),attack(3,10,2),attack(4,11,1,'Lost'),attack(5,1),attack(6,9),attack(7,10,2,'Lost')];
 assert.deepEqual(classifyOutgoingAttacks(rows.reverse(),42).map(a=>[a.id,a.category]),[[1,'valid_outside'],[2,'valid_outside'],[3,'inside'],[4,'invalid_outside'],[5,'invalid_outside'],[6,'invalid_outside'],[7,'inside']]);
 assert.equal(classifyOutgoingAttacks([attack(1,10,2),attack(2,11)],42)[1].category,'invalid_outside','unobserved chain start cannot earn bonus');
});
test('rank floors preserve earned tiers and unknown rank has no floor',()=>{
 for(const [rank,floor] of [['Recruit',1],['Squire',.75],['Knight',.5],['Commander',.25],['Leader',0],['Co-leader',0],['Lord Commander',0],['unknown',0]] as const){
  assert.equal(computeEffectiveShares(0,rank),floor);
  assert.equal(computeEffectiveShares(2,rank),2);
 }
});
test('performance tiers use the exact score-to-mean boundaries, including zero',()=>{
 for(const [ratio,above,below] of [[1.75,'2.0x','1.75x'],[1.5,'1.75x','1.5x'],[1.25,'1.5x','1.0x'],[.75,'1.0x','0.75x'],[.5,'0.75x','0.5x'],[.25,'0.5x','0.25x']] as const){
  assert.equal(computeShareTier(ratio-1),above);
  assert.equal(computeShareTier(ratio-1-1e-8),below);
 }
 assert.equal(computeShareTier(1e-8-1),'0.25x');
 assert.equal(computeShareTier(-1),'0.0x');
 assert.equal(computeShareTier(9),'2.0x');
});
test('full-report mean includes zero scorers and drives all eight share brackets',()=>{
 // These 15 members score exactly 1500 points in total: the mean is 100.
 const scores=[0,1,24,25,49,50,74,75,124,125,149,150,174,175,305];
 const expected=[0,.25,.25,.5,.5,.75,.75,1,1,1.5,1.5,1.75,1.75,2,2];
 let nextAttack=0;
 const rows=scores.flatMap((score,index)=>Array.from({length:score},()=>attack(++nextAttack,0,2,'Hospitalized',index+1)));
 const report=buildWarMetrics(rows,[],42,new Map(scores.map((_,i)=>[i+1,'Leader'])));
 assert.equal(report.meta.factionMeanValidScore,100);
 for(const [index,shares] of expected.entries()){
  const member=report.attacks.members.find(member=>member.attackerId===index+1)!;
  assert.equal(member.validScore,scores[index]);
  assert.equal(tierToMultiplier(member.shareTier),shares,`performance shares for score ${scores[index]}`);
  assert.equal(member.effectiveShares,shares);
 }
});
test('an all-zero war awards only unconditional rank floors with no performance fallback',()=>{
 const ranks=['Recruit','Squire','Knight','Commander','Leader','Co-leader','Lord Commander','unknown'];
 const expected=[1,.75,.5,.25,0,0,0,0];
 const report=buildWarMetrics([],[],42,new Map(ranks.map((rank,i)=>[i+1,rank])));
 assert.equal(report.meta.factionMeanValidScore,0);
 assert.equal(report.attacks.members.length,8);
 for(const member of report.attacks.members){
  assert.equal(member.validScore,0);assert.equal(member.shareTier,'0.0x');
  assert.equal(member.effectiveShares,expected[member.attackerId-1]);
  assert.equal(member.deviationPct,0);
 }
});
test('exact share thresholds remain inclusive when the faction mean is fractional',()=>{
 // Four one-point scorers and one zero scorer give a mean of 0.8;
 // each scorer is exactly at 125% of mean and earns 1.5 shares.
 const report=buildWarMetrics([1,2,3,4].map(id=>attack(id,0,2,'Hospitalized',id)),[],42,
  new Map([1,2,3,4,5].map(id=>[id,'Leader'])));
 assert.equal(report.meta.factionMeanValidScore,.8);
 for(const member of report.attacks.members){
  assert.equal(member.effectiveShares,member.validScore===0?0:1.5);
 }
});
test('empty metrics are finite zeroes and award no accolades',()=>{
 const report=buildWarMetrics([],[],42,new Map());
 assert.equal(report.meta.factionMeanValidScore,0);assert.equal(report.attacks.total,0);assert.equal(report.revives.total,0);
 assert.deepEqual(report.attacks.members,[]);assert.deepEqual(assignAccolades(report,true),[]);assert.deepEqual(assignAccolades(report,false),[]);
 assert.ok(!JSON.stringify(report).includes('null'),'no NaN/Infinity serialized as null');
});
test('accolades respect outcome, thresholds, unique award identity and three-award cap',()=>{
 const rows=[attack(1,1,2,'Mugged'),attack(2,2,2,'Mugged'),attack(3,3,2,'Hospitalized',2)];
 rows[0].mod_chain=2;rows[0].mod_retaliation=2;rows[0].mod_overseas=2;rows[0].mod_group=2;
 const report=buildWarMetrics(rows,[],42,new Map([[1,'Recruit'],[2,'Knight']]));
 for(const victory of [true,false]){
  const awards=assignAccolades(report,victory);const all=awards.flatMap(m=>m.assigned);
  assert.ok(all.length>0);assert.equal(new Set(all.map(a=>a.id)).size,all.length);
  assert.ok(awards.every(m=>m.assigned.length<=3));assert.ok(all.every(a=>a.category===(victory?'Victory':'Defeat')));
  assert.ok(all.every(a=>a.title && a.description && a.icon));
 }
});
