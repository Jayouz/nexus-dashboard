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

test('layout rename preserves legacy mapping and metadata; new rooms accept mapped lights',async()=>{
 const f=fixture(),snap=await C.load(f.h,path),draft=clone(snap.settings);
 draft.layout.rooms.find(r=>r.id==='Kitchen').name='Renamed kitchen';
 draft.layout.levels.push({id:'floor-2',name:'Upper floor',kind:'floor'});
 draft.layout.rooms.push({id:'room-1',name:'Studio',level:'floor-2',x:0,y:0,w:4,h:4});
 const result=await C.save(f.h,path,snap,draft,'layout');
 assert.deepEqual(clone(result.lights),{Kitchen:'light.kitchen'});
 assert.equal(result.layout.rooms.find(r=>r.id==='Kitchen').name,'Renamed kitchen');
 const fresh=await C.load(f.h,path);
 await C.save(f.h,path,fresh,{lights:{'room-1':'light.studio'}},'room','room-1');
 assert.deepEqual(f.raw().views[0].cards[0].lights,{Kitchen:'light.kitchen','room-1':'light.studio'});
 assert.equal(f.raw().views[0].cards[0].custom_setting,'keep');
});
test('layout save rejects deleting mapped rooms, overlap and malformed IDs without writes',async()=>{
 const f=fixture(),snap=await C.load(f.h,path),draft=clone(snap.settings);
 draft.layout.rooms=draft.layout.rooms.filter(r=>r.id!=='Kitchen');
 await assert.rejects(C.save(f.h,path,snap,draft,'layout'),/Remove assigned lights/);
 const overlap=clone(snap.settings);overlap.layout.rooms[1].x=0;
 await assert.rejects(C.save(f.h,path,snap,overlap,'layout'),/overlap/);
 const malformed=clone(snap.settings);malformed.layout.rooms[1].id='__proto__';
 await assert.rejects(C.save(f.h,path,snap,malformed,'layout'),/Invalid room/);
 assert.equal(f.calls.filter(m=>m.type.endsWith('/save')).length,0);
});

test('irregular outlines and marked edges survive guarded storage and light edits',async()=>{
 const f=fixture(),snap=await C.load(f.h,path),draft=clone(snap.settings);
 const r=draft.layout.rooms.find(r=>r.id==='Kitchen');r.points=[[0,0],[4,0],[4,2],[2,2],[2,4],[0,4]];
 draft.layout.features=[{room:'Kitchen',kind:'door',a:[0,0],b:[2,0]}];
 const result=await C.save(f.h,path,snap,draft,'layout');
 assert.deepEqual(clone(result.layout.features),draft.layout.features);
 assert.deepEqual(clone(result.layout.rooms.find(r=>r.id==='Kitchen').points),r.points);
 assert.equal(result.lights.Kitchen,'light.kitchen');
 const fresh=await C.load(f.h,path);
 await C.save(f.h,path,fresh,{lights:{Kitchen:['light.kitchen','light.other']}},'room','Kitchen');
 assert.deepEqual(f.raw().views[0].cards[0].layout.features,draft.layout.features);
});

test('stair connection persists without changing light assignments or sending a device command',async()=>{
 const f=fixture(),snap=await C.load(f.h,path),draft=clone(snap.settings);
 draft.layout.levels.push({id:'floor-2',name:'Upper floor',kind:'floor'});
 draft.layout.rooms.push({id:'room-1',name:'Landing',level:'floor-2',x:0,y:0,w:3,h:3});
 draft.layout.stairs=[{from:{room:'Kitchen',x:1,y:1},to:{room:'room-1',x:1.5,y:1.5}}];
 const out=await C.save(f.h,path,snap,draft,'layout');
 assert.deepEqual(clone(out.layout.stairs),draft.layout.stairs);assert.equal(out.lights.Kitchen,'light.kitchen');
});

