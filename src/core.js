/* NEXUS simulation core: deliberately never calls Home Assistant services. */
const NexusCore = (() => {
  const palette = {'Cyan':'#5ee8ef','Warm white':'#ffdb9c','Cool white':'#eaf4ff','Violet':'#c3a3ff','Amber':'#ffad72','Mint':'#6ee6b6'};
  const roomNames = ['Living room','Kitchen','Office','Bedroom'];
  // Room IDs are immutable; legacy names remain IDs so existing light mappings survive.
  const defaultLayout=()=>({version:1,levels:[{id:'floor-1',name:'Floor 1',kind:'floor'}],
    rooms:roomNames.map((id,i)=>({id,name:id,level:'floor-1',x:[0,6,0,6][i],y:i<2?0:4,w:i%2?4:6,h:4}))});
  const validId=(id,legacy=false)=>typeof id==='string'&&((legacy&&roomNames.includes(id))||/^(room|floor)-[1-9][0-9]{0,5}$/.test(id));
  const validName=n=>typeof n==='string'&&n.trim().length>0&&n.length<=64;
  // Orthogonal polygons are stored relative to their bounding rectangle.
  const corners=r=>Array.isArray(r.points)?r.points.map(([x,y])=>[r.x+x,r.y+y]):[[r.x,r.y],[r.x+r.w,r.y],[r.x+r.w,r.y+r.h],[r.x,r.y+r.h]];
  const edges=points=>points.map((p,i)=>[p,points[(i+1)%points.length]]);
  const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
  const axis=(a,b)=>a[0]===b[0]?0:a[1]===b[1]?1:-1;
  function segment(a,b){const k=axis(a,b);if(k<0||same(a,b))throw Error('Segments must be horizontal or vertical and non-zero.');return {k,c:a[k],lo:Math.min(a[1-k],b[1-k]),hi:Math.max(a[1-k],b[1-k])};}
  const intersects=(a,b)=>a.k===b.k?a.c===b.c&&a.lo<=b.hi&&b.lo<=a.hi:a.c>=b.lo&&a.c<=b.hi&&b.c>=a.lo&&b.c<=a.hi;
  function polygon(points,w,h){
    if(!Array.isArray(points)||points.length<4||points.length>32||points.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isInteger)||p[0]<0||p[1]<0||p[0]>w||p[1]>h))throw Error('Room outline requires 4–32 grid corners.');
    if(Math.min(...points.map(p=>p[0]))!==0||Math.min(...points.map(p=>p[1]))!==0||Math.max(...points.map(p=>p[0]))!==w||Math.max(...points.map(p=>p[1]))!==h)throw Error('Outline must match its room bounds.');
    const segs=edges(points).map(([a,b])=>segment(a,b));
    for(let i=0;i<segs.length;i++)for(let j=i+1;j<segs.length;j++){
      const adjacent=j===i+1||(i===0&&j===segs.length-1);
      if(adjacent&&segs[i].k===segs[j].k)throw Error('Outline corners must turn at right angles.');
      if(!adjacent&&intersects(segs[i],segs[j]))throw Error('Room outline crosses or touches itself.');
    }
    return points.map(p=>[...p]);
  }
  function shapeFromPoints(points){
    if(!Array.isArray(points)||!points.length||points.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isInteger)))throw Error('Choose valid corners.');
    const x=Math.min(...points.map(p=>p[0])),y=Math.min(...points.map(p=>p[1])),w=Math.max(...points.map(p=>p[0]))-x,h=Math.max(...points.map(p=>p[1]))-y;
    return {x,y,w,h,points:polygon(points.map(p=>[p[0]-x,p[1]-y]),w,h)};
  }
  function contains(points,x,y){let inside=false;for(const [a,b] of edges(points))if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;return inside;}
  function parts(r){
    if(!r.points)return [r];
    const p=corners(r),ys=[...new Set(p.map(v=>v[1]))].sort((a,b)=>a-b),out=[];
    for(let i=0;i<ys.length-1;i++){const y=ys[i],h=ys[i+1]-y,m=y+h/2;
      const xs=edges(p).filter(([a,b])=>a[0]===b[0]&&m>Math.min(a[1],b[1])&&m<Math.max(a[1],b[1])).map(([a])=>a[0]).sort((a,b)=>a-b);
      for(let j=0;j<xs.length;j+=2)out.push({x:xs[j],y,w:xs[j+1]-xs[j],h});
    }return out;
  }
  const rectOverlap=(a,b)=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h;
  const featureSegment=(f,r)=>segment([r.x+f.a[0],r.y+f.a[1]],[r.x+f.b[0],r.y+f.b[1]]);
  const sensorId=id=>typeof id==='string'&&/^(sensor|binary_sensor)\.[a-z0-9_]+$/.test(id);
  const switchId=id=>typeof id==='string'&&/^switch\.[a-z0-9_]+$/.test(id);
  const deviceId=id=>typeof id==='string'&&/^(switch|climate|humidifier)\.[a-z0-9_]+$/.test(id);
  const contactId=id=>typeof id==='string'&&/^binary_sensor\.[a-z0-9_]+$/.test(id);
  const covers=(s,t)=>s.k===t.k&&s.c===t.c&&s.lo<=t.lo&&s.hi>=t.hi;
  function featureFromLine(rooms,level,a,b,kind){
    const t=segment(a,b),r=rooms.find(r=>r.level===level&&edges(corners(r)).some(([p,q])=>covers(segment(p,q),t)));
    if(!r)throw Error('Draw the opening along an existing room edge.');
    return {room:r.id,kind,a:[a[0]-r.x,a[1]-r.y],b:[b[0]-r.x,b[1]-r.y]};
  }
  function wallSegments(rooms,features=[]){
    const marks=features.map(f=>({f,r:rooms.find(r=>r.id===f.room)})).filter(x=>x.r).map(({f,r})=>({...featureSegment(f,r),kind:f.kind,...(f.sensor?{sensor:f.sensor,room:f.room}:{})}));
    const lines=rooms.flatMap(r=>edges(corners(r)).map(([a,b])=>segment(a,b))),groups=new Map(),out=[];
    for(const s of [...lines,...marks]){const key=s.k+':'+s.c;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(s);}
    for(const segs of groups.values()){const {k,c}=segs[0],ends=[...new Set(segs.flatMap(s=>[s.lo,s.hi]))].sort((a,b)=>a-b);
      for(let i=0;i<ends.length-1;i++){const lo=ends[i],hi=ends[i+1],cover=segs.filter(s=>s.lo<=lo&&s.hi>=hi);if(!cover.some(s=>!s.kind))continue;const mark=cover.find(s=>s.kind),kind=mark?.kind??'wall';out.push({a:k===0?[c,lo]:[lo,c],b:k===0?[c,hi]:[hi,c],kind,...(mark?.sensor?{sensor:mark.sensor,room:mark.room}:{})});}
    }return out;
  }
  // Stair landings are room-local grid points, so they follow room movement.
  function interior(r,x,y){
    const p=corners(r);if(!contains(p,x,y))return false;
    return !edges(p).some(([a,b])=>a[0]===b[0]?x===a[0]&&y>=Math.min(a[1],b[1])&&y<=Math.max(a[1],b[1]):y===a[1]&&x>=Math.min(a[0],b[0])&&x<=Math.max(a[0],b[0]));
  }
  function stairEndpoint(rooms,level,x,y){
    const r=rooms.find(r=>r.level===level&&interior(r,x,y));
    if(!r)throw Error('Place the stair landing inside a room.');
    return {room:r.id,x:x-r.x,y:y-r.y};
  }
  const stairPoint=(rooms,e)=>{const r=rooms.find(r=>r.id===e.room);return r?{level:r.level,x:r.x+e.x,y:r.y+e.y}:null};
  const floorLevels=l=>l.levels.filter(v=>v.kind==='floor');
  function validateStairs(stairs,rooms,levels){
    if(!Array.isArray(stairs)||stairs.length>128)throw Error('At most 128 stair connections are supported.');
    const seen=new Set(),half=v=>Number.isFinite(v)&&Number.isInteger(v*2);
    return stairs.map(s=>{
      const endpoints=[s?.from,s?.to].map(e=>{
        const r=rooms.find(r=>r.id===e?.room);
        if(!r||!half(e.x)||!half(e.y)||!interior(r,r.x+e.x,r.y+e.y)||levels.find(v=>v.id===r.level)?.kind!=='floor')throw Error('Stair landings must be inside rooms on house floors.');
        return {point:{room:r.id,x:e.x,y:e.y},level:r.level};
      });
      if(endpoints[0].level===endpoints[1].level)throw Error('Stairs must connect two different floors.');
      const [from,to]=endpoints.map(e=>e.point),key=[JSON.stringify(from),JSON.stringify(to)].sort().join('|');
      if(seen.has(key))throw Error('This stair connection already exists.');seen.add(key);return {from,to};
    });
  }
  // A marker is a room-local half-grid point; one per assigned light per room.
  function validateMarkers(markers,rooms,sensors=false,devices=false){
    if(!Array.isArray(markers)||markers.length>512)throw Error('At most 512 markers are supported per device type.');
    const seen=new Set();
    return markers.map(m=>{
      const r=rooms.find(r=>r.id===m?.room),half=v=>Number.isFinite(v)&&Number.isInteger(v*2);
      if(!r||!(devices?deviceId(m.entity_id):sensors?sensorId(m.entity_id):typeof m.entity_id==='string'&&/^light\.[a-z0-9_]+$/.test(m.entity_id))||!half(m.x)||!half(m.y)||!interior(r,r.x+m.x,r.y+m.y))throw Error((devices?'Device':sensors?'Sensor':'Light')+' markers must be inside their room.');
      const key=JSON.stringify([m.room,m.entity_id]);if(seen.has(key))throw Error('A device can have only one marker per room.');seen.add(key);
      return {room:m.room,entity_id:m.entity_id,x:m.x,y:m.y};
    });
  }
  const hardwareId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(id);
  function validateHardware(markers,rooms){
    if(!Array.isArray(markers)||markers.length>512)throw Error('At most 512 whole-device markers are supported.');
    const seen=new Set();
    return markers.map(m=>{
      const r=rooms.find(r=>r.id===m?.room);
      if(!r||!hardwareId(m.device_id)||![m.x,m.y].every(v=>Number.isFinite(v)&&Number.isInteger(v*2))||!interior(r,r.x+m.x,r.y+m.y))throw Error('Whole-device markers must be inside their room.');
      if(seen.has(m.device_id))throw Error('A whole device can belong to only one room.');seen.add(m.device_id);
      const out={room:m.room,device_id:m.device_id,x:m.x,y:m.y};
      if(m.hidden_sensors!==undefined){
        if(!Array.isArray(m.hidden_sensors)||m.hidden_sensors.length>512||!m.hidden_sensors.every(sensorId))throw Error('Invalid hidden sensor list.');
        const hidden=[...new Set(m.hidden_sensors)].sort();if(hidden.length)out.hidden_sensors=hidden;
      }
      if(m.hidden_switches!==undefined){
        if(!Array.isArray(m.hidden_switches)||m.hidden_switches.length>512||!m.hidden_switches.every(switchId))throw Error('Invalid hidden switch list.');
        const hidden=[...new Set(m.hidden_switches)].sort();if(hidden.length)out.hidden_switches=hidden;
      }
      return out;
    });
  }
  function layout(config){
    const l=config?.layout;if(l===undefined)return defaultLayout();
    if(!l||l.version!==1||!Array.isArray(l.levels)||!Array.isArray(l.rooms)||l.levels.length<1||l.levels.length>16||l.rooms.length<1||l.rooms.length>64)throw Error('Invalid layout: use 1–16 levels and 1–64 rooms.');
    const levels=l.levels.map(v=>{if(!v||!validId(v.id)||!validName(v.name)||!['floor','building'].includes(v.kind))throw Error('Invalid level.');return {id:v.id,name:v.name.trim(),kind:v.kind};});
    const levelIds=new Set(levels.map(v=>v.id));if(levelIds.size!==levels.length)throw Error('Duplicate level ID.');
    const rooms=l.rooms.map(r=>{if(!r||!validId(r.id,true)||!validName(r.name)||!levelIds.has(r.level)||![r.x,r.y,r.w,r.h].every(Number.isInteger)||r.x<0||r.y<0||r.w<1||r.h<1||r.x+r.w>1000||r.y+r.h>1000)throw Error('Invalid room name, level or grid coordinates.');const room={id:r.id,name:r.name.trim(),level:r.level,x:r.x,y:r.y,w:r.w,h:r.h};if(r.points!==undefined)room.points=polygon(r.points,r.w,r.h);return room;});
    if(new Set(rooms.map(r=>r.id)).size!==rooms.length)throw Error('Duplicate room ID.');
    const pieces=rooms.map(parts);
    for(let i=0;i<rooms.length;i++)for(let j=i+1;j<rooms.length;j++){const a=rooms[i],b=rooms[j];if(a.level===b.level&&rectOverlap(a,b)&&pieces[i].some(p=>pieces[j].some(q=>rectOverlap(p,q))))throw Error('Rooms overlap: '+a.name+' and '+b.name+'.');}
    const result={version:1,levels,rooms};
    if(l.features!==undefined){
      if(!Array.isArray(l.features)||l.features.length>256)throw Error('At most 256 openings and dividers are supported.');
      const marks=[],contacts=new Set();
      result.features=l.features.map(f=>{
        const r=rooms.find(r=>r.id===f?.room);
        if(!r||!['door','divider','window'].includes(f.kind)||![f.a,f.b].every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isInteger)))throw Error('Invalid doorway, window or divider.');
        const s=featureSegment(f,r);if(!edges(corners(r)).some(([a,b])=>covers(segment(a,b),s)))throw Error('Doorway, window or divider no longer fits its room edge.');
        if(marks.some(m=>m.level===r.level&&m.k===s.k&&m.c===s.c&&m.lo<s.hi&&s.lo<m.hi))throw Error('Doorways, windows and dividers cannot overlap.');
        marks.push({...s,level:r.level});const out={room:r.id,kind:f.kind,a:[...f.a],b:[...f.b]};
        if(f.sensor!==undefined){if(!['door','window'].includes(f.kind)||!contactId(f.sensor))throw Error('Only doors and windows can link a binary sensor.');const key=JSON.stringify([r.id,f.sensor]);if(contacts.has(key))throw Error('Contact sensor already linked to an opening in this room.');contacts.add(key);out.sensor=f.sensor;}return out;
      });
    }if(l.stairs!==undefined)result.stairs=validateStairs(l.stairs,rooms,levels);if(l.markers!==undefined)result.markers=validateMarkers(l.markers,rooms);if(l.sensor_markers!==undefined)result.sensor_markers=validateMarkers(l.sensor_markers,rooms,true);if(l.device_markers!==undefined)result.device_markers=validateMarkers(l.device_markers,rooms,false,true);if(l.hardware_markers!==undefined)result.hardware_markers=validateHardware(l.hardware_markers,rooms);return result;
  }
  const zones=config=>layout(config).rooms.map(r=>r.id);
  const nextId=(items,prefix)=>{let n=1;while(items.some(r=>r.id===prefix+'-'+n))n++;return prefix+'-'+n;};
  function addRoom(l,level){
    if(l.rooms.length>=64||!l.levels.some(v=>v.id===level))throw Error('Choose a level with room capacity.');
    const peers=l.rooms.filter(r=>r.level===level);let x=Math.max(0,...peers.map(r=>r.x+r.w)),y=0;
    if(x+4>1000){x=0;y=Math.max(0,...peers.map(r=>r.y+r.h));}
    if(y+4>1000)throw Error('No space for another room on this level.');
    l.rooms.push({id:nextId(l.rooms,'room'),name:'New room',level,x,y,w:4,h:4});
  }
  function syncRooms(s,config){
    const defaults=initialState().rooms,ids=zones(config);
    s.rooms=Object.fromEntries(ids.map(id=>[id,Object.hasOwn(s.rooms,id)?s.rooms[id]:Object.hasOwn(defaults,id)?defaults[id]:{on:false,brightness:50,colour:'Cyan',effect:'Solid',speed:50,temperature:21}]));
    if(!ids.includes(s.selected))s.selected=ids[0];
  }
  const effects = ['Solid','Aurora','Rainbow chase','Pulse'];
  const clamp = (v,min,max) => Math.min(max,Math.max(min,v));
  function initialState() {
    return {rooms:Object.fromEntries(roomNames.map((n,i)=>[n,{on:i!==3,brightness:[72,85,60,30][i],colour:['Cyan','Warm white','Violet','Warm white'][i],effect:'Solid',speed:50,temperature:[21.5,20.8,22.1,19.7][i]}])), selected:'Living room',target:22, scene:'',camera:'Front door',alarm:false, page:'overview',angle:0,walls:true, reply:'Awaiting a simulated command.'};
  }
  function metrics(s) {
    const lights=Object.values(s.rooms);
    const load=594+lights.reduce((a,r)=>a+(r.on?Math.round(r.brightness*.42):0),0);
    return {load,grid:Math.max(0,load-300),active:lights.filter(r=>r.on).length};
  }
  function editRoom(s, room, changes) {
    if (!Object.hasOwn(s.rooms,room)) return false;
    const r=s.rooms[room];
    for(const [k,v] of Object.entries(changes)) {
      if(k==='on' && typeof v==='boolean') r.on=v;
      if(k==='brightness' && Number.isFinite(v)) r.brightness=clamp(Math.round(v),1,100);
      if(k==='speed' && Number.isFinite(v)) r.speed=clamp(Math.round(v),1,100);
      if(k==='colour' && Object.hasOwn(palette,v)) r.colour=v;
      if(k==='effect' && effects.includes(v)) r.effect=v;
    }
    s.scene='';return true;
  }
  function setTarget(s,t) { if(Number.isFinite(t)) s.target=clamp(Math.round(t*2)/2,12,28); }
  function scene(s,name) {
    if(!['Cinema','Night','All off','Focus'].includes(name)) return false;
    const target={Cinema:'Living room',Night:'Bedroom',Focus:'Office'}[name];if(target&&!Object.hasOwn(s.rooms,target))return false;
    if(name!=='Focus') Object.values(s.rooms).forEach(r=>r.on=false);
    if(name==='Cinema') editRoom(s,'Living room',{on:true,brightness:18,colour:'Violet',effect:'Solid'});
    if(name==='Night') editRoom(s,'Bedroom',{on:true,brightness:8,colour:'Amber',effect:'Solid'});
    if(name==='Focus') editRoom(s,'Office',{on:true,brightness:100,colour:'Cool white',effect:'Solid'});
    s.scene=name;return true;
  }
  function command(s,text) {
    const t=String(text).trim().toLowerCase();
    if(t==='lights off'){scene(s,'All off');return 'All simulated lights switched off.';}
    if(t==='lights on'){Object.values(s.rooms).forEach(r=>r.on=true);s.scene='';return 'All simulated lights switched on.';}
    if(['cinema mode','night mode','focus mode'].includes(t)){const name=t.split(' ')[0];return scene(s,name[0].toUpperCase()+name.slice(1))?name+' scene simulated.':'The original demo room for this scene is not in the current layout.';}
    const m=t.match(/^set temperature to (\d+(?:\.\d+)?)$/);
    if(m){const v=Number(m[1]);if(v<12||v>28)return 'Choose a target between 12°C and 28°C.';setTarget(s,v);return 'Simulated target: '+s.target.toFixed(1)+'°C.';}
    return 'Try “lights on”, “lights off”, “cinema mode” or “set temperature to 23”.';
  }
  function readEntity(hass,id) {
    if(typeof id!=='string'||hass?.connected===false||!hass?.states||!Object.hasOwn(hass.states,id)) return null;
    const v=hass.states[id];
    if(!v||['unavailable','unknown'].includes(v.state)) return null;
    return {value:String(v.state), unit:String(v.attributes?.unit_of_measurement??''),name:String(v.attributes?.friendly_name??id)};
  }
  return {layout,hardwareId,sensorId,switchId,deviceId,contactId,interior,stairEndpoint,stairPoint,floorLevels,corners,edges,contains,parts,shapeFromPoints,featureFromLine,wallSegments,defaultLayout,zones,nextId,addRoom,syncRooms,initialState,metrics,editRoom,setTarget,scene,command,readEntity,palette,roomNames,effects,clamp};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=NexusCore;
