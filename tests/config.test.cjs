const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx=vm.createContext({});
vm.runInContext(['core','live','config'].map(f=>fs.readFileSync(__dirname+'/../src/'+f+'.js','utf8')).join('\n')+'\nthis.C=NexusConfig;',ctx);
const C=ctx.C,clone=x=>JSON.parse(JSON.stringify(x)),path='/nexus-test/bridge';
function fixture(){
 let raw={title:'NEXUS Test',views:[{type:'panel',path:'bridge',title:'Command Bridge',cards:[{type:'custom:nexus-dashboard',lights:{Kitchen:'light.kitchen'},read_only_entities:['sensor.temp'],custom_setting:'keep'}]}]};
 const calls=[],h={user:{is_admin:true},connected:true,async callWS(m){
  calls.push(clone(m));
  if(m.type==='lovelace/dashboards/list')return [{url_path:'nexus-test',mode:'storage'}];
  if(m.type==='lovelace/config')return clone(raw);
  if(m.type==='lovelace/config/save'){raw=clone(m.config);return null;}
  throw Error('unexpected');
 }};
 return {h,calls,raw:()=>raw,replace:r=>{raw=r}};
}
test('direct editor guards administrator, connection, path and dedicated panel',async()=>{
 const {h}=fixture();
 assert.equal(C.allowed(h,path),true);
 assert.equal(C.allowed({...h,user:{is_admin:false}},path),false);
 assert.equal(C.allowed({...h,connected:false},path),false);
 assert.equal(C.allowed(h,'/lovelace/0'),false);
 assert.equal(C.allowed(h,'/nexus-test/a/b'),false);
 const f=fixture();f.raw().views[0].cards.push({type:'tile',entity:'light.kitchen'});
 await assert.rejects(C.load(f.h,path),/dedicated dashboard/);
 const yaml={...h,callWS:async()=>[{url_path:'nexus-test',mode:'yaml'}]};
 await assert.rejects(C.load(yaml,path),/storage-mode/);
});
test('one room save preserves other mappings, dashboard metadata and unrelated config',async()=>{
 const f=fixture(),snap=await C.load(f.h,path);
 assert.equal(f.calls.filter(m=>m.type.endsWith('/save')).length,0);
 const result=await C.save(f.h,path,snap,{lights:{'Living room':'light.desk'}},'room','Living room');
 assert.deepEqual(clone(result.lights),{'Living room':'light.desk',Kitchen:'light.kitchen'});
 const out=f.raw(),card=out.views[0].cards[0];
 assert.equal(out.title,'NEXUS Test');assert.equal(out.views[0].title,'Command Bridge');assert.equal(card.custom_setting,'keep');assert.deepEqual(card.read_only_entities,['sensor.temp']);
 assert.equal(f.calls.at(-1).url_path,'nexus-test');
});
test('monitor edit preserves lights and filters duplicate or invalid entity IDs',async()=>{
 const f=fixture(),snap=await C.load(f.h,path);
 await C.save(f.h,path,snap,{read_only_entities:['sensor.a','sensor.a','bad','light.other']},'monitor');
 assert.deepEqual(f.raw().views[0].cards[0].read_only_entities,['sensor.a','light.other']);
 assert.deepEqual(f.raw().views[0].cards[0].lights,{Kitchen:'light.kitchen'});
});
test('stale edits, route changes and abandoned dialogs never write',async()=>{
 const f=fixture(),snap=await C.load(f.h,path);
 f.raw().title='Edited elsewhere';
 await assert.rejects(C.save(f.h,path,snap,{lights:{}},'lighting'),/changed elsewhere/);
 assert.equal(f.calls.filter(m=>m.type.endsWith('/save')).length,0);
 const newer=await C.load(f.h,path);
 await assert.rejects(C.save(f.h,path,newer,{lights:{}},'lighting',undefined,()=>false),/No settings were saved/);
 assert.equal(f.calls.filter(m=>m.type.endsWith('/save')).length,0);
});
test('room mapping can save several lights without changing other rooms',async()=>{
 const f=fixture(),snap=await C.load(f.h,path);
 const result=await C.save(f.h,path,snap,{lights:{'Living room':['light.desk','light.lamp','light.desk']}},'room','Living room');
 assert.deepEqual(clone(result.lights),{'Living room':['light.desk','light.lamp'],Kitchen:'light.kitchen'});
});