test('light placement persists only for assigned entities and removal prunes stale markers',async()=>{
 const f=fixture(),snap=await C.load(f.h,path),draft=clone(snap.settings);
 const marker={room:'Kitchen',entity_id:'light.kitchen',x:1,y:1};
 draft.layout.markers=[marker,{...marker,entity_id:'light.unassigned'}];
 const out=await C.save(f.h,path,snap,draft,'layout');
 assert.deepEqual(clone(out.layout.markers),[marker]);
 assert.equal(out.lights.Kitchen,'light.kitchen');
 const fresh=await C.load(f.h,path);
 await C.save(f.h,path,fresh,{lights:{Kitchen:'light.other'}},'room','Kitchen');
 assert.deepEqual(f.raw().views[0].cards[0].layout.markers,[]);
 assert.equal(f.raw().views[0].cards[0].lights.Kitchen,'light.other');
});

test('sensor assignments, window links and markers persist; removing a sensor unlinks it without deleting windows',async()=>{
 const f=fixture(),snap=await C.load(f.h,path);
 const out=await C.save(f.h,path,snap,{...clone(snap.settings),sensors:{Kitchen:['binary_sensor.window','sensor.temp','switch.test']}},'room','Kitchen');
 assert.deepEqual(clone(out.sensors),{Kitchen:['binary_sensor.window','sensor.temp']});
 const draft=clone(out),fresh=await C.load(f.h,path);
 draft.layout.features=[{room:'Kitchen',kind:'window',a:[0,0],b:[2,0],sensor:'binary_sensor.window'}];
 draft.layout.sensor_markers=[{room:'Kitchen',entity_id:'sensor.temp',x:1,y:1}];
 const saved=await C.save(f.h,path,fresh,draft,'layout');
 assert.deepEqual(clone(saved.layout.features),draft.layout.features);
 assert.deepEqual(clone(saved.layout.sensor_markers),draft.layout.sensor_markers);
 const reload=await C.load(f.h,path);
 const bad=clone(reload.settings);bad.layout.rooms=bad.layout.rooms.filter(r=>r.id!=='Kitchen');bad.layout.features=[];bad.layout.sensor_markers=[];
 await assert.rejects(C.save(f.h,path,reload,bad,'layout'),/Remove assigned lights/);
 const removed=await C.save(f.h,path,reload,{...clone(reload.settings),sensors:{}},'room','Kitchen');
 assert.equal(removed.layout.features[0].sensor,undefined);assert.equal(removed.layout.features[0].kind,'window');assert.deepEqual(clone(removed.layout.sensor_markers),[]);
 assert.equal(removed.lights.Kitchen,'light.kitchen');
});

test('device placement and optional power links persist, removing assignment prunes markers',async()=>{
 const f=fixture(),snap=await C.load(f.h,path),draft=clone(snap.settings);
 draft.devices={Kitchen:['switch.plug','climate.heat','lock.invalid']};draft.sensors={Kitchen:['sensor.power']};draft.device_power={Kitchen:{'switch.plug':'sensor.power','climate.heat':'sensor.power'}};
 const out=await C.save(f.h,path,snap,draft,'room','Kitchen');
 assert.deepEqual(clone(out.devices),{Kitchen:['switch.plug','climate.heat']});assert.deepEqual(clone(out.device_power),{Kitchen:{'switch.plug':'sensor.power'}});
 const fresh=await C.load(f.h,path),layout=clone(out);layout.layout.device_markers=[{room:'Kitchen',entity_id:'switch.plug',x:1,y:1}];
 const saved=await C.save(f.h,path,fresh,layout,'layout');assert.deepEqual(clone(saved.layout.device_markers),layout.layout.device_markers);
 const newer=await C.load(f.h,path);const removed=await C.save(f.h,path,newer,{...clone(newer.settings),devices:{Kitchen:['climate.heat']}},'room','Kitchen');
 assert.deepEqual(clone(removed.layout.device_markers),[]);assert.deepEqual(clone(removed.device_power),{});assert.equal(removed.lights.Kitchen,'light.kitchen');
});
test('layout transaction assigns entities and a whole device to a new room and retains existing mappings',async()=>{
 const f=fixture(),snap=await C.load(f.h,path),draft=clone(snap.settings);
 draft.layout.levels.push({id:'floor-2',name:'Second floor',kind:'floor'});
 draft.layout.rooms.push({id:'room-1',name:'Study',level:'floor-2',x:0,y:0,w:3,h:3});
 draft.lights['room-1']='light.study';draft.sensors['room-1']=['sensor.study'];draft.devices['room-1']=['switch.study'];
 draft.layout.markers=[{room:'room-1',entity_id:'light.study',x:1,y:1}];
 draft.layout.sensor_markers=[{room:'room-1',entity_id:'sensor.study',x:1,y:2}];
 draft.layout.device_markers=[{room:'room-1',entity_id:'switch.study',x:2,y:1}];
 draft.layout.hardware_markers=[{room:'room-1',device_id:'abc123',x:2,y:2}];
 assert.equal(f.calls.filter(m=>m.type.endsWith('/save')).length,0);
 const result=await C.save(f.h,path,snap,draft,'layout');
 assert.deepEqual(clone(result.layout),draft.layout);assert.deepEqual(clone(result.lights),{Kitchen:'light.kitchen','room-1':'light.study'});
 assert.deepEqual(clone(result.sensors),draft.sensors);assert.deepEqual(clone(result.devices),draft.devices);
 assert.equal(f.raw().views[0].cards[0].custom_setting,'keep');
});

