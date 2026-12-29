const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('../src/core.js');
test('fresh instances are independent',()=>{const a=C.initialState(),b=C.initialState();a.rooms.Kitchen.on=false;assert.equal(b.rooms.Kitchen.on,true)});
test('load and active lights are consistent',()=>{const s=C.initialState();assert.equal(C.metrics(s).active,3);assert.equal(C.metrics(s).load,685);assert.equal(C.metrics(s).grid,385);C.scene(s,'All off');assert.deepEqual(C.metrics(s),{load:594,grid:294,active:0})});
test('lighting input is bounded and validated',()=>{const s=C.initialState();assert.equal(C.editRoom(s,'Office',{brightness:999,speed:-10,colour:'Violet',effect:'Aurora'}),true);assert.equal(s.rooms.Office.brightness,100);assert.equal(s.rooms.Office.speed,1);C.editRoom(s,'Office',{colour:'<script>',brightness:NaN,effect:'unknown'});assert.equal(s.rooms.Office.colour,'Violet');assert.equal(s.rooms.Office.effect,'Aurora');assert.equal(C.editRoom(s,'missing',{on:true}),false)});
test('scenes update relevant zones only',()=>{const s=C.initialState();C.scene(s,'Cinema');assert.equal(s.rooms['Living room'].brightness,18);assert.equal(C.metrics(s).active,1);C.scene(s,'Night');assert.equal(s.rooms.Bedroom.on,true);assert.equal(s.rooms['Living room'].on,false);assert.equal(C.scene(s,'Unknown'),false)});
test('commands cannot interpret arbitrary input as real actions',()=>{const s=C.initialState();assert.match(C.command(s,'set temperature to 23.4'),/23.5/);assert.match(C.command(s,'set temperature to 99'),/between/);assert.equal(s.target,23.5);assert.match(C.command(s,'lights off'),/simulated/);assert.equal(C.metrics(s).active,0);assert.match(C.command(s,'unlock door'),/Try/);assert.equal(s.alarm,false)});
test('read-only entity state, missing and unavailable',()=>{const hass={states:{'sensor.temp':{state:'20.5',attributes:{friendly_name:'Test',unit_of_measurement:'°C'}},'light.offline':{state:'unavailable'}}};assert.deepEqual(C.readEntity(hass,'sensor.temp'),{value:'20.5',unit:'°C',name:'Test'});assert.equal(C.readEntity(hass,'light.offline'),null);assert.equal(C.readEntity(hass,'sensor.missing'),null);assert.equal(C.readEntity(null,'sensor.temp'),null)});
test('temperature clamped',()=>{const s=C.initialState();C.setTarget(s,100);assert.equal(s.target,28);C.setTarget(s,0);assert.equal(s.target,12);C.setTarget(s,NaN);assert.equal(s.target,12)});

test('layout validation and simulation sync preserve state, add and remove rooms',()=>{
 const s=C.initialState(),l=C.defaultLayout();
 C.editRoom(s,'Kitchen',{brightness:44});
 l.rooms.find(r=>r.id==='Kitchen').name='Kitchen renamed';
 l.levels.push({id:'floor-2',name:'Annex',kind:'building'});C.addRoom(l,'floor-2');
 l.rooms=l.rooms.filter(r=>r.id!=='Office');
 C.syncRooms(s,{layout:l});
 assert.equal(s.rooms.Kitchen.brightness,44);assert.equal(s.rooms['room-1'].on,false);assert.equal(s.rooms.Office,undefined);
 assert.equal(C.scene(s,'Focus'),false);
 const bad=C.defaultLayout();bad.rooms[0].level='unknown';assert.throws(()=>C.layout({layout:bad}),/Invalid room/);
 assert.throws(()=>C.layout({layout:{...l,version:2}}),/Invalid layout/);
});
