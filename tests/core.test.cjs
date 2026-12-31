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

test('orthogonal polygons accept a room in a concave notch but reject actual overlap',()=>{
 const shape=C.shapeFromPoints([[0,0],[6,0],[6,3],[3,3],[3,6],[0,6]]);
 const l={version:1,levels:[{id:'floor-1',name:'Floor',kind:'floor'}],rooms:[{id:'room-1',name:'L room',level:'floor-1',...shape},{id:'room-2',name:'Notch',level:'floor-1',x:3,y:3,w:3,h:3}]};
 assert.equal(C.layout({layout:l}).rooms.length,2);
 assert.equal(C.contains(C.corners(l.rooms[0]),4,4),false);
 assert.equal(C.parts(l.rooms[0]).reduce((sum,p)=>sum+p.w*p.h,0),27);
 l.rooms[1].x=2;assert.throws(()=>C.layout({layout:l}),/overlap/);
 assert.throws(()=>C.shapeFromPoints([[0,0],[5,0],[3,3],[0,3]]),/horizontal or vertical/);
 assert.throws(()=>C.shapeFromPoints([[0,0],[5,0],[5,4],[2,4],[2,1],[4,1],[4,5],[0,5]]),/crosses or touches/);
});
test('wall openings follow their room, split walls and reject invalid or overlapping marks',()=>{
 const l=C.defaultLayout(),r=l.rooms[0];
 const door=C.featureFromLine(l.rooms,'floor-1',[1,0],[3,0],'door');
 const divider=C.featureFromLine(l.rooms,'floor-1',[6,1],[6,3],'divider');l.features=[door,divider];
 const result=C.layout({layout:l}),segments=C.wallSegments(result.rooms,result.features);
 assert.ok(segments.some(e=>e.kind==='door'&&e.a[0]===1&&e.b[0]===3));
 assert.equal(segments.filter(e=>e.kind==='divider').length,1);
 assert.throws(()=>C.featureFromLine(l.rooms,'floor-1',[1,1],[3,1],'door'),/existing room edge/);
 l.features.push({...door});assert.throws(()=>C.layout({layout:l}),/cannot overlap/);l.features.pop();
 r.x=10;const moved=C.layout({layout:l});assert.ok(C.wallSegments(moved.rooms,moved.features).some(e=>e.kind==='door'&&e.a[0]===11));
 r.w=2;assert.throws(()=>C.layout({layout:l}),/no longer fits/);
});

test('stair landings link different house floors and follow their owning rooms',()=>{
 const l=C.defaultLayout();l.levels.push({id:'floor-2',name:'Upper',kind:'floor'},{id:'floor-3',name:'Annex',kind:'building'});
 C.addRoom(l,'floor-2');C.addRoom(l,'floor-3');
 const from=C.stairEndpoint(l.rooms,'floor-1',1.5,1.5),to=C.stairEndpoint(l.rooms,'floor-2',2,2);
 l.stairs=[{from,to}];const result=C.layout({layout:l});
 assert.deepEqual(result.stairs,l.stairs);assert.equal(C.floorLevels(result).length,2);
 const upper=l.rooms.find(r=>r.id===to.room);upper.x=8;assert.deepEqual(C.stairPoint(l.rooms,to),{level:'floor-2',x:10,y:2});
 assert.throws(()=>C.stairEndpoint(l.rooms,'floor-1',0,0),/inside a room/);
 l.stairs=[{from,to:{room:'Kitchen',x:1,y:1}}];assert.throws(()=>C.layout({layout:l}),/different floors/);
 l.stairs=[{from,to:{room:'room-2',x:1,y:1}}];assert.throws(()=>C.layout({layout:l}),/house floors/);
 l.stairs=[{from,to},{from:to,to:from}];assert.throws(()=>C.layout({layout:l}),/already exists/);
 l.stairs=[{from,to}];upper.w=1;assert.throws(()=>C.layout({layout:l}),/inside rooms/);
});

test('light markers validate room-local half-grid positions and move with their room',()=>{
 const l=C.defaultLayout(),m={room:'Kitchen',entity_id:'light.ceiling',x:1.5,y:2};
 l.markers=[m];assert.deepEqual(C.layout({layout:l}).markers,[m]);
 l.rooms[1].x=7;assert.deepEqual(C.stairPoint(l.rooms,m),{level:'floor-1',x:8.5,y:2});
 for(const bad of [{...m,x:0},{...m,x:1.2},{...m,entity_id:'switch.a'},{...m,room:'missing'}]){
  assert.throws(()=>C.layout({layout:{...l,markers:[bad]}}),/Light markers/);
 }
 assert.throws(()=>C.layout({layout:{...l,markers:[m,m]}}),/only one marker/);
 l.rooms[1].points=[[0,0],[4,0],[4,1],[1,1],[1,4],[0,4]];
 assert.throws(()=>C.layout({layout:l}),/inside their room/);
});

test('window wall marks and contact bindings validate and follow room geometry',()=>{
 const l=C.defaultLayout(),w=C.featureFromLine(l.rooms,'floor-1',[0,1],[0,3],'window');
 w.sensor='binary_sensor.window';l.features=[w];
 assert.deepEqual(C.layout({layout:l}).features,[w]);
 const part=C.wallSegments(l.rooms,l.features).find(s=>s.kind==='window');
 assert.equal(part.sensor,'binary_sensor.window');assert.equal(part.room,'Living room');
 assert.throws(()=>C.layout({layout:{...l,features:[{...w,sensor:'switch.window'}]}}),/binary sensor/);
 assert.throws(()=>C.layout({layout:{...l,features:[w,{...w,kind:'door'}]}}),/cannot overlap/);
 assert.throws(()=>C.layout({layout:{...l,features:[{...w,kind:'divider'}]}}),/Only doors and windows/);
});
test('read-only sensor markers validate independently of light markers',()=>{
 const l=C.defaultLayout(),m={room:'Kitchen',entity_id:'sensor.temperature',x:1.5,y:2};l.sensor_markers=[m];
 assert.deepEqual(C.layout({layout:l}).sensor_markers,[m]);
 assert.throws(()=>C.layout({layout:{...l,sensor_markers:[{...m,x:0}]}}),/Sensor markers/);
 assert.throws(()=>C.layout({layout:{...l,sensor_markers:[{...m,entity_id:'switch.test'}]}}),/Sensor markers/);
});

test('switch and climate markers use validated room-local coordinates',()=>{
 const l=C.defaultLayout(),m={room:'Kitchen',entity_id:'switch.plug',x:1,y:1.5};l.device_markers=[m];
 assert.deepEqual(C.layout({layout:l}).device_markers,[m]);
 assert.throws(()=>C.layout({layout:{...l,device_markers:[{...m,entity_id:'lock.door'}]}}),/Device markers/);
 assert.throws(()=>C.layout({layout:{...l,device_markers:[{...m,y:0}]}}),/Device markers/);
});
test('whole-device markers use registry IDs, valid half-grid positions, and a single room',()=>{
 const l=C.defaultLayout(),m={room:'Living room',device_id:'abc123',x:1.5,y:1};
 l.hardware_markers=[m];assert.deepEqual(C.layout({layout:l}).hardware_markers,[m]);
 l.hardware_markers.push({...m,room:'Kitchen'});assert.throws(()=>C.layout({layout:l}),/only one room/);
 l.hardware_markers=[{...m,x:0}];assert.throws(()=>C.layout({layout:l}),/inside their room/);
 l.hardware_markers=[{...m,device_id:'sensor.fake'}];assert.throws(()=>C.layout({layout:l}),/inside their room/);
});