test('marker editing moves across rooms and floors, distinguishes position removal and assignment removal',async()=>{
 const f=fixture(),snap=await C.load(f.h,path),d=clone(snap.settings);
 const marker={room:'Kitchen',entity_id:'light.kitchen',x:2,y:1};
 d.layout.markers=[marker];d.layout.levels.push({id:'floor-2',name:'Upper',kind:'floor'});
 d.layout.rooms.push({id:'room-1',name:'Studio',level:'floor-2',x:0,y:0,w:4,h:4});
 const ref={kind:'light',room:'Kitchen',id:'light.kitchen'};
 const moved=C.editMarker(d,ref,'move',{room:'Kitchen',x:8.5,y:2});
 assert.deepEqual(clone(moved.layout.markers),[{...marker,x:2.5,y:2}]);assert.deepEqual(clone(moved.lights),d.lights);
 assert.throws(()=>C.editMarker(d,ref,'move',{room:'Kitchen',x:6,y:0}),/inside a room/);
 const transferred=C.editMarker(moved,ref,'move',{room:'room-1',x:1,y:1});
 assert.deepEqual(clone(transferred.layout.markers),[{room:'room-1',entity_id:'light.kitchen',x:1,y:1}]);
 assert.deepEqual(clone(transferred.lights),{'room-1':'light.kitchen'});
 assert.deepEqual(clone(d.layout.markers),[marker]);assert.equal(d.lights.Kitchen,'light.kitchen');
 const ref2={...ref,room:'room-1'};
 const mapOnly=C.editMarker(transferred,ref2,'remove');assert.deepEqual(clone(mapOnly.layout.markers),[]);assert.equal(mapOnly.lights['room-1'],'light.kitchen');
 const removed=C.editMarker(transferred,ref2,'unassign');assert.deepEqual(clone(removed.layout.markers),[]);assert.deepEqual(clone(removed.lights),{});
 const saved=await C.save(f.h,path,snap,transferred,'layout');assert.deepEqual(clone(saved.lights),{'room-1':'light.kitchen'});assert.deepEqual(clone(saved.layout.markers),clone(transferred.layout.markers));
});
test('device marker removal prunes only incompatible links, whole device remains independent',()=>{
 const d=C.normalize({lights:{Kitchen:'light.kitchen'},sensors:{Kitchen:['binary_sensor.window','sensor.power'],'Living room':['sensor.power']},devices:{Kitchen:['switch.plug']},device_power:{Kitchen:{'switch.plug':'sensor.power'}}});
 d.layout.features=[{room:'Kitchen',kind:'window',a:[0,0],b:[2,0],sensor:'binary_sensor.window'}];
 d.layout.sensor_markers=[{room:'Kitchen',entity_id:'binary_sensor.window',x:1,y:1},{room:'Kitchen',entity_id:'sensor.power',x:2,y:1}];
 d.layout.device_markers=[{room:'Kitchen',entity_id:'switch.plug',x:1,y:2}];
 d.layout.hardware_markers=[{room:'Kitchen',device_id:'device123',x:2,y:2}];
 const sw={kind:'device',room:'Kitchen',id:'switch.plug'};
 const move=C.editMarker(d,sw,'move',{room:'Living room',x:1,y:1});
 assert.deepEqual(clone(move.devices),{'Living room':['switch.plug']});
 assert.deepEqual(clone(move.device_power),{'Living room':{'switch.plug':'sensor.power'}});
 const win=C.editMarker(d,{kind:'sensor',room:'Kitchen',id:'binary_sensor.window'},'unassign');
 assert.equal(win.layout.features[0].kind,'window');assert.equal(win.layout.features[0].sensor,undefined);
 assert.equal(win.device_power.Kitchen['switch.plug'],'sensor.power');
 const sensor=C.editMarker(d,{kind:'sensor',room:'Kitchen',id:'sensor.power'},'unassign');assert.deepEqual(clone(sensor.device_power),{});
 const hardware=C.editMarker(d,{kind:'hardware',room:'Kitchen',id:'device123'},'move',{room:'Living room',x:2,y:2});
 assert.equal(hardware.layout.hardware_markers[0].room,'Living room');assert.deepEqual(clone(hardware.sensors),clone(d.sensors));assert.deepEqual(clone(hardware.devices),clone(d.devices));
 const unassign=C.editMarker(hardware,{kind:'hardware',room:'Living room',id:'device123'},'unassign');assert.deepEqual(clone(unassign.layout.hardware_markers),[]);assert.deepEqual(clone(unassign.devices),clone(d.devices));
});
test('marker movement rejects duplicate destination marker and a stale reference',()=>{
 const d=C.normalize({lights:{Kitchen:'light.kitchen','Living room':'light.kitchen'}});
 d.layout.markers=[{room:'Kitchen',entity_id:'light.kitchen',x:1,y:1},{room:'Living room',entity_id:'light.kitchen',x:1,y:1}];
 assert.throws(()=>C.editMarker(d,{kind:'light',room:'Kitchen',id:'light.kitchen'},'move',{room:'Living room',x:2,y:2}),/already has a marker/);
 assert.throws(()=>C.editMarker(d,{kind:'light',room:'Kitchen',id:'light.not_here'},'remove'),/existing marker/);
});
test('explicitly unassigning final marked entity allows room deletion in the same draft',async()=>{
 const f=fixture(),snap=await C.load(f.h,path),draft=clone(snap.settings);
 draft.layout.markers=[{room:'Kitchen',entity_id:'light.kitchen',x:1,y:1}];
 const clean=C.editMarker(draft,{kind:'light',room:'Kitchen',id:'light.kitchen'},'unassign');
 clean.layout.rooms=clean.layout.rooms.filter(r=>r.id!=='Kitchen');
 const saved=await C.save(f.h,path,snap,clean,'layout');
 assert.equal(saved.layout.rooms.some(r=>r.id==='Kitchen'),false);assert.deepEqual(clone(saved.lights),{});
});

test('device sensor visibility saves only marker preferences, survives movement and can be reset',async()=>{
 const f=fixture(),card=f.raw().views[0].cards[0];
 card.layout=clone(C.normalize(card).layout);
 card.layout.hardware_markers=[{room:'Living room',device_id:'hub',x:2,y:2},{room:'Kitchen',device_id:'other',x:1,y:1}];
 card.sensors={'Living room':['sensor.temp','binary_sensor.motion']};
 const snap=await C.load(f.h,path),draft=clone(snap.settings);
 draft.layout.hardware_markers[0].hidden_sensors=['sensor.battery','binary_sensor.motion','sensor.battery'];
 draft.layout.hardware_markers[0].x=3;
 draft.lights={};draft.sensors={};draft.layout.hardware_markers[1].hidden_sensors=['sensor.other'];
 const result=await C.save(f.h,path,snap,draft,'hardware','hub');
 const saved=f.raw().views[0].cards[0];
 assert.deepEqual(saved.layout.hardware_markers,[{room:'Living room',device_id:'hub',x:2,y:2,hidden_sensors:['binary_sensor.motion','sensor.battery']},{room:'Kitchen',device_id:'other',x:1,y:1}]);
 assert.deepEqual(saved.lights,{Kitchen:'light.kitchen'});assert.deepEqual(saved.sensors,{'Living room':['sensor.temp','binary_sensor.motion']});
 const moved=C.editMarker(result,{kind:'hardware',room:'Living room',id:'hub'},'move',{room:'Kitchen',x:7,y:2});
 assert.deepEqual(clone(moved.layout.hardware_markers[0].hidden_sensors),['binary_sensor.motion','sensor.battery']);
 const again=await C.load(f.h,path),reset=clone(again.settings);reset.layout.hardware_markers[0].hidden_sensors=[];
 await C.save(f.h,path,again,reset,'hardware','hub');
 assert.ok(!('hidden_sensors' in f.raw().views[0].cards[0].layout.hardware_markers[0]));
 reset.layout.hardware_markers[0].hidden_sensors=['switch.plug'];
 assert.throws(()=>C.normalize(reset),/Invalid hidden sensor list/);
});

test('switch visibility is validated, saved with sensor preferences and preserved by marker movement',async()=>{
 const f=fixture(),card=f.raw().views[0].cards[0];card.layout=clone(C.normalize(card).layout);card.layout.hardware_markers=[{room:'Living room',device_id:'hub',x:2,y:2,hidden_sensors:['sensor.battery']}];
 card.devices={'Living room':['switch.explicit']};
 const snap=await C.load(f.h,path),draft=clone(snap.settings);
 draft.layout.hardware_markers[0].hidden_switches=['switch.z','switch.a','switch.z'];
 const updated=await C.save(f.h,path,snap,draft,'hardware','hub'),m=clone(updated.layout.hardware_markers[0]);
 assert.deepEqual(m.hidden_switches,['switch.a','switch.z']);assert.deepEqual(m.hidden_sensors,['sensor.battery']);
 assert.deepEqual(f.raw().views[0].cards[0].devices,{'Living room':['switch.explicit']});
 const moved=C.editMarker(updated,{kind:'hardware',room:'Living room',id:'hub'},'move',{room:'Kitchen',x:7,y:2});
 assert.deepEqual(clone(moved.layout.hardware_markers[0].hidden_switches),['switch.a','switch.z']);
 draft.layout.hardware_markers[0].hidden_switches=['sensor.battery'];assert.throws(()=>C.normalize(draft),/Invalid hidden switch list/);
});

test('device appearance validates overrides, uses safe keys, and preserves actual assignments and power protection',async()=>{
 const f=fixture(),snap=await C.load(f.h,path),draft=clone(snap.settings);
 draft.device_appearance=JSON.parse('{"light.kitchen":{"name":"  Kitchen ceiling  ","icon":"led"},"hub":{"icon":"server"},"__proto__":{"name":"bad"},"constructor":{"name":"bad"},"invalid!":{"name":"bad"},"switch.bad":{"icon":"<script>"}}');
 const result=await C.save(f.h,path,snap,draft,'appearance','');
 assert.deepEqual(clone(result.device_appearance),{hub:{icon:'server'},'light.kitchen':{name:'Kitchen ceiling',icon:'led'}});
 const actual=f.raw().views[0].cards[0];assert.deepEqual(actual.lights,{Kitchen:'light.kitchen'});assert.equal(actual.custom_setting,'keep');assert.deepEqual(actual.read_only_entities,['sensor.temp']);
 const before=clone(actual.device_appearance);const snapshot=await C.load(f.h,path);await C.save(f.h,path,snapshot,{...snapshot.settings,power_hidden:['switch.p']},'power','');
 assert.deepEqual(f.raw().views[0].cards[0].device_appearance,before);
});
test('direct power link saves only the selected switch reading without changing assignments or other links',async()=>{
 const f=fixture();f.raw().views[0].cards[0].power_sensor_links={'switch.other':'sensor.other'};
 const snapshot=await C.load(f.h,path),draft=clone(snapshot.settings);
 draft.power_sensor_links={'switch.p':'sensor.watts','switch.other':'sensor.bad','light.x':'sensor.bad'};
 await C.save(f.h,path,snapshot,draft,'power-link','switch.p');
 const card=f.raw().views[0].cards[0];
 assert.deepEqual(card.power_sensor_links,{'switch.other':'sensor.other','switch.p':'sensor.watts'});
 assert.equal(card.devices,undefined);assert.equal(card.sensors,undefined);
 assert.deepEqual(card.lights,{Kitchen:'light.kitchen'});
});
