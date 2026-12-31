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

/* Explicit, capability-aware lighting actions. No discovery or state update sends commands. */
const NexusLive = (() => {
  const zones = NexusCore.roomNames;
  const label=id=>String(id??'Device').replace(/^[a-z0-9_]+\./,'').replace(/_/g,' ').replace(/^./,v=>v.toUpperCase());
  const name=(h,id)=>String(h?.states?.[id]?.attributes?.friendly_name??label(id));
  const lightId = id => typeof id === 'string' && /^light\.[a-z0-9_]+$/.test(id);
  const colorModes = ['hs','xy','rgb','rgbw','rgbww'];
  const dimModes = [...colorModes,'brightness','color_temp','white'];
  const presets=[['Candlelight',2200],['Warm white',2700],['Soft white',3000],['Neutral white',4000],['Daylight',5000],['Cool daylight',6500]];
  function ids(config,zone){
    if(!NexusCore.zones(config).includes(zone))return [];
    const value=config?.lights?.[zone];
    return [...new Set((Array.isArray(value)?value:[value]).filter(lightId))];
  }
  function mappings(config) {
    const result = {};
    for (const zone of NexusCore.zones(config)) {
      const list=ids(config,zone);
      if(list.length)result[zone]=list.length===1?list[0]:list;
    }
    return result;
  }
  function choices(hass) {
    return Object.entries(hass?.states ?? {}).filter(([id])=>lightId(id))
      .map(([id,e])=>({id,name:name(hass,id)}))
      .sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
  }
  function info(hass,id) {
    if (!lightId(id) || !Object.hasOwn(hass?.states ?? {},id)) return null;
    const e = hass.states[id], a = e?.attributes ?? {};
    const modes = Array.isArray(a.supported_color_modes) ? a.supported_color_modes : [];
    const available = hass.connected !== false && ['on','off'].includes(e?.state);
    return {id, name:name(hass,id), state:available?e.state:'unavailable',
      available, mode:typeof a.color_mode==='string'?a.color_mode:null, dim:modes.some(m=>dimModes.includes(m)), color:modes.some(m=>colorModes.includes(m)),
      temperature:modes.includes('color_temp'),
      minKelvin:Number.isInteger(a.min_color_temp_kelvin)&&a.min_color_temp_kelvin>0?a.min_color_temp_kelvin:2000,
      maxKelvin:Number.isInteger(a.max_color_temp_kelvin)&&a.max_color_temp_kelvin>0?a.max_color_temp_kelvin:6535,
      kelvin:available&&Number.isInteger(a.color_temp_kelvin)?a.color_temp_kelvin:null,
      brightness:available&&Number.isFinite(a.brightness)?Math.round(Math.min(255,Math.max(0,a.brightness))*100/255):null,
      rgb:available&&Array.isArray(a.rgb_color)&&a.rgb_color.length===3&&a.rgb_color.every(v=>Number.isInteger(v)&&v>=0&&v<=255)?a.rgb_color:null,
      effects:Array.isArray(a.effect_list)?a.effect_list.filter(e=>typeof e==='string'):[],
      effect:available&&typeof a.effect==='string'?a.effect:null};
  }
  // Display approximation only: reported RGB takes precedence except in native white-temperature mode.
  function kelvinRGB(k){
    const t=Math.min(10000,Math.max(1000,k))/100,clamp=x=>Math.round(Math.max(0,Math.min(255,x)));
    return [clamp(t<=66?255:329.698727446*(t-60)**(-.1332047592)),clamp(t<=66?99.4708025861*Math.log(t)-161.1195681661:288.1221695283*(t-60)**(-.0755148492)),clamp(t>=66?255:t<=19?0:138.5177312231*Math.log(t-10)-305.0447927307)];
  }
  function glow(e){
    if(!e?.available||e.state!=='on')return null;
    return {rgb:(e.kelvin>0&&(e.mode==='color_temp'||!e.rgb)?kelvinRGB(e.kelvin):e.rgb)??[225,235,245],strength:e.brightness==null?.5:e.brightness/100};
  }
  function roomGlow(hass,config,zone){
    const lights=ids(config,zone).map(id=>glow(info(hass,id))).filter(Boolean),weight=lights.reduce((n,v)=>n+v.strength,0);
    if(!weight)return null;
    return {rgb:[0,1,2].map(i=>Math.round(lights.reduce((n,v)=>n+v.rgb[i]*v.strength,0)/weight)),strength:Math.max(...lights.map(v=>v.strength))};
  }
  // Read-only sensor adapter: never calls a service. Generic sensors retain their reported unit/state.
  function sensorIds(config,zone){
    if(!NexusCore.zones(config).includes(zone))return [];
    return [...new Set([config?.sensors?.[zone]].flat().filter(NexusCore.sensorId))];
  }
  function sensorMappings(config){
    const out={};for(const zone of NexusCore.zones(config)){const list=sensorIds(config,zone);if(list.length)out[zone]=list;}return out;
  }
  function sensorInfo(hass,id){
    if(!NexusCore.sensorId(id))return null;
    const e=Object.hasOwn(hass?.states??{},id)?hass.states[id]:null,a=e?.attributes??{},kind=String(a.device_class??''),binary=id.startsWith('binary_sensor.'),raw=e?.state;
    const available=Boolean(hass?.connected!==false&&typeof raw==='string'&&!['unknown','unavailable'].includes(raw)&&(!binary||['on','off'].includes(raw)));
    const contact=binary&&['door','window','opening','garage_door'].includes(kind),motion=binary&&['motion','occupancy','presence'].includes(kind);
    let value='Unavailable';if(available){if(contact)value=raw==='on'?'Open':'Closed';else if(motion)value=raw==='on'?'Detected':'Clear';else if(binary)value=raw==='on'?'On':'Off';else value=raw+(a.unit_of_measurement?' '+a.unit_of_measurement:'');}
    return {id,name:name(hass,id),kind,available,raw:available?raw:null,value,contact,motion,active:available&&binary&&raw==='on',lastChanged:available?String(e.last_changed??''):''};
  }
  const sensorChoices=hass=>Object.keys(hass?.states??{}).filter(NexusCore.sensorId).map(id=>sensorInfo(hass,id)).sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
  const contactInfo=(hass,id)=>{const e=sensorInfo(hass,id);if(!e?.available||!e.contact)return {value:'Unavailable',color:'#879bab'};return {value:e.raw==='on'?'Open':'Closed',color:e.raw==='on'?'#ffb36e':'#70e4cf'};};
  const hvacModes=['off','heat','cool','heat_cool','auto','dry','fan_only'];
  function deviceIds(config,zone){
    if(!NexusCore.zones(config).includes(zone))return [];
    return [...new Set([config?.devices?.[zone]].flat().filter(NexusCore.deviceId))];
  }
  function deviceMappings(config){
    const out={};for(const zone of NexusCore.zones(config)){const list=deviceIds(config,zone);if(list.length)out[zone]=list;}return out;
  }
  const number=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
  function deviceInfo(hass,id){
    if(!NexusCore.deviceId(id))return null;
    const domain=id.split('.')[0],e=Object.hasOwn(hass?.states??{},id)?hass.states[id]:null,a=e?.attributes??{},state=e?.state;
    const available=Boolean(hass?.connected!==false&&(domain==='climate'?hvacModes.includes(state):['on','off'].includes(state)));
    const list=v=>Array.isArray(v)?[...new Set(v.filter(x=>typeof x==='string'&&x.length))]:[];
    const features=Number.isInteger(a.supported_features)?a.supported_features:0;
    const humidityTarget=number(domain==='humidifier'?(a.humidity??a.target_humidity):a.humidity),minHumidity=number(a.min_humidity),maxHumidity=number(a.max_humidity),humidityStep=number(a.target_humidity_step)??1;
    const humidity=available&&(domain==='humidifier'||domain==='climate'&&Boolean(features&4))&&humidityTarget!==null&&minHumidity!==null&&maxHumidity!==null&&minHumidity>=0&&maxHumidity<=100&&minHumidity<maxHumidity&&humidityStep>0;
    const extras=domain==='climate'?[
      ['fan','Fan speed',features&8,a.fan_modes,a.fan_mode],['preset','Preset',features&16,a.preset_modes,a.preset_mode],['swing','Swing',features&32,a.swing_modes,a.swing_mode],['swing_horizontal','Horizontal swing',features&256,a.swing_horizontal_modes,a.swing_horizontal_mode]
    ]:domain==='humidifier'?[['mode','Mode',features&1,a.available_modes,a.mode]]:[];
    const options=extras.filter(x=>x[2]&&list(x[3]).length).map(([key,title,_,values,current])=>({key,title,values:list(values),current}));
    const modes=Array.isArray(a.hvac_modes)?[...new Set(a.hvac_modes.filter(v=>hvacModes.includes(v)))]:[];
    const min=number(a.min_temp),max=number(a.max_temp),step=number(a.target_temp_step),target=number(a.temperature),low=number(a.target_temp_low),high=number(a.target_temp_high);
    const unit=String(hass?.config?.unit_system?.temperature??a.temperature_unit??'');
    const bounds=available&&min!==null&&max!==null&&max>min&&step!==null&&step>0;
    return {id,domain,name:name(hass,id),available,state:available?state:'unavailable',modes,unit,humidity,humidityTarget,minHumidity,maxHumidity,humidityStep,currentHumidity:available?number(a.current_humidity):null,options,deviceClass:String(a.device_class??''),min,max,step,target,low,high,current:available?number(a.current_temperature):null,action:String(a.hvac_action??a.action??''),single:!!(bounds&&(features&1)&&target!==null&&state!=='heat_cool'&&state!=='off'),range:!!(bounds&&(features&2)&&low!==null&&high!==null&&low<=high&&['heat_cool','auto'].includes(state)),active:available&&(domain!=='climate'?state==='on':['heating','cooling','drying','fan'].includes(a.hvac_action))};
  }
  const deviceChoices=hass=>Object.keys(hass?.states??{}).filter(NexusCore.deviceId).map(id=>deviceInfo(hass,id)).sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
  function controlConfig(config,registry,hass){
    const devices=deviceMappings(config),assigned=new Set(Object.values(devices).flat());
    for(const marker of config.layout?.hardware_markers??[]){
      const device=registry?.find(d=>d.id===marker.device_id);
      for(const id of device?.entities??[]){
        if(!NexusCore.deviceId(id)||assigned.has(id)||marker.hidden_switches?.includes(id)||!Object.hasOwn(hass?.states??{},id))continue;
        devices[marker.room]=[...(devices[marker.room]??[]),id];assigned.add(id);
      }
    }
    return {...config,devices};
  }
  // Explicit links win. Auto-discovery requires a unique power sensor on a single-switch registered device.
  function powerMappings(config){
    const out={};for(const zone of NexusCore.zones(config)){
      const sensors=sensorIds(config,zone),links={};for(const id of deviceIds(config,zone))if(id.startsWith('switch.')){const sensor=config?.device_power?.[zone]?.[id];if(typeof sensor==='string'&&sensor.startsWith('sensor.')&&sensors.includes(sensor))links[id]=sensor;}
      if(Object.keys(links).length)out[zone]=links;
    }return out;
  }
  // Some integrations report watts without a device_class. Never treat energy (Wh/kWh) as power.
  const isPowerSensor=(hass,id)=>typeof id==='string'&&id.startsWith('sensor.')&&NexusCore.sensorId(id)&&(hass?.states?.[id]?.attributes?.device_class==='power'||(!hass?.states?.[id]?.attributes?.device_class&&['W','kW','mW','MW'].includes(hass?.states?.[id]?.attributes?.unit_of_measurement)));
  const powerLinks=c=>Object.fromEntries(Object.entries(c?.power_sensor_links??{}).filter(([id,sensor])=>NexusCore.switchId(id)&&typeof sensor==='string'&&sensor.startsWith('sensor.')&&NexusCore.sensorId(sensor)).sort(([a],[b])=>a.localeCompare(b)));
  function powerInfo(hass,config,zone,id,registry){
    const direct=powerLinks(config)[id];
    if(direct){const e=sensorInfo(hass,direct);return {...e,value:isPowerSensor(hass,direct)?e.value:'Unavailable',source:'manual'};}
    const explicit=config?.device_power?.[zone]?.[id];
    if(explicit&&sensorIds(config,zone).includes(explicit)){const e=sensorInfo(hass,explicit);return isPowerSensor(hass,explicit)?{...e,source:'manual'}:{...e,value:'Unavailable',source:'manual'};}
    const device=registry?.find(d=>d.entities.includes(id));
    if(!device||(device.controlSwitches??device.entities.filter(v=>v.startsWith('switch.'))).length!==1||device.controlSwitches&&!device.controlSwitches.includes(id))return null;
    const candidates=device.entities.filter(v=>isPowerSensor(hass,v));
    if(candidates.length!==1)return null;
    return {...sensorInfo(hass,candidates[0]),source:'registry'};
  }
  const iconType=(hass,id,registry)=>{
    const d=registry?.find(v=>v.id===id),a=hass?.states?.[id]?.attributes??{},domain=String(id??'').split('.')[0];
    if(d){const types=[...new Set(d.entities.map(v=>iconType(hass,v,registry)))];return ['ac','thermostat','dehumidifier','humidifier','plug','switch','light'].find(v=>types.includes(v))??(types.length===1?types[0]:'hub')}
    if(domain==='light')return 'light';
    if(domain==='climate')return (Array.isArray(a.hvac_modes)?a.hvac_modes:[]).some(v=>['cool','dry','fan_only'].includes(v))?'ac':'thermostat';
    if(domain==='humidifier')return a.device_class==='humidifier'?'humidifier':'dehumidifier';
    if(domain==='switch'){const device=registry?.find(v=>v.entities.includes(id));return ['outlet','plug'].includes(a.device_class)||device?.entities.some(v=>sensorInfo(hass,v)?.kind==='power')?'plug':'switch'}
    if(['sensor','binary_sensor'].includes(domain)){const kind=a.device_class;return ['door','window','opening','garage_door'].includes(kind)?'contact':['motion','occupancy','presence'].includes(kind)?'motion':kind==='temperature'?'thermostat':kind==='humidity'?'humidity':['power','energy','current','voltage'].includes(kind)?'power':kind==='battery'?'battery':kind==='smoke'?'smoke':'sensor'}
    return 'hub';
  };
  const hiddenPower=c=>Array.isArray(c?.power_hidden)?[...new Set(c.power_hidden.filter(NexusCore.deviceId))].sort():[];
  const powerHidden=(c,id)=>hiddenPower(c).includes(id);
  function deviceRequest(hass,config,zone,id,action,value,armed){
    if(!armed||typeof hass?.callService!=='function'||hass.connected===false||!deviceIds(config,zone).includes(id))return null;
    const e=deviceInfo(hass,id);if(!e?.available||powerHidden(config,id)&&(["on","off"].includes(action)||action==="hvac"&&value==="off"))return null;
    const validTemp=v=>typeof v==='number'&&Number.isFinite(v)&&v>=e.min-1e-8&&v<=e.max+1e-8&&Math.abs((v-e.min)/e.step-Math.round((v-e.min)/e.step))<1e-6;
    let service,data={};
    if(['switch','humidifier'].includes(e.domain)&&['on','off'].includes(action))service=action==='on'?'turn_on':'turn_off';
    else if(['climate','humidifier'].includes(e.domain)&&action==='humidity'&&e.humidity&&Number.isInteger(value)&&value>=e.minHumidity&&value<=e.maxHumidity&&Math.abs((value-e.minHumidity)/e.humidityStep-Math.round((value-e.minHumidity)/e.humidityStep))<1e-6){service='set_humidity';data={humidity:value};}
    else if(e.options.some(o=>o.key===action&&o.values.includes(value))){const opts={fan:['set_fan_mode','fan_mode'],preset:['set_preset_mode','preset_mode'],swing:['set_swing_mode','swing_mode'],swing_horizontal:['set_swing_horizontal_mode','swing_horizontal_mode'],mode:['set_mode','mode']};if(!Object.hasOwn(opts,action))return null;const [fn,key]=opts[action];service=fn;data={[key]:value};}
    else if(e.domain==='climate'&&action==='hvac'&&e.modes.includes(value)){service='set_hvac_mode';data={hvac_mode:value};}
    else if(e.domain==='climate'&&action==='target'&&e.single&&validTemp(value)){service='set_temperature';data={temperature:value};}
    else if(e.domain==='climate'&&action==='range'&&e.range&&Array.isArray(value)&&value.length===2&&value.every(validTemp)&&value[0]<=value[1]){service='set_temperature';data={target_temp_low:value[0],target_temp_high:value[1]};}
    else return null;
    return {domain:e.domain,service,data,target:{entity_id:id}};
  }
  function request(hass, config, zone, action, value, armed,selectedId) {
    if (!armed || !NexusCore.zones(config).includes(zone) || hass?.connected===false || typeof hass?.callService!=='function') return null;
    const list=ids(config,zone),id=selectedId??list[0],e=list.includes(id)?info(hass,id):null;
    if (!e?.available) return null;
    let service='turn_on', data={};
    switch(action) {
      case 'on': break;
      case 'off': service='turn_off';break;
      case 'brightness':
        if(!e.dim || !Number.isInteger(value)||value<1||value>100)return null;
        data.brightness_pct=value;break;
      case 'color':
        if(!e.color||typeof value!=='string'||!/^#[0-9a-f]{6}$/i.test(value))return null;
        data.rgb_color=[1,3,5].map(i=>parseInt(value.slice(i,i+2),16));break;
      case 'temperature':
        if(!e.temperature||!Number.isInteger(value)||value<e.minKelvin||value>e.maxKelvin)return null;
        data.color_temp_kelvin=value;break;
      case 'effect':
        if(typeof value!=='string'||!e.effects.includes(value))return null;
        data.effect=value;break;
      default:return null;
    }
    return {domain:'light',service,data,target:{entity_id:id}};
  }
  function groupInfo(hass,config,zone){
    const lights=ids(config,zone).map(id=>info(hass,id)).filter(e=>e?.available);
    if(!lights.length)return null;
    const first=lights[0],same=key=>lights.every(e=>JSON.stringify(e[key])===JSON.stringify(first[key]))?first[key]:null;
    return {...first,id:'all',name:'All room lights',state:same('state')??'mixed',dim:lights.every(e=>e.dim),color:lights.every(e=>e.color),temperature:lights.every(e=>e.temperature),minKelvin:Math.max(...lights.map(e=>e.minKelvin)),maxKelvin:Math.min(...lights.map(e=>e.maxKelvin)),effects:first.effects.filter(v=>lights.every(e=>e.effects.includes(v))),brightness:same('brightness'),kelvin:same('kelvin'),rgb:same('rgb'),effect:same('effect'),targets:lights.map(e=>e.id)};
  }
  function groupRequest(hass,config,zone,action,value,armed){
    const g=groupInfo(hass,config,zone);if(!g)return null;
    const requests=g.targets.map(id=>request(hass,config,zone,action,value,armed,id));
    if(requests.some(r=>!r))return null;
    return {...requests[0],target:{entity_id:g.targets},skipped:ids(config,zone).length-g.targets.length};
  }
  function roomRequest(hass,config,zone,action,armed){
    if(!armed||!['on','off'].includes(action)||typeof hass?.callService!=='function'||hass.connected===false)return null;
    const all=ids(config,zone),available=all.filter(id=>info(hass,id)?.available);
    if(!available.length)return null;
    return {domain:'light',service:action==='on'?'turn_on':'turn_off',data:{},target:{entity_id:available},skipped:all.length-available.length};
  }
  // Registry IDs, not name matching, identify all entities of one HA device.
  function registry(devices,entities){
    if(!Array.isArray(devices)||!Array.isArray(entities))throw Error('Device registry response unavailable.');
    const byId=new Map();
    for(const d of devices)if(NexusCore.hardwareId(d?.id)&&!d.disabled_by)byId.set(d.id,{id:d.id,name:String(d.name_by_user||d.name||d.id),model:[d.manufacturer,d.model].filter(v=>typeof v==='string'&&v).join(' '),entities:[],controlSwitches:[]});
    for(const e of entities)if(e&&!e.disabled_by&&!e.hidden_by&&typeof e.entity_id==='string'&&/^[a-z0-9_]+\.[a-z0-9_]+$/.test(e.entity_id)&&byId.has(e.device_id)){
      const list=byId.get(e.device_id).entities;if(!list.includes(e.entity_id))list.push(e.entity_id);const device=byId.get(e.device_id);if(e.entity_id.startsWith('switch.')&&!e.entity_category&&!device.controlSwitches.includes(e.entity_id))device.controlSwitches.push(e.entity_id);
    }
    return [...byId.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
  }
  async function loadRegistry(hass){
    if(!hass?.states||hass.connected===false||typeof hass.callWS!=='function')throw Error('Home Assistant connection unavailable.');
    const [devices,entities]=await Promise.all([hass.callWS({type:'config/device_registry/list'}),hass.callWS({type:'config/entity_registry/list'})]);
    return registry(devices,entities);
  }
  function hardwareReadings(hass,device){
    if(!device||!hass?.states)return [];
    return device.entities.filter(id=>Object.hasOwn(hass.states,id)).map(id=>entityReading(hass,id));
  }
  function entityReading(hass,id){
    const e=Object.hasOwn(hass?.states??{},id)?hass.states[id]:null,a=e?.attributes??{},available=!!(hass?.connected!==false&&e&&typeof e.state==='string'&&!['unknown','unavailable'].includes(e.state));
    const sensor=sensorInfo(hass,id),light=info(hass,id),control=deviceInfo(hass,id);
    let value=available?(sensor?.value??(light?(light.state==='on'?'On'+(light.brightness===null?'':' · '+light.brightness+'%'):'Off'):e.state+(a.unit_of_measurement?' '+a.unit_of_measurement:''))):'Unavailable';
    const details=[];
    if(available&&light){if(light.kelvin!==null)details.push(['White temperature',light.kelvin+' K']);if(light.effect)details.push(['Effect',light.effect]);}
    if(available&&control?.domain==='climate'){if(control.current!==null)details.push(['Current temperature',control.current+' '+control.unit]);if(control.target!==null)details.push(['Target',control.target+' '+control.unit]);if(control.action)details.push(['Operating',control.action]);}
    return {id,name:name(hass,id),available,value,details};
  }
  return {isPowerSensor,powerLinks,iconType,hiddenPower,powerHidden,groupInfo,groupRequest,name,label,controlConfig,registry,loadRegistry,hardwareReadings,entityReading,zones,lightId,ids,mappings,choices,info,request,roomRequest,presets,glow,roomGlow,sensorIds,sensorMappings,sensorInfo,sensorChoices,contactInfo,deviceIds,deviceMappings,deviceInfo,deviceChoices,powerMappings,powerInfo,deviceRequest};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=NexusLive;

/* Direct editor for a dedicated, storage-mode NEXUS dashboard.
   Read newest config before saving and refuse ambiguous layouts or stale edits. */
const NexusConfig = (() => {
  const entityId=id=>typeof id==='string'&&/^[a-z0-9_]+\.[a-z0-9_]+$/.test(id);
  const monitor=c=>Array.isArray(c?.read_only_entities)?[...new Set(c.read_only_entities.filter(entityId))].slice(0,12):[];
  // Shared cosmetic overrides; never alter the registry, entity IDs or service routing.
  const appearanceIcons=['light','plug','switch','ac','thermostat','dehumidifier','humidifier','humidity','contact','motion','power','battery','smoke','sensor','hub','fan','server','camera','curtain','speaker','lock','led','outlet'];
  const appearanceId=id=>entityId(id)||(NexusCore.hardwareId(id)&&!['__proto__','constructor','prototype'].includes(id));
  function appearance(c){
    const raw=c?.device_appearance;if(!raw||typeof raw!=='object'||Array.isArray(raw))return {};
    return Object.fromEntries(Object.entries(raw).filter(([id,v])=>appearanceId(id)&&v&&typeof v==='object'&&!Array.isArray(v)).flatMap(([id,v])=>{
      const name=typeof v.name==='string'?v.name.trim().slice(0,80):'',icon=appearanceIcons.includes(v.icon)?v.icon:'';
      return name||icon?[[id,{...(name?{name}:{}),...(icon?{icon}:{})}]]:[];
    }).sort(([a],[b])=>a.localeCompare(b)));
  }
  const route=pathname=>{
    const m=String(pathname??'').match(/^\/([a-z0-9_-]+)(?:\/([a-z0-9_-]+))?\/?$/);
    return m&&m[1].includes('-')?{dashboard:m[1],view:m[2]??''}:null;
  };
  const allowed=(h,path)=>!!(h?.user?.is_admin===true&&h.connected!==false&&typeof h.callWS==='function'&&route(path));
  // A stale marker must never represent a light no longer assigned to that room.
  function pruneMarkers(layout,lights,sensors={},devices={}){
    if(layout.markers)layout.markers=layout.markers.filter(m=>[lights[m.room]].flat().includes(m.entity_id));
    if(layout.device_markers)layout.device_markers=layout.device_markers.filter(m=>(devices[m.room]??[]).includes(m.entity_id));
    if(layout.sensor_markers)layout.sensor_markers=layout.sensor_markers.filter(m=>(sensors[m.room]??[]).includes(m.entity_id));
    for(const f of layout.features??[])if(f.sensor&&!(sensors[f.room]??[]).includes(f.sensor))delete f.sensor;
    return layout;
  }
  const normalize=c=>{const lights=NexusLive.mappings(c),sensors=NexusLive.sensorMappings(c),devices=NexusLive.deviceMappings(c);return {layout:pruneMarkers(NexusCore.layout(c),lights,sensors,devices),lights,sensors,devices,device_power:NexusLive.powerMappings(c),power_sensor_links:NexusLive.powerLinks(c),power_hidden:NexusLive.hiddenPower(c),device_appearance:appearance(c),read_only_entities:monitor(c)}};
  const markerKinds={
    light:{field:'markers',idKey:'entity_id',mapping:'lights',ids:NexusLive.ids,normalize:NexusLive.mappings},
    sensor:{field:'sensor_markers',idKey:'entity_id',mapping:'sensors',ids:NexusLive.sensorIds,normalize:NexusLive.sensorMappings},
    device:{field:'device_markers',idKey:'entity_id',mapping:'devices',ids:NexusLive.deviceIds,normalize:NexusLive.deviceMappings},
    hardware:{field:'hardware_markers',idKey:'device_id'}
  };
  function marker(layout,ref){
    const spec=Object.hasOwn(markerKinds,ref?.kind)?markerKinds[ref.kind]:null;
    if(!spec)return null;
    const m=(layout[spec.field]??[]).find(m=>m.room===ref.room&&m[spec.idKey]===ref.id);
    return m?{spec,m}:null;
  }
  function levelMarkers(layout,level){
    return Object.entries(markerKinds).flatMap(([kind,spec])=>(layout[spec.field]??[]).flatMap((m,i)=>{
      const p=NexusCore.stairPoint(layout.rooms,m);
      return p?.level===level?[{kind,room:m.room,id:m[spec.idKey],x:p.x,y:p.y,index:i}]:[];
    }));
  }
  // Marker edits are pure draft transactions: the registry and actual devices are untouched.
  function editMarker(settings,ref,action,target){
    const next=normalize(settings),l=next.layout,found=marker(l,ref);
    if(!found||!['move','remove','unassign'].includes(action))throw Error('Select an existing marker first.');
    const {spec,m}=found,source=m.room,whole=!spec.mapping,oldPower=next.device_power?.[source]?.[ref.id];
    let dest=null;
    if(action==='move'){
      dest=l.rooms.find(r=>r.id===target?.room);
      if(!dest||!Number.isFinite(target.x)||!Number.isFinite(target.y)||!Number.isInteger(target.x*2)||!Number.isInteger(target.y*2)||!NexusCore.interior(dest,target.x,target.y))throw Error('Place the marker inside a room.');
      if(dest.id!==source&&marker(l,{...ref,room:dest.id}))throw Error('This device already has a marker in the destination room.');
      Object.assign(m,{room:dest.id,x:target.x-dest.x,y:target.y-dest.y});
    }else l[spec.field]=l[spec.field].filter(v=>v!==m);
    if(!whole&&(action==='unassign'||(action==='move'&&dest.id!==source))){
      const map={...next[spec.mapping],[source]:spec.ids(next,source).filter(id=>id!==ref.id)};
      if(dest)map[dest.id]=[...new Set([...spec.ids(next,dest.id),ref.id])];
      next[spec.mapping]=spec.normalize({...next,[spec.mapping]:map});
      if(ref.kind==='device'&&dest&&oldPower&&NexusLive.sensorIds(next,dest.id).includes(oldPower)&&!next.device_power?.[dest.id]?.[ref.id]){
        next.device_power={...next.device_power,[dest.id]:{...next.device_power[dest.id],[ref.id]:oldPower}};
      }
    }
    return normalize(next);
  }
  function cardIn(raw,at){
    const v=raw?.views?.[0],c=v?.cards?.[0];
    if(!Array.isArray(raw?.views)||raw.views.length!==1||v?.type!=='panel'||!Array.isArray(v.cards)||v.cards.length!==1||c?.type!=='custom:nexus-dashboard'||raw.strategy||v.strategy||
       (at.view&&at.view!==String(v.path??'0')&&at.view!=='0'))
      throw Error('Direct editing requires a dedicated dashboard containing one NEXUS panel. Use the standard Home Assistant card editor for other layouts.');
    return c;
  }
  async function load(h,path){
    if(!allowed(h,path))throw Error('An administrator connection to a dedicated dashboard is required.');
    const at=route(path),dashboards=await h.callWS({type:'lovelace/dashboards/list'});
    if(!Array.isArray(dashboards)||!dashboards.some(d=>d.url_path===at.dashboard&&d.mode==='storage'))
      throw Error('Direct editing supports storage-mode dashboards only.');
    const raw=await h.callWS({type:'lovelace/config',url_path:at.dashboard});
    const card=cardIn(raw,at);
    return {at,raw,card,settings:normalize(card)};
  }
  function update(raw,at,settings,kind,zone){
    const next=JSON.parse(JSON.stringify(raw)),c=cardIn(next,at);
    if(kind==='appearance')c.device_appearance=appearance(settings);
    else if(kind==='monitor')c.read_only_entities=monitor(settings);
    else if(kind==='lighting')c.lights=NexusLive.mappings({...c,lights:settings.lights});
    else if(kind==='power-link'){const links=NexusLive.powerLinks(c),draft=NexusLive.powerLinks(settings);if(!NexusCore.switchId(zone))throw Error('Invalid switch.');if(draft[zone])links[zone]=draft[zone];else delete links[zone];c.power_sensor_links=links;}
    else if(kind==='power')c.power_hidden=NexusLive.hiddenPower(settings);
    else if(kind==='hardware'){
      // Only this existing marker's sensor and switch visibility is updated; no geometry or entity assignments.
      const layout=NexusCore.layout(c),draft=NexusCore.layout(settings);
      const m=(layout.hardware_markers??[]).find(m=>m.device_id===zone),selected=(draft.hardware_markers??[]).find(m=>m.device_id===zone);
      if(!m||!selected||m.room!==selected.room)throw Error('Device marker no longer exists in this room.');
      for(const key of ['hidden_sensors','hidden_switches']){if(selected[key]?.length)m[key]=[...selected[key]];else delete m[key];}
      c.layout=layout;c.power_hidden=NexusLive.hiddenPower(settings);
    }
    else if(kind==='layout'){
      const layout=NexusCore.layout(settings);
      const retained={...c,lights:settings.lights??c.lights,sensors:settings.sensors??c.sensors,devices:settings.devices??c.devices};
      for(const zone of NexusCore.zones(c))if(!layout.rooms.some(r=>r.id===zone)&&NexusLive.ids(retained,zone).length)throw Error('Remove assigned lights from the room before deleting it.');
      for(const zone of NexusCore.zones(c))if(!layout.rooms.some(r=>r.id===zone)&&NexusLive.sensorIds(retained,zone).length)throw Error('Remove assigned sensors from the room before deleting it.');
      for(const zone of NexusCore.zones(c))if(!layout.rooms.some(r=>r.id===zone)&&NexusLive.deviceIds(retained,zone).length)throw Error('Remove assigned switches and thermostats before deleting it.');
      // Layout placement may explicitly assign entities, including to newly created rooms.
      const combined={...c,layout,lights:settings.lights??c.lights,sensors:settings.sensors??c.sensors,devices:settings.devices??c.devices,device_power:settings.device_power??c.device_power};
      c.lights=NexusLive.mappings(combined);
      c.sensors=NexusLive.sensorMappings(combined);
      c.devices=NexusLive.deviceMappings(combined);
      c.device_power=NexusLive.powerMappings(combined);
      c.layout=pruneMarkers(layout,c.lights,c.sensors,c.devices);
    }
    else if(kind==='room'&&NexusCore.zones(c).includes(zone)){
      c.lights={...NexusLive.mappings(c)};
      const id=NexusLive.mappings({...c,lights:settings.lights})[zone];
      if(id)c.lights[zone]=id;else delete c.lights[zone];
      if(settings.sensors!==undefined){const sensors=NexusLive.sensorMappings(c),ids=NexusLive.sensorIds({...c,sensors:settings.sensors},zone);if(ids.length)sensors[zone]=ids;else delete sensors[zone];c.sensors=sensors;}
      if(settings.devices!==undefined){const devices=NexusLive.deviceMappings(c),ids=NexusLive.deviceIds({...c,devices:settings.devices},zone);if(ids.length)devices[zone]=ids;else delete devices[zone];c.devices=devices;}
      if(settings.device_power!==undefined){const links={...c.device_power,[zone]:settings.device_power?.[zone]??{}};c.device_power=NexusLive.powerMappings({...c,device_power:links});}
      else if(c.device_power)c.device_power=NexusLive.powerMappings(c);
    }else throw Error('Unrecognized configuration item.');
    if(['lighting','room'].includes(kind)&&c.layout)c.layout=pruneMarkers(NexusCore.layout(c),c.lights,NexusLive.sensorMappings(c),NexusLive.deviceMappings(c));
    return next;
  }
  async function save(h,path,snapshot,settings,kind,zone,stillCurrent=()=>true){
    const fresh=await load(h,path);
    if(fresh.at.dashboard!==snapshot.at.dashboard||fresh.at.view!==snapshot.at.view||
       JSON.stringify(fresh.raw)!==JSON.stringify(snapshot.raw))
      throw Error('Dashboard changed elsewhere. Close this editor, refresh, and try again.');
    if(!stillCurrent())throw Error('The editor or connection changed. No settings were saved.');
    const config=update(fresh.raw,fresh.at,settings,kind,zone);
    await h.callWS({type:'lovelace/config/save',url_path:fresh.at.dashboard,config});
    return normalize(cardIn(config,fresh.at));
  }
  return {appearance,appearanceId,appearanceIcons,route,allowed,normalize,monitor,entityId,cardIn,load,update,save,marker,levelMarkers,editMarker};
})();

const NEXUS_STYLE=":host{display:block;container-type:inline-size;--bg:#080f18;--panel:#101f2c;--edge:#284c5f;--cyan:#61e6ef;--muted:#a2bac8;--white:#e6f3fa;--green:#77e6b6;--amber:#f5bc87;color:var(--white);font:14px/1.4 system-ui,-apple-system,BlinkMacSystemFont,\"Segoe UI\",sans-serif;color-scheme:dark}\n*{box-sizing:border-box}button,input,select{font:inherit;color:inherit}button{cursor:pointer}button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}h1,h2,h3,p{margin:0}button:disabled{opacity:.5;cursor:not-allowed}.app{border:1px solid #304b5a;border-radius:12px;background:radial-gradient(ellipse at 50% 5%,#16303b,transparent 64%),var(--bg);overflow:hidden;min-width:0}.header{display:flex;align-items:center;justify-content:space-between;padding:17px 19px;background:#0c1824;border-bottom:1px solid var(--edge);gap:10px}.brand{display:flex;align-items:center;gap:12px}.logo{width:30px;height:30px;display:grid;place-items:center;transform:rotate(45deg);border:1px solid var(--cyan);box-shadow:0 0 15px #61e6ef44;border-radius:5px}.logo b{transform:rotate(-45deg);color:var(--cyan);font-size:20px}.wordmark{font-size:20px;letter-spacing:3px;font-weight:600}.caption{font-size:11px;color:var(--muted)}.caps{font-size:10px;letter-spacing:1.5px;text-transform:uppercase;color:var(--muted)}.status{color:var(--green);font-size:11px;text-align:right}.status:before{content:\"\";display:inline-block;width:6px;height:6px;background:var(--green);border-radius:50%;margin-right:5px;box-shadow:0 0 8px var(--green)}.clock{font-size:19px;color:var(--white);font-variant-numeric:tabular-nums}.frame{display:grid;grid-template-columns:155px minmax(0,1fr)}.nav{display:flex;flex-direction:column;gap:5px;padding:10px;background:#0b1722;border-right:1px solid var(--edge)}.nav button{display:flex;align-items:center;gap:11px;text-align:left;border:1px solid transparent;background:transparent;padding:11px 8px;color:var(--muted);border-radius:5px;min-height:44px}.nav .symbol{font-size:19px;line-height:1;min-width:20px;text-align:center}.nav button[aria-current=page]{background:#153744;border-color:#385d70;box-shadow:inset 2px 0 var(--cyan);color:var(--cyan)}main{padding:16px;min-width:0}.top{display:flex;align-items:end;justify-content:space-between;gap:10px;margin-bottom:13px}.top h1{font-size:24px;font-weight:550;letter-spacing:-.4px}.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin-bottom:12px}.kpi{background:linear-gradient(135deg,#15303b,#101c28 85%);border:1px solid var(--edge);border-radius:7px;padding:12px;text-align:left;min-width:0}.kpi span{color:var(--muted);font-size:12px}.kpi strong{display:block;font-size:26px;font-weight:500;letter-spacing:-.5px;font-variant-numeric:tabular-nums;white-space:nowrap}.kpi em{font-style:normal;font-size:12px;color:var(--muted);letter-spacing:0}.grid{display:grid;gap:12px;grid-template-columns:minmax(0,1.5fr) minmax(240px,1fr)}.triples{display:grid;gap:12px;grid-template-columns:repeat(3,minmax(0,1fr));margin-top:12px}.panel{position:relative;background:linear-gradient(145deg,#122431,#0c1824);border:1px solid var(--edge);border-radius:8px;padding:13px;min-width:0}.panel:before{content:\"\";position:absolute;top:0;left:12px;width:30px;height:1px;background:var(--cyan);box-shadow:0 0 8px var(--cyan)}.head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}.head h2{font-size:15px;font-weight:600}.tag{color:var(--cyan);font-size:10px;letter-spacing:.4px;white-space:nowrap}.model{background:#08131e;border:1px solid #315061;border-radius:5px;position:relative}.model canvas{width:100%;height:252px;display:block}.modeltools{position:absolute;top:8px;right:8px;display:flex;gap:6px}.action,.scene,.modeltools button{border:1px solid #35586a;background:#132e3b;border-radius:5px;color:#b9e6ee;padding:10px 12px;min-height:44px}.modeltools button{min-height:40px;padding:5px 9px}.rooms{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-top:9px}.room{background:#112732;border:1px solid #365563;border-radius:5px;text-align:left;padding:8px;min-height:48px;min-width:0}.room[data-on=true]{background:radial-gradient(ellipse at 10% 0,#1d4550,#102631 75%);border-color:#42747d}.room[aria-pressed=true]{border-color:var(--cyan);box-shadow:0 0 8px #61e6ef22}.room b{display:block;font-size:12px;font-weight:550}.room span{font-size:11px;color:var(--muted)}.lighthead{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:8px 0 12px}.lighthead h3{font-size:19px;font-weight:500}.switch{width:46px;height:27px;border-radius:16px;border:1px solid #527180;background:#233b47;padding:3px}.switch:after{content:\"\";display:block;width:19px;height:19px;border-radius:50%;background:#a0b6c3;transition:transform .2s}.switch[aria-checked=true]{background:#24848c;border-color:var(--cyan)}.switch[aria-checked=true]:after{transform:translateX(19px);background:#d2feff}.strip{margin:9px 0 12px;padding:8px 6px;display:flex;gap:3px;background:#08131d;border:1px solid #345365;border-radius:5px}.strip i{height:14px;flex:1;min-width:1px;background:var(--led);box-shadow:0 0 8px var(--led);border-radius:2px}.rangehead{display:flex;justify-content:space-between;color:var(--muted);font-size:12px;margin-top:8px}input[type=range]{width:100%;height:25px;margin:4px 0;accent-color:var(--cyan)}.colours{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin:6px 0 10px}.colours button{min-height:41px;background:var(--c);border:2px solid #375665;border-radius:6px;box-shadow:inset 0 0 0 4px #10212d}.colours button[aria-pressed=true]{border-color:var(--cyan);box-shadow:inset 0 0 0 4px #10212d,0 0 7px #61e6ef}.scenes{display:flex;flex-wrap:wrap;gap:7px;margin-top:8px}.scene{flex:1;white-space:nowrap}.scene[aria-pressed=true]{color:var(--cyan);border-color:var(--cyan);background:#19434e}select,input[type=text]{width:100%;min-height:44px;padding:8px;border:1px solid #34566b;background:#0a1620;border-radius:5px;font-size:16px}.flow{display:grid;grid-template-columns:1fr 23px 1fr;grid-template-rows:auto auto;gap:8px 0;align-items:center;margin:10px 0}.node{background:#102d3b;border:1px solid #355a6e;border-radius:5px;text-align:center;padding:8px 5px;min-width:0}.node b{display:block;font-size:18px;font-weight:500;white-space:nowrap}.node span{display:block;color:var(--muted);font-size:11px}.node.home{grid-column:3;grid-row:1/span 2;align-self:stretch;display:flex;flex-direction:column;justify-content:center}.flowline{height:2px;background:#28707b;position:relative;overflow:hidden}.flowline:after{content:\"\";position:absolute;height:2px;width:9px;background:#b5ffff;box-shadow:0 0 8px #b5ffff;animation:flow 1.6s linear infinite}@keyframes flow{from{left:-9px}to{left:100%}}.bar{height:7px;background:#223a46;border-radius:3px;overflow:hidden;margin:5px 0 8px}.bar span{display:block;width:var(--v);height:100%;background:linear-gradient(90deg,#287a88,var(--cyan))}.row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 0;border-bottom:1px solid #263d4b}.row:last-child{border:0}.row b{font-weight:500}.ok{color:var(--green)}.camera{position:relative;background:#101d25;border:1px solid #49616c;border-radius:5px;overflow:hidden}.camera canvas{width:100%;height:130px;display:block}.camera span{position:absolute;top:7px;left:7px;background:#08131cdb;padding:4px 5px;font-size:10px}.camera-controls{display:flex;gap:6px;margin:8px 0}.camera-controls button{flex:1;font-size:12px}.camera-controls button[aria-pressed=true]{border-color:var(--cyan);color:var(--cyan)}.service{margin-bottom:8px}.service .row{padding:6px 0;border:0}.ai{display:flex;align-items:center;gap:10px;margin-top:12px}.orb{width:34px;height:34px;border-radius:50%;flex-shrink:0;background:radial-gradient(circle at 30% 25%,#cffeff,#34b6cb 37%,#103c53 64%,#071827 70%);border:1px solid var(--cyan);box-shadow:0 0 16px #60e5f055}.ai form{display:flex;gap:7px;flex:1;min-width:0}.ai input{min-width:0;flex:1}.reply{color:var(--muted);font-size:12px;margin-top:7px}.tempdial{width:180px;height:180px;border:7px solid #4bb6c1;border-bottom-color:#243b48;margin:12px auto;border-radius:50%;display:grid;place-items:center;text-align:center}.tempdial b{font-size:36px;color:var(--cyan);font-weight:500}.tempbuttons{display:flex;justify-content:center;gap:10px}.tempbuttons button{min-width:65px;font-size:22px}.footer{padding:9px 14px;border-top:1px solid #2a4555;background:#0b1721;color:var(--muted);font-size:11px;display:flex;justify-content:space-between;gap:5px;flex-wrap:wrap}.mobile-only{display:none}.notice{font-size:12px;color:var(--muted);padding:10px 0}.liveval{overflow-wrap:anywhere}.navitem-icon{font-family:system-ui}.controlrow{display:flex;gap:6px;margin:8px 0}.controlrow .action{flex:1}\n@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}\n@container(max-width:850px){.frame{grid-template-columns:64px minmax(0,1fr)}.nav{padding:7px 3px}.nav button{flex-direction:column;gap:4px;padding:8px 1px;font-size:10px}.triples{grid-template-columns:repeat(2,minmax(0,1fr))}.triples .telemetry{grid-column:1/-1}.kpi{padding:9px}.kpi strong{font-size:23px}.rooms{grid-template-columns:repeat(2,minmax(0,1fr))}}\n@container(max-width:650px){.frame{display:flex;flex-direction:column}.nav{order:2;position:sticky;bottom:0;z-index:3;flex-direction:row;justify-content:space-between;border-right:0;border-top:1px solid var(--edge);padding:6px 3px;flex-wrap:wrap}.nav button{flex:1;min-width:44px;min-height:48px;font-size:10px;box-shadow:none!important}.nav .symbol{font-size:20px}main{padding:12px}.header{padding:13px 12px}.wordmark{font-size:17px}.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.grid,.triples{grid-template-columns:1fr}.triples .telemetry{grid-column:auto}.desktop-only{display:none!important}.mobile-only{display:block}.rooms{grid-template-columns:1fr 1fr}.room{min-height:64px}.model canvas{height:235px}.colours button{min-height:44px}.ai{flex-wrap:wrap}.ai form{min-width:100%}.top h1{font-size:22px}.status{font-size:10px}.scenes{display:grid;grid-template-columns:1fr 1fr}.scene{white-space:normal}.camera canvas{height:170px}}\n@container(max-width:650px){.nav button[data-value=climate],.nav button[data-value=assistant]{display:flex}.nav button{flex:1;min-width:44px}.mobile-only .panel{margin-top:10px}.grid>.mobile-only .panel{margin-top:0}}\n.mode-banner{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:0 0 12px;background:#10232e;border:1px solid var(--edge);border-radius:7px;padding:10px;color:var(--muted);font-size:12px;flex-wrap:wrap}.mode-banner.active{border-color:var(--amber);color:var(--amber);background:#2d251e}.status.live-mode{color:var(--amber)}.status.live-mode:before{background:var(--amber)}.live-lights{max-width:100%}.live-zones .room span{display:block;overflow-wrap:anywhere}.live-controls{max-width:680px;margin:14px auto 0}.live-state{font-weight:600;color:var(--cyan)}.entity-id{overflow-wrap:anywhere}.live-adjust{align-items:center}.live-adjust input,.live-adjust select{flex:1;min-width:0}.live-adjust .action{flex:0 0 auto}.live-adjust input[type=color]{height:48px;background:#091824;border:1px solid var(--edge);border-radius:5px}.live-controls .action{min-height:48px}.live-controls .notice{overflow-wrap:anywhere}\n.top-tools{display:flex;flex-direction:column;align-items:end;gap:6px;flex-shrink:0}.top-tools .action{min-height:44px;padding:7px 10px}.mode-banner.editing{border-color:var(--cyan);color:var(--cyan)}.room-wrap{min-width:0;position:relative}.room-wrap>.room{width:100%;height:100%}.room-wrap:has(.cog)>.room{padding-right:38px;min-height:58px}.cog{display:grid;place-items:center;width:34px;height:34px;border-radius:7px;border:1px solid var(--cyan);background:#113442;color:var(--cyan);font-size:19px;box-shadow:0 0 8px #61e6ef36;position:absolute;right:7px;top:7px;z-index:1}.panel:has(>.cog)>.head{padding-right:39px;min-height:34px}.room-wrap>.cog{right:4px;top:4px}.config-dialog{width:min(500px,calc(100% - 28px));max-height:85dvh;background:#102331;color:var(--white);border:1px solid var(--cyan);border-radius:10px;padding:0;box-shadow:0 12px 55px #0009;overflow:auto}.config-dialog::backdrop{background:#050b13bd}.dialog-head,.dialog-actions{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 16px;border-bottom:1px solid var(--edge)}.dialog-actions{border-top:1px solid var(--edge);border-bottom:0;justify-content:flex-end;position:sticky;bottom:0;background:#102331}.dialog-body{padding:5px 16px 15px}.config-label{display:block;margin:12px 0 5px;color:var(--muted);font-size:12px}.config-label select{display:block;margin-top:5px}.config-error{color:#ffac9b;margin-top:12px;overflow-wrap:anywhere}.config-saved{color:var(--green);padding:0 0 10px}.monitor-list .row span{overflow-wrap:anywhere;min-width:0}.dialog-actions button:last-child{border-color:var(--cyan);color:var(--cyan)}@container(max-width:650px){.cog{width:40px;height:40px}.room-wrap:has(.cog)>.room{padding-right:47px;min-height:70px}.panel:has(>.cog)>.head{padding-right:45px}.top-tools .action{font-size:12px}.top h1{font-size:20px}}\n.room-lights-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:15px 0 8px}.room-lights-head h3{font-size:15px}.device-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px}.device-tile{min-height:58px;overflow-wrap:anywhere}.device-tile span{text-transform:capitalize}.kelvin-presets{display:grid;grid-template-columns:repeat(auto-fit,minmax(105px,1fr));gap:7px;margin:8px 0}.temp-preset{display:flex;flex-direction:column;align-items:flex-start;gap:4px;text-align:left;padding:8px;min-width:0}.temp-preset i{height:13px;width:100%;background:var(--swatch);border-radius:3px}.temp-preset b{font-size:12px}.temp-preset span{font-size:11px;color:var(--muted)}.temp-preset[aria-pressed=true]{border-color:var(--cyan);box-shadow:0 0 8px #61e6ef55}.config-zone{padding:12px 0;border-bottom:1px solid var(--edge)}.assigned-lights .row span{overflow-wrap:anywhere}\n.map-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px}.map-controls select{flex:1;min-width:120px;width:auto}.map-controls .controlrow{flex:0 0 auto}.map-level{margin-top:10px}.map-level h3{font-size:13px;margin:8px 0;color:#a8cbd9}.map-level .rooms{margin-top:8px}.layout-room{border-top:1px solid #315061;padding:10px 0;display:grid;gap:8px}.layout-row,.layout-coordinates{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.layout-coordinates{grid-template-columns:repeat(4,minmax(0,1fr))}.layout-room label,.layout-row label{display:grid;gap:4px;font-size:12px;color:#a9bac8;min-width:0}.layout-room input,.layout-row input,.layout-room select,.layout-row select{width:100%;min-width:0;box-sizing:border-box}.layout-coordinates input{padding:8px 4px}.layout-room .action{justify-self:start}\n@container (max-width:480px){.layout-coordinates{grid-template-columns:repeat(2,minmax(0,1fr))}.map-controls .controlrow{width:auto}}\n.layout-dialog{width:min(850px,calc(100% - 24px))}.graph-editor{padding:10px 0;border-bottom:1px solid var(--edge);display:grid;gap:8px}.graph-pickers{display:grid;grid-template-columns:1fr 1fr;gap:8px}.graph-pickers label,.graph-upload{display:grid;gap:4px;min-width:0;color:var(--muted);font-size:12px}.graph-pickers select{min-width:0}.graph-tools{display:flex;flex-wrap:wrap;align-items:center;gap:6px}.graph-tools .action{min-height:44px;padding:6px 10px;font-size:12px}.graph-tools .action[aria-pressed=true]{color:var(--cyan);border-color:var(--cyan);background:#153849}.graph-canvas{display:block;width:100%;height:clamp(250px,42vh,420px);background:#081723;border:1px solid #3c677b;border-radius:6px;touch-action:none;overscroll-behavior:contain}.graph-status{font-size:12px;color:#9ce9f5;min-height:1em;overflow-wrap:anywhere}.graph-upload{flex:1;min-width:0}.graph-upload input{width:100%;min-width:0;padding:5px;max-width:100%;font-size:12px}.graph-marks .row span{overflow-wrap:anywhere;min-width:0}\n.graph-manage{padding:6px 0;border-bottom:1px solid var(--edge)}.graph-manage [data-act=layout-graph-delete-room]:not(:disabled){border-color:#d4818c;color:#ffb7be}.graph-pickers{grid-template-columns:repeat(3,minmax(0,1fr))}@container(max-width:650px){.graph-pickers{grid-template-columns:repeat(2,minmax(0,1fr))}.graph-pickers label:last-child{grid-column:1/-1}}\n.model canvas[data-map-stack]{height:var(--stack-height,440px);width:100%}\n.delete-dialog{width:min(440px,calc(100% - 28px))}.delete-dialog .dialog-body{padding:12px 16px}.delete-dialog [data-act=layout-delete-confirm]{border-color:#d4818c!important;color:#ffb7be!important}\n.map-stairs{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.map-stairs .action{color:#a0f4c7;border-color:#47776e;min-height:40px}\n.map-legend{display:grid;gap:6px;margin-top:9px}.map-legend-room{border:1px solid #315061;border-radius:5px;padding:7px;display:grid;gap:5px;min-width:0}.map-legend-room>b{font-size:12px}.map-legend-room>span{font-size:11px;color:var(--muted)}.map-light-row{display:grid;grid-template-columns:24px minmax(0,1fr) auto;align-items:center;gap:6px;color:#c8e2ed;font-size:11px;overflow-wrap:anywhere}.map-light-row>span:last-child{color:var(--muted);text-align:right}.map-index{border:1px solid #50798a;border-radius:50%;display:grid;place-items:center;width:22px;height:22px;color:var(--cyan)}.graph-light-picker{display:grid;gap:4px;font-size:12px;color:var(--muted)}.live-map-grid{align-items:start;grid-template-columns:minmax(0,1fr) minmax(0,1fr)}\n@container(max-width:850px){.live-map-grid{grid-template-columns:1fr}}\n/* Layout workbench \u2014 same NEXUS colours, with grouped tools and a larger blueprint. */\n.layout-dialog{width:min(1100px,calc(100% - 24px));max-height:92dvh;background:linear-gradient(150deg,#142d3b,#0a1824 65%);border-color:#4a9ba9;box-shadow:0 18px 65px #000b,0 0 28px #4cc9e219}\n.layout-dialog .dialog-head{position:sticky;top:0;z-index:3;background:#102632;border-bottom-color:#396071}.layout-dialog .dialog-head h2{font-size:19px;font-weight:550}.layout-dialog .dialog-actions{z-index:3;background:#102632}.layout-dialog .dialog-actions button:last-child{background:#1c4958;box-shadow:0 0 12px #61e6ef22}\n.graph-editor{gap:12px;padding:14px 0 18px}.graph-pickers{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.graph-pickers label{font-weight:550;color:#b4cbd8}.graph-pickers select,.graph-light-picker select{border-color:#3d6174;background:#0b1c28}\n.graph-manage{border:0;padding:0;justify-content:space-between}.graph-manage .action{min-width:125px}.graph-manage [data-act=layout-add-level]{border-color:#528c9b;color:#b2f2ff}\n.graph-toolbar{display:flex;align-items:stretch;flex-wrap:wrap;gap:8px}.tool-group{display:grid;align-content:start;gap:6px;padding:7px 9px;border:1px solid #304e5e;border-radius:7px;background:#0b1b28;min-width:0}.tool-group-name{font-size:10px;letter-spacing:1px;text-transform:uppercase;color:#91acbb}.tool-buttons{display:flex;gap:5px;flex-wrap:wrap}.graph-tool{display:flex;align-items:center;gap:6px;padding:8px 9px;min-height:44px;font-size:12px;white-space:nowrap;background:#152c39}.graph-tool span{font-size:17px;color:#8dc2d1;line-height:1}.graph-tool[aria-pressed=true]{border-color:#79e2ee;color:#c5faff;background:#1c4b5d;box-shadow:inset 0 -2px #72e5ee,0 0 9px #61e6ef22}.graph-tool:disabled{opacity:.45}\n.graph-workspace{display:grid;grid-template-columns:minmax(0,1fr) minmax(210px,255px);gap:10px;align-items:start}.graph-stage{min-width:0;border:1px solid #3f6e7f;background:#081723;border-radius:8px;overflow:hidden;box-shadow:0 0 16px #66d3ed0d}.graph-stage-head{display:flex;gap:8px;justify-content:space-between;align-items:center;padding:10px 12px;border-bottom:1px solid #2d5060;background:#102633}.graph-stage-head strong{font-size:14px;overflow-wrap:anywhere}.graph-stage-head span{font-size:11px;color:#aac0ce;white-space:nowrap}.graph-canvas{height:clamp(300px,47vh,470px);border:0;border-radius:0;cursor:crosshair}.graph-key{display:flex;flex-wrap:wrap;gap:12px;padding:9px 12px;border-top:1px solid #2d5060;font-size:11px;color:#b2cbd8}.graph-key span{display:flex;align-items:center;gap:5px}.graph-key i{width:15px;height:10px;display:inline-block}.key-room{border:1px solid #8ce9f7;background:#244959}.key-door{border-top:2px solid #ffdb8c}.key-divider{border-top:2px dashed #ff8b9a}.key-stair{background:#153c36;border:1px solid #a0f4c7}.key-light{border:1px solid #b5efff;border-radius:50%;width:10px!important}\n.graph-inspector{border:1px solid #315665;border-radius:8px;background:#0c202c;padding:12px;min-width:0;display:grid;gap:8px}.graph-inspector-head{display:grid;gap:3px}.graph-inspector-head strong{color:#c9f8ff;font-size:17px}.graph-inspector .notice{padding:0;line-height:1.5}.graph-detail{display:flex;gap:8px;justify-content:space-between;align-items:start;border-top:1px solid #284453;padding-top:7px;font-size:12px;color:#9db7c6}.graph-detail b{color:#d8ecf5;text-align:right;overflow-wrap:anywhere}.graph-view-tools .action{flex:1}.graph-status{min-height:3em;padding:8px;border:1px solid #305765;border-radius:5px;background:#0a1925;line-height:1.4}.graph-reference{background:#0c202c;border:1px solid #2c4c5c;border-radius:6px;padding:10px}.graph-reference .caption{margin-top:6px}.graph-marks{border:1px solid #294957;background:#0e202c;border-radius:6px;padding:10px}.graph-marks h3{font-size:14px;color:#b9e7f0}.layout-dialog .config-zone{padding:12px;border:1px solid #274856;border-radius:7px;background:#0d1f2b;margin-bottom:9px}.layout-dialog input{background:#091a25;color:#d6e9f2;border:1px solid #3a596a;border-radius:5px;min-height:44px}\n.map-light-row{width:100%;border:1px solid transparent;background:#102631;border-radius:5px;text-align:left;min-height:44px;padding:5px}.map-light-row[aria-pressed=true]{border-color:#6edce7;background:#1b4351}.live-map-grid canvas[data-map-canvas],.live-map-grid canvas[data-map-stack]{cursor:crosshair}.live-controls:focus{outline:1px solid #6edce7;outline-offset:6px;border-radius:4px}.live-lights>[data-act=map-jump]{display:block;margin-left:auto;min-height:44px;font-size:12px}\n@media(max-width:760px){.graph-workspace{grid-template-columns:1fr}.graph-inspector{order:-1;grid-template-columns:1fr 1fr;gap:7px;padding:9px}.graph-inspector-head,.graph-inspector>.notice,.graph-inspector .graph-light-picker,.graph-inspector .graph-view-tools,.graph-status{grid-column:1/-1}.graph-status{min-height:2.8em;margin:0}.graph-canvas{height:clamp(265px,44vh,380px)}.graph-toolbar{gap:6px}.tool-group{width:100%;padding:6px}.tool-buttons{gap:5px}.graph-tool{flex:1 0 auto;justify-content:center;font-size:12px;padding:6px 8px}.graph-pickers{grid-template-columns:1fr 1fr}.graph-pickers label:last-child{grid-column:1/-1}.layout-dialog .dialog-body{padding:5px 10px 12px}.layout-dialog .dialog-head,.layout-dialog .dialog-actions{padding:9px 10px}.graph-key{gap:8px;padding:8px}.graph-stage-head{padding:8px}.graph-manage .action{flex:1;min-width:0}}\n.graph-key .key-window{border-top:4px double #7edfff}.graph-key .key-sensor{border:1px solid #b0c8ff;border-radius:2px}.feature-item{border-top:1px solid #294957;padding:6px 0 10px}.feature-item .graph-light-picker select{max-width:100%}.sensor-legend{display:grid;gap:6px;margin-top:10px}.sensor-row{grid-template-columns:30px minmax(0,1fr) auto;min-height:36px;cursor:default;border:0}.sensor-row .map-index{width:28px;border-radius:4px;color:#b0c8ff}.sensor-row [data-state=active]{color:#ffb36e;font-weight:600}.sensor-row [data-state=normal]{color:#a4efdd}.sensor-row [data-state=unavailable]{color:#879bab}.panel .head .tag{white-space:normal;text-align:right}.config-zone .row span{overflow-wrap:anywhere}\n.graph-key .key-device{border:1px solid #cbe8ad;transform:rotate(45deg);width:10px!important}.control-row .map-index{color:#cbe8ad}.device-panel{margin-top:12px;max-width:100%}.device-arm{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}.device-room-picker{display:grid;grid-template-columns:1fr 1fr;gap:8px}.device-room-picker label{display:grid;gap:5px;color:var(--muted);font-size:12px;min-width:0}.device-controls{margin-top:12px;border:1px solid #34596b;border-radius:8px;padding:12px;background:#0c1f2c}.device-controls:focus{outline:2px solid #8ae3ea;outline-offset:3px}.climate-readings{display:grid;grid-template-columns:1fr 1fr;gap:8px}.climate-readings>div{padding:10px;background:#132c39;border:1px solid #315565;border-radius:6px;min-width:0}.climate-readings span{display:block;color:var(--muted);font-size:12px}.climate-readings strong{font-size:20px;color:#d1f7fa;overflow-wrap:anywhere}.device-target{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;border-bottom:1px solid #294856;padding:10px 0;gap:8px}.target-step{display:flex;gap:10px;align-items:center}.target-step button{min-width:44px;font-size:20px}.target-step strong{font-size:20px;color:var(--cyan);min-width:72px;text-align:center}.device-panel select{min-width:0}.control-row{grid-template-columns:28px minmax(0,1fr) auto}.device-controls .entity-id{overflow-wrap:anywhere}@container(max-width:480px){.device-room-picker{grid-template-columns:1fr}.climate-readings strong{font-size:17px}}\n/* Whole-device inspection */\n.graph-key .key-hardware{background:#28213f;border:1px solid #e3b6fa;border-radius:4px}.hardware-row .map-index{color:#e3b6fa;border-radius:5px;width:26px}.hardware-row{grid-template-columns:28px minmax(0,1fr) auto}.sensor-row{cursor:pointer;min-height:44px}.model canvas[data-map-canvas],.model canvas[data-map-stack]{cursor:pointer}.inspect-dialog{width:min(550px,calc(100% - 24px));max-height:88dvh;background:#102331}.inspect-dialog .dialog-head{position:sticky;top:0;background:#102331;z-index:1}.inspect-dialog .dialog-body{padding:14px 16px}.inspect-heading{display:grid;gap:4px;margin-bottom:12px}.inspect-heading h3{font-size:20px;color:#d0f7ff;overflow-wrap:anywhere}.inspect-stats{display:grid;gap:8px}.inspect-stat{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto);gap:8px;padding:12px;border:1px solid #335767;background:#0b1d29;border-radius:6px;align-items:center}.inspect-stat small{display:block;color:var(--muted);overflow-wrap:anywhere;margin-top:3px;font-size:11px}.inspect-stat b{overflow-wrap:anywhere}.inspect-stat>strong{color:#9deaf4;text-align:right;overflow-wrap:anywhere;max-width:160px}.inspect-stat>strong.unavailable{color:#879bab}.inspect-detail{grid-column:1/-1;display:flex;justify-content:space-between;gap:8px;color:var(--muted);font-size:12px}.inspect-actions{display:grid;gap:8px;margin-top:14px}.inspect-dialog button{min-height:44px}\n/* Real Home Assistant view stays in place during configuration and connection loss. */\n.live-room-config{position:relative}.live-room-config:has(>.cog)>b,.live-room-config:has(>.cog)>[data-map-summary]{padding-right:44px}.live-room-config:has(>.cog){min-height:48px}.live-room-config>.cog{right:5px;top:5px}.status.ha-online{color:var(--green)}.status.ha-online:before{background:var(--green)}\n/* Selected marker actions and feedback */\n.selected-marker{display:grid;gap:7px;border:1px solid #6dcedd;border-radius:7px;background:#12313e;padding:10px;overflow-wrap:anywhere}.selected-marker>strong{font-size:15px;color:#bdf7ff}.selected-marker .graph-tools{display:grid;grid-template-columns:1fr}.selected-marker .action{width:100%;min-height:44px}.selected-marker [data-act=layout-marker-unassign],.selected-marker [data-act=layout-marker-confirm-remove]{color:#ffb7be;border-color:#a76678}@media(max-width:760px){.selected-marker{grid-column:1/-1}.selected-marker .graph-tools{grid-template-columns:repeat(auto-fit,minmax(120px,1fr))}}\n\n/* Live navigation uses the original rail; on phones all eight tabs fit two rows. */\n.live-readings{margin-top:12px}.live-readings>.action{margin-top:10px}.live-frame .nav{align-self:stretch}@container(max-width:650px){.nav{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:3px}.nav button{min-width:0;justify-content:center}.nav button[aria-current=page]{border-color:var(--cyan)}}\n\n.inspect-visibility{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:0 0 12px}.inspect-visibility .action{min-height:44px;color:var(--cyan)}.sensor-visibility-list{display:grid;gap:6px;margin:12px 0}.sensor-visibility-row{display:grid;grid-template-columns:24px minmax(0,1fr) minmax(0,auto);gap:10px;align-items:center;padding:10px;border:1px solid #315061;background:#0b1c29;border-radius:6px;min-height:54px;cursor:pointer}.sensor-visibility-row input{width:19px;height:19px;accent-color:#65dce8}.sensor-visibility-row b,.sensor-visibility-row small{display:block;overflow-wrap:anywhere}.sensor-visibility-row small{font-size:11px;color:var(--muted)}.sensor-visibility-row>.caption{max-width:110px;text-align:right;overflow-wrap:anywhere}\n\n.inspect-control-row{display:grid;gap:8px;border:1px solid #315061;padding:10px;border-radius:6px}.inspect-control-row .action{min-height:44px}.rgb-presets{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin:8px 0}.rgb-presets .action{border-bottom:3px solid var(--rgb);min-height:42px;padding:5px 2px;font-size:12px}\n\n.rgb-inline{display:grid;grid-template-columns:44px minmax(0,1fr);gap:6px 9px;align-items:center;margin:8px 0}.rgb-preview{grid-row:span 3;width:44px;height:72px;border:1px solid #72919e;border-radius:6px}.rgb-inline label{display:grid;grid-template-columns:42px minmax(0,1fr);align-items:center;text-transform:capitalize;font-size:11px}.rgb-inline input{width:100%;min-width:0;accent-color:var(--cyan)}.bridge-panels{display:grid;gap:12px}.bridge-panels>.panel{margin-top:0}.top-tools>[data-act=mobile-arrange]{display:block}.mobile-order-row{display:grid;grid-template-columns:minmax(0,1fr) 44px 44px;align-items:center;gap:5px;padding:4px 0;border-bottom:1px solid #315061}.mobile-arrange-dialog h3{margin-top:14px}.mobile-order-row .action{min-height:44px}\n@container(max-width:850px){.top-tools>[data-act=mobile-arrange]{display:block}.nav button{order:var(--mobile-order,0)}.bridge-panels{display:flex;flex-direction:column}.bridge-panels>.live-map-grid{display:contents}.bridge-panels .floor-plan-panel{order:var(--mobile-map,1)}.bridge-panels .live-lights{order:var(--mobile-lighting,0)}.bridge-panels>.device-panel{order:var(--mobile-devices,2)}.bridge-panels>.entity-monitor{order:var(--mobile-monitor,3)}}\n\n.device-power-toggle{min-height:48px;border-color:var(--cyan);font-weight:700}.device-power-toggle[aria-pressed=true]{background:#13434a;color:#83fff1}.device-power-toggle span{font-size:24px;vertical-align:middle}.inspect-device-controls{border:1px solid #315061;border-radius:8px;padding:12px;display:grid;gap:8px}.graph-light-picker input[type=search]{width:100%;min-width:0;padding:9px;background:#0b1b28;color:inherit;border:1px solid #315061;border-radius:5px}.inspect-actions{margin:10px 0}.device-list>[data-act=live-all][aria-pressed=true]{border-color:var(--cyan);color:var(--cyan)}\n/* User-selectable navigation location, retaining the responsive default. */\n.nav-position-picker{display:grid;grid-template-columns:repeat(auto-fit,minmax(80px,1fr));gap:6px;margin:8px 0 16px}.nav-position-picker .action[aria-pressed=true]{border-color:var(--cyan);color:var(--cyan);background:#17424c}\n.frame[data-nav-position=left],.frame[data-nav-position=right]{display:grid;grid-template-columns:155px minmax(0,1fr);grid-template-areas:\"nav main\"}.frame[data-nav-position=right]{grid-template-columns:minmax(0,1fr) 155px;grid-template-areas:\"main nav\"}.frame[data-nav-position=left]>.nav,.frame[data-nav-position=right]>.nav{grid-area:nav;position:static;flex-direction:column;flex-wrap:nowrap;justify-content:flex-start;border-top:0;border-right:1px solid var(--edge)}.frame[data-nav-position=right]>.nav{border-right:0;border-left:1px solid var(--edge)}.frame[data-nav-position=left]>.nav button,.frame[data-nav-position=right]>.nav button{flex:0 0 auto}.frame[data-nav-position=left]>main,.frame[data-nav-position=right]>main{grid-area:main}\n.frame[data-nav-position=top],.frame[data-nav-position=bottom]{display:flex;flex-direction:column}.frame[data-nav-position=top]>.nav,.frame[data-nav-position=bottom]>.nav{position:static;flex-direction:row;flex-wrap:wrap;justify-content:space-between;border:0;border-bottom:1px solid var(--edge);padding:6px}.frame[data-nav-position=top]>.nav{order:-1}.frame[data-nav-position=bottom]>.nav{order:2;border-bottom:0;border-top:1px solid var(--edge)}.frame[data-nav-position=top]>.nav button,.frame[data-nav-position=bottom]>.nav button{flex:1;justify-content:center;min-width:48px}\n@container(max-width:850px){.frame[data-nav-position=left]{grid-template-columns:60px minmax(0,1fr)}.frame[data-nav-position=right]{grid-template-columns:minmax(0,1fr) 60px}}\n/* Identical visual symbols in floorplan legend and the picker. */\n.map-light-row{grid-template-columns:32px minmax(0,1fr) auto}.map-icon{display:inline-flex;flex-direction:column;align-items:center;justify-content:center;min-width:28px;color:var(--cyan);gap:0}.map-icon svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round}.map-icon small{font-size:9px;line-height:1;color:var(--muted)}.control-row .map-icon{color:#cbe8ad}.hardware-row .map-icon{color:#e3b6fa}.sensor-row .map-icon{color:#b0c8ff}\n.placement-field{display:grid;grid-template-columns:minmax(0,1fr) 42px;align-items:stretch}.placement-field input[type=search]{min-height:44px;border-radius:6px 0 0 6px;font-size:16px}.placement-field .action{min-height:44px;padding:4px;border-radius:0 6px 6px 0;font-size:20px}.placement-options{max-height:240px;overflow:auto;overscroll-behavior:contain;border:1px solid #426679;border-radius:6px;background:#0b1b28;padding:5px}.placement-options[hidden],.placement-options [hidden]{display:none!important}.placement-group>span{display:block;padding:5px 8px;color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.7px}.placement-group button{display:flex;align-items:center;gap:8px;width:100%;min-height:44px;text-align:left;background:transparent;border:1px solid transparent;border-radius:4px;padding:6px;overflow-wrap:anywhere}.placement-group button[aria-selected=true],.placement-group button.keyboard-active,.placement-group button:hover{border-color:var(--cyan);background:#153744}.placement-options p{padding:8px}\n.target-deck{display:grid;justify-items:center;gap:10px;background:radial-gradient(ellipse at 50% 40%,#173e4a,#0d202e 74%);border:1px solid #34596b;border-radius:10px;padding:12px;margin:9px 0}.target-label{font-size:12px;color:var(--muted);letter-spacing:.6px;text-transform:uppercase}.target-deck .target-step{width:100%;justify-content:center;gap:12px}.target-deck .target-step button{min-width:46px;min-height:46px;font-size:24px;border-color:#548398}.setpoint-dial{display:grid;place-content:center;text-align:center;border:3px solid #3d7786;border-top-color:var(--cyan);border-right-color:#60d4d9;border-radius:50%;width:112px;height:112px;box-shadow:0 0 16px #61e6ef22,inset 0 0 15px #61e6ef12;min-width:0}.setpoint-dial strong{font-size:25px;font-variant-numeric:tabular-nums;min-width:0}.target-bounds{display:flex;justify-content:space-between;width:100%;font-size:11px;color:var(--muted)}.choice-section{margin:10px 0;display:grid;gap:5px}.climate-choice-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(75px,1fr));gap:6px}.climate-choice-grid .action{min-height:46px;padding:7px 4px;text-transform:capitalize;overflow-wrap:anywhere}.climate-choice-grid .action[aria-pressed=true]{border-color:var(--cyan);background:#16444d;color:#c3fbff;box-shadow:inset 0 -2px var(--cyan)}.climate-readings strong{text-transform:capitalize}\n@container(max-width:420px){.frame[data-nav-position=left] main,.frame[data-nav-position=right] main{padding:6px}.frame[data-nav-position=left] .top,.frame[data-nav-position=right] .top{flex-wrap:wrap}.setpoint-dial{width:94px;height:94px}.target-deck .target-step{gap:6px}.target-deck .target-step button{min-width:42px}.setpoint-dial strong{font-size:21px}}\n\n.device-title{display:flex;align-items:center;gap:7px;min-width:0}.device-title h3{overflow-wrap:anywhere}.frame[data-nav-position=left] .device-title,.frame[data-nav-position=right] .device-title{flex-wrap:wrap}.placement-options{box-shadow:0 10px 20px #0004}.placement-combo .placement-field:focus-within{outline:1px solid var(--cyan);border-radius:6px}\n/* Personalisation: independent desktop and compact layouts. */\n.settings-dialog{width:min(640px,calc(100% - 24px))}.settings-section{border:1px solid #315061;border-radius:8px;background:#0d202d;padding:10px;margin:10px 0}.settings-section summary{cursor:pointer;font-size:15px;font-weight:600;color:#c4f4f8;min-height:36px;padding:6px 2px}.settings-section h3{font-size:13px;color:#bad8e4;margin:12px 0 5px}.settings-section>.action{margin:4px 3px 4px 0}.settings-section .action[aria-pressed=true],.appearance-icons .action[aria-pressed=true]{border-color:var(--cyan);color:var(--cyan);background:#16414b}.settings-order-row{grid-template-columns:minmax(0,1fr) 76px 44px 44px}.settings-order-row .action{padding:5px;font-size:12px}.desktop-panel-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(125px,1.2fr) 90px;gap:5px;align-items:center;border-bottom:1px solid #315061;padding:3px 0}.desktop-panel-row .controlrow{gap:3px;margin:3px 0}.desktop-panel-row .action{padding:5px;font-size:11px}.appearance-preview{display:flex;align-items:center;gap:12px;background:#142e3b;padding:12px;border:1px solid #3c6072;border-radius:7px;margin:10px 0}.appearance-preview .map-icon svg{width:40px;height:40px}.appearance-preview strong,.appearance-preview .caption{display:block;overflow-wrap:anywhere}.appearance-icons{display:grid;grid-template-columns:repeat(auto-fit,minmax(76px,1fr));gap:6px;margin:8px 0 12px}.appearance-icon-choice{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:8px 4px;border:1px solid #34596b;border-radius:6px;background:#102b38;min-height:70px;color:#c1e4ee;font-size:11px}.appearance-icon-choice svg{width:26px;height:26px;stroke:var(--cyan);fill:none;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}.appearance-icon-choice[aria-pressed=true]{border-color:var(--cyan);box-shadow:0 0 8px #61e6ef45;background:#17434d}.appearance-icons>.action{font-size:12px;padding:5px}.config-label input[type=text]{display:block;margin-top:5px}\n.bridge-panels>.live-map-grid{display:contents}.bridge-panels .floor-plan-panel{order:var(--mobile-map,1)}.bridge-panels .live-lights{order:var(--mobile-lighting,0)}\n@container(min-width:851px){.bridge-panels{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}.bridge-panels .floor-plan-panel{order:var(--desktop-map,0)!important;grid-column:span var(--span-map,1)}.bridge-panels .live-lights{order:var(--desktop-lighting,1)!important;grid-column:span var(--span-lighting,1)}.bridge-panels>.device-panel{order:var(--desktop-devices,2);grid-column:span var(--span-devices,2)}.bridge-panels>.entity-monitor{order:var(--desktop-monitor,3);grid-column:span var(--span-monitor,2)}.bridge-panels .model canvas:not([data-map-stack]){height:var(--desktop-map-height,252px)}}\n.nav button{order:var(--mobile-order,0)}\n@container(max-width:850px){.frame[data-nav-density=icons] .nav-label{display:none}.frame[data-nav-density=icons] .nav .symbol{font-size:22px}.frame[data-nav-density=icons] .nav button{min-height:44px;min-width:44px}.app[data-nav-sticky=true]{overflow:clip}.app[data-nav-sticky=true] .frame[data-nav-position=top]>.nav{position:sticky;top:0;z-index:5}.app[data-nav-sticky=true] .frame[data-nav-position=bottom]>.nav{position:sticky;bottom:0;z-index:5}.app[data-nav-sticky=true] .frame[data-nav-position=left]>.nav,.app[data-nav-sticky=true] .frame[data-nav-position=right]>.nav{position:sticky;top:0;align-self:start;max-height:100dvh;overflow:auto;z-index:5}}\n@container(max-width:650px){.app[data-nav-sticky=true] .frame[data-nav-position=auto]>.nav{position:sticky;bottom:0;z-index:5}.nav{flex-wrap:nowrap!important;overflow-x:auto;justify-content:flex-start}.nav button{flex:1 0 44px!important}.frame[data-nav-position=left]>.nav,.frame[data-nav-position=right]>.nav{flex-wrap:nowrap;overflow-x:hidden}.frame[data-nav-position=left]>.nav button,.frame[data-nav-position=right]>.nav button{flex:0 0 auto!important}.desktop-panel-row{grid-template-columns:minmax(0,1fr) 1fr 70px}.settings-order-row{grid-template-columns:minmax(0,1fr) 68px 39px 39px}.settings-dialog .dialog-actions{justify-content:space-between}}\n\n.light-tile-title{display:flex!important;align-items:center;gap:5px}.light-tile-title .map-icon{flex-shrink:0;min-width:22px}.light-tile-title .map-icon svg{width:19px;height:19px}\n/* Alpha 23: settings shortcuts, explicit desktop visibility and centred thermal controls. */\n.desktop-panel-row{grid-template-columns:minmax(0,1fr) 76px minmax(125px,1.2fr) 90px}\n@container(max-width:650px){.desktop-panel-row{grid-template-columns:minmax(0,1fr) 76px 90px}.desktop-panel-row>.controlrow:nth-child(3){grid-column:1/3;grid-row:2}.desktop-panel-row>.controlrow:last-child{grid-column:3;grid-row:1/3}}\n.device-config-actions{display:flex;justify-content:flex-end;margin:5px 0 12px}\n.target-deck{--thermal:#61e6ef;--thermal-bg:#173e4a;--thermal-edge:#34596b;box-sizing:border-box;width:min(100%,420px);margin:12px auto;background:radial-gradient(ellipse at 50% 40%,var(--thermal-bg),#0d202e 80%);border-color:var(--thermal-edge)}\n.target-deck[data-thermal-mode=cool]{--thermal:#83d9ff;--thermal-bg:#123956;--thermal-edge:#3679a0}\n.target-deck[data-thermal-mode=heat]{--thermal:#ffb16e;--thermal-bg:#4e2b22;--thermal-edge:#925735}\n.target-deck[data-thermal-mode=heat_cool],.target-deck[data-thermal-mode=auto]{--thermal:#89efba;--thermal-bg:#193e38;--thermal-edge:#43836c}\n.target-deck[data-thermal-mode=dry],.target-deck[data-thermal-mode=humidity]{--thermal:#d2a6ff;--thermal-bg:#35294e;--thermal-edge:#78569c}\n.target-deck[data-thermal-mode=fan_only]{--thermal:#8ae8db;--thermal-bg:#193e42;--thermal-edge:#4d8988}\n.target-deck[data-thermal-mode=off],.target-deck[data-thermal-mode=unavailable]{--thermal:#9eafbd;--thermal-bg:#24303a;--thermal-edge:#485b6b}\n.target-deck .target-step{display:grid;grid-template-columns:minmax(42px,1fr) auto minmax(42px,1fr);align-items:center;justify-items:center;gap:8px;width:100%}\n.target-deck .target-step>button{width:46px;height:46px;border-color:var(--thermal-edge)}\n.target-deck .setpoint-dial{border-color:var(--thermal-edge);border-top-color:var(--thermal);border-right-color:var(--thermal);color:var(--thermal);box-shadow:0 0 14px color-mix(in srgb,var(--thermal) 20%,transparent);box-sizing:border-box}\n.target-deck .target-label{color:var(--thermal);text-align:center}\n.target-deck input[type=range]{accent-color:var(--thermal);width:100%}\n.target-inactive p{margin:0;text-align:center;color:var(--muted)}\n.target-deck{grid-template-columns:minmax(0,1fr);justify-content:stretch;align-content:start}\n.target-deck .target-step{box-sizing:border-box;min-width:0;justify-self:stretch;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr)}\n.target-deck .setpoint-dial strong{color:var(--thermal)}\n\n/* Direct Bridge panel arrangement. Drag only from the handle, not a device or floor-plan control. */\n.bridge-edit-banner{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;border:1px solid #477785;background:#112b39;border-radius:8px;padding:10px 12px;margin:8px 0 12px}\n.bridge-edit-banner>div{display:grid;gap:3px;min-width:0}.bridge-edit-banner strong{color:var(--cyan)}.bridge-edit-banner [data-panel-drag-status]{font-size:13px}\n.bridge-edit-tools{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;margin:0 0 10px;padding:4px 0 8px;border-bottom:1px dashed #477785}\n.bridge-drag-handle{display:flex;align-items:center;gap:8px;min-height:44px;min-width:0;flex:1 1 140px;text-align:left;padding:7px 9px;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;background:#142f3c;color:var(--cyan);border:1px solid #477785;border-radius:7px;font:inherit;font-weight:600}\n.bridge-drag-handle>span:first-child{font-size:25px;line-height:1}.bridge-drag-handle:active{cursor:grabbing}.bridge-drag-handle:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}\n.bridge-edit-actions{display:flex;gap:4px;align-items:center;flex-wrap:wrap}.bridge-edit-actions .action{min-width:44px;min-height:44px;padding:6px;font-size:12px}\n.bridge-panels [data-bridge-panel]{position:relative;min-width:0}\n.bridge-panels [data-drag-source=true]{opacity:.58;outline:2px dashed var(--cyan);outline-offset:-2px}\n.bridge-panels[data-arranging=true]{cursor:grabbing;user-select:none;-webkit-user-select:none}\n.bridge-panels [data-drop-side]::after{content:\"\";position:absolute;z-index:8;background:var(--cyan);box-shadow:0 0 12px var(--cyan);border-radius:6px;pointer-events:none}\n.bridge-panels [data-drop-axis=vertical][data-drop-side=before]::after{left:0;right:0;top:-7px;height:4px}\n.bridge-panels [data-drop-axis=vertical][data-drop-side=after]::after{left:0;right:0;bottom:-7px;height:4px}\n.bridge-panels [data-drop-axis=horizontal][data-drop-side=before]::after{top:0;bottom:0;left:-7px;width:4px}\n.bridge-panels [data-drop-axis=horizontal][data-drop-side=after]::after{top:0;bottom:0;right:-7px;width:4px}\n@container(max-width:850px){.bridge-edit-actions .bridge-width{display:none}}\n\n/* Alpha 24 responsive desktop geometry: explicit grid spans and non-clipping heights. */\n.bridge-grid-choices{min-width:0}.bridge-grid-choices .controlrow{margin:4px 0}.bridge-grid-choices .action[aria-pressed=true]{border-color:var(--cyan);color:var(--cyan);background:#16434b}\n.bridge-resize-handle{display:flex;align-items:center;gap:5px;min-height:44px;padding:6px 9px;touch-action:none;cursor:nwse-resize;user-select:none;-webkit-user-select:none;background:#142f3c;color:var(--cyan);border:1px solid #477785;border-radius:6px;font:inherit;font-size:12px;white-space:nowrap}\n.bridge-resize-handle>span{font-size:19px;line-height:1}.bridge-resize-handle:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}\n.bridge-panels [data-resizing=true]{outline:2px solid var(--cyan);outline-offset:-2px;box-shadow:0 0 12px #61e6ef35}\n.bridge-panels [data-bridge-panel]{box-sizing:border-box;overflow-wrap:anywhere}\n@container(min-width:851px){\n .bridge-panels{grid-template-columns:repeat(var(--bridge-columns,2),minmax(0,1fr))}\n .bridge-panels .live-lights{min-height:var(--height-lighting,0px)}\n .bridge-panels>.device-panel{min-height:var(--height-devices,0px)}\n .bridge-panels>.entity-monitor{min-height:var(--height-monitor,0px)}\n .bridge-panels .model canvas:not([data-map-stack]){height:var(--desktop-map-height,252px)}\n .bridge-panels[data-grid-columns=\"3\"] [data-panel-span=\"1\"] .rooms,.bridge-panels[data-grid-columns=\"4\"] [data-panel-span=\"1\"] .rooms{grid-template-columns:repeat(2,minmax(0,1fr))}\n .bridge-panels[data-grid-columns=\"3\"] [data-panel-span=\"1\"] .device-room-picker,.bridge-panels[data-grid-columns=\"4\"] [data-panel-span=\"1\"] .device-room-picker{grid-template-columns:1fr}\n .bridge-panels [data-panel-span=\"1\"] .controlrow,.bridge-panels [data-panel-span=\"1\"] .map-controls,.bridge-panels [data-panel-span=\"1\"] .lighthead{flex-wrap:wrap}\n .bridge-panels [data-panel-span=\"1\"] .device-list{grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr))}\n}\n@container(max-width:850px){.bridge-resize-handle{display:none}}\n\n/* Lifted panel feedback: non-interactive, composited transform; no duplicated live controls. */\n.bridge-panels [data-drag-source=true]{opacity:.32;transition:opacity 130ms ease;outline:2px dashed var(--cyan)}\n.bridge-panels [data-drop-side]::after{animation:bridge-drop-in 100ms ease-out}\n@keyframes bridge-drop-in{from{opacity:.45}to{opacity:1}}\n.bridge-drag-ghost{position:fixed;left:0;top:0;z-index:1000;pointer-events:none;display:flex;align-items:center;gap:10px;width:220px;max-width:calc(100vw - 12px);min-height:58px;background:linear-gradient(145deg,#193e4a,#10232f);border:1px solid var(--cyan);border-radius:9px;padding:10px 12px;color:var(--white);box-shadow:0 12px 28px #0008,0 0 15px #61e6ef30;will-change:transform;contain:layout paint;user-select:none;-webkit-user-select:none}\n.bridge-drag-ghost strong,.bridge-drag-ghost small{display:block;line-height:1.35}.bridge-drag-ghost small{font-size:11px;color:#b6dce5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bridge-drag-ghost>span:last-child{min-width:0;flex:1}\n.bridge-ghost-grip{font-size:26px;color:var(--cyan)}\n\n/* Versioned layout profiles: preview uses a real width-constrained dashboard,\n   not a scaled screenshot; inner container queries also adapt to the preview. */\n.app{container-type:inline-size}\n.app[data-preview=phone]{max-width:390px;margin-inline:auto}\n.app[data-preview=tablet]{max-width:820px;margin-inline:auto}\n.bridge-panels{display:grid;grid-template-columns:repeat(var(--bridge-columns,1),minmax(0,1fr));align-items:start;gap:12px}\n.bridge-panels>.live-map-grid{display:contents}\n.bridge-panels[data-layout-profile=tablet] .floor-plan-panel,.bridge-panels[data-layout-profile=desktop] .floor-plan-panel{order:var(--desktop-map,0)!important;grid-column:span var(--span-map,1)}\n.bridge-panels[data-layout-profile=tablet] .live-lights,.bridge-panels[data-layout-profile=desktop] .live-lights{order:var(--desktop-lighting,1)!important;grid-column:span var(--span-lighting,1)}\n.bridge-panels[data-layout-profile=tablet]>.device-panel,.bridge-panels[data-layout-profile=desktop]>.device-panel{order:var(--desktop-devices,2)!important;grid-column:span var(--span-devices,2)}\n.bridge-panels[data-layout-profile=tablet]>.entity-monitor,.bridge-panels[data-layout-profile=desktop]>.entity-monitor{order:var(--desktop-monitor,3)!important;grid-column:span var(--span-monitor,2)}\n.bridge-panels[data-layout-profile=phone]{display:flex;flex-direction:column;align-items:stretch}\n.bridge-panels[data-layout-profile=phone] .floor-plan-panel{order:var(--mobile-map,1)!important}\n.bridge-panels[data-layout-profile=phone] .live-lights{order:var(--mobile-lighting,0)!important}\n.bridge-panels[data-layout-profile=phone]>.device-panel{order:var(--mobile-devices,2)!important}\n.bridge-panels[data-layout-profile=phone]>.entity-monitor{order:var(--mobile-monitor,3)!important}\n.bridge-panels .model canvas:not([data-map-stack]){height:var(--desktop-map-height,252px)}\n.bridge-panels .live-lights{min-height:var(--height-lighting,0px)}\n.bridge-panels>.device-panel{min-height:var(--height-devices,0px)}\n.bridge-panels>.entity-monitor{min-height:var(--height-monitor,0px)}\n.bridge-panels[data-layout-profile=tablet] .bridge-resize-handle,.bridge-panels[data-layout-profile=desktop] .bridge-resize-handle{display:flex}\n.bridge-panels[data-layout-profile=tablet] .bridge-width,.bridge-panels[data-layout-profile=desktop] .bridge-width{display:block}\n.bridge-panels[data-layout-profile=phone] .bridge-resize-handle,.bridge-panels[data-layout-profile=phone] .bridge-width{display:none}\n.bridge-panels[data-layout-profile=tablet][data-grid-columns=\"2\"] [data-panel-span=\"1\"] .rooms{grid-template-columns:repeat(2,minmax(0,1fr))}\n.bridge-panels[data-layout-profile=tablet][data-grid-columns=\"2\"] [data-panel-span=\"1\"] .device-room-picker{grid-template-columns:1fr}\n.frame[data-nav-density=icons] .nav-label{display:none}\n.frame[data-nav-density=icons] .nav .symbol{font-size:22px}\n.app[data-control-density=compact] .panel{padding:9px}\n.app[data-control-density=compact] .row{padding-block:6px}\n.app[data-control-density=compact] .controlrow{gap:4px;margin-block:5px}\n.app[data-control-density=compact] .rooms{gap:4px}\n.layout-preview-tools,.layout-history-tools{min-width:0;max-width:100%}\n.layout-preview-tools .controlrow,.layout-history-tools{display:flex;gap:5px;flex-wrap:wrap}\n.layout-preview-tools .action[aria-pressed=true]{border-color:var(--cyan);color:var(--cyan);background:#16434b}\n.layout-reset-confirm{width:100%;display:flex!important;gap:7px;flex-wrap:wrap;align-items:center;border-top:1px solid #477785;padding-top:8px;color:var(--amber)}\n.layout-reset-confirm span{flex:1 1 210px}\n";
/* NEXUS dashboard: Home Assistant is always live; standalone preview simulates. */
(() => {
const C=NexusCore;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nav=[['overview','⌂','Bridge'],['habitat','◇','Rooms'],['lighting','☼','Lights'],['climate','♨','Climate'],['energy','ϟ','Power'],['security','⬡','Security'],['systems','▤','Systems'],['assistant','✧','AI']];
const mobilePanels=[['lighting','Lighting'],['map','Floor plan'],['devices','Devices'],['monitor','Entity monitor']];
const titles={overview:'Command bridge',habitat:'Habitat control',lighting:'Lighting systems',climate:'Climate control',energy:'Power network',security:'Perimeter surveillance',systems:'System telemetry',assistant:'NEXUS assistant'};
const deviceIcons={
 light:['Light','M9 18h6M10 22h4M8 15a7 7 0 1 1 8 0l-1 3H9z'],
 plug:['Smart plug','M8 3v6m8-6v6M6 9h12v3a6 6 0 0 1-12 0zM12 18v4'],
 switch:['Switch','M4 8h16v8H4zM8 8v8m4-11v3'],
 ac:['Air conditioner','M3 3h18v8H3zM6 8h12M7 14v5m5-5v8m5-8v5'],
 thermostat:['Temperature','M10 4a2 2 0 0 1 4 0v10a5 5 0 1 1-4 0zM12 8v9'],
 dehumidifier:['Dehumidifier','M3 3h18v18H3zM6 7h12M12 10l-4 5a4 4 0 1 0 8 0z'],
 humidifier:['Humidifier','M4 14h16v7H4zM8 10q-2-3 0-6m4 6q-2-3 0-6m4 6q-2-3 0-6'],
 humidity:['Humidity','M12 3l-6 8a6 6 0 1 0 12 0z'],
 contact:['Door or window','M3 3h18v18H3zM12 3v18M7 12h2'],
 motion:['Motion','M12 11a2 2 0 1 0 0 4a2 2 0 0 0 0-4M7 8a7 7 0 0 0 0 10m10-10a7 7 0 0 1 0 10M3 4a12 12 0 0 0 0 18m18-18a12 12 0 0 1 0 18'],
 power:['Power','M13 2L5 14h7l-1 8 8-12h-7z'],
 battery:['Battery','M3 6h16v12H3zM19 10h3v4h-3M6 9v6m4-6v6'],
 smoke:['Smoke sensor','M4 14h16v5H4zM8 11q-3-3 0-6m4 6q-3-3 0-6m4 6q-3-3 0-6'],
 sensor:['Sensor','M12 3l9 9-9 9-9-9zM12 9v6m-3-3h6'],
 hub:['Device hub','M4 4h16v16H4zM8 8h8v8H8zM1 8h3m-3 8h3m16-8h3m-3 8h3'],
 fan:['Fan','M12 10a2 2 0 1 0 0 4a2 2 0 0 0 0-4M12 10c-9-1-9-10-4-8 3 1 4 5 4 8m2 2c1-9 10-9 8-4-1 3-5 4-8 4m-2 2c9 1 9 10 4 8-3-1-4-5-4-8m-2-2c-1 9-10 9-8 4 1-3 5-4 8-4'],
 server:['Server','M3 3h18v8H3zM3 13h18v8H3zM7 7h1m-1 10h1M12 7h5m-5 10h5'],
 camera:['Camera','M3 6h13v12H3zM16 10l5-3v10l-5-3z'],
 curtain:['Curtains','M2 3h20M4 3v18l8-5 8 5V3M12 3v13'],
 speaker:['Speaker','M4 3h16v18H4zM12 6a1 1 0 1 0 0 2a1 1 0 0 0 0-2M12 11a4 4 0 1 0 0 8a4 4 0 0 0 0-8'],
 lock:['Lock','M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3M12 14v3'],
 led:['LED strip','M3 7h18v10H3zM7 10v4m5-4v4m5-4v4'],
 outlet:['Wall socket','M3 3h18v18H3zM8 7v4m8-4v4m-4 3v3']
};
const layoutProfileNames={desktop:'Desktop',tablet:'Tablet',phone:'Phone'};
const navPositions=['auto','top','bottom','left','right'];
class NexusDashboard extends HTMLElement{
 constructor(){super();this.attachShadow({mode:'open'});this.s=C.initialState();this.mobileOrder=null;this.mobileArrange=null;this.panelDrag=null;this.panelUndo=null;this.layoutProfiles=null;this.activeLayoutProfile=null;this.layoutPreview='auto';this.layoutHistory={};this.resetLayoutConfirm=false;this.config=NexusConfig.normalize({});this.mapLevel='all';this.mapMode='3d';this.mapStack=false;this._hass=null;this._haContext=false;this.deviceZone=null;this.deviceId=null;this.deviceMessage='';this.hardwareRegistry=null;this.registryError='';this.registryRequest=null;this.inspection=null;this.pending=false;this.powerPending=false;this.editing=false;this.configDialog=null;this.configBusy=false;this.configStatus='';this.liveZone=C.roomNames[0];this.liveId=null;this.liveAll=false;this.liveDraft={};this.liveMessage='';this.adjustQueue=new Map();this.adjustTimer=null;this.adjustEpoch=0;this.adjustLast=0;this.lastColorInput=null;this.colorSelection=null;this.phase=0;this._connected=false;this._click=this.click.bind(this);this._input=this.input.bind(this);this._submit=this.submit.bind(this);this._change=this.change.bind(this);this._blur=this.blurLive.bind(this);this._placementKey=this.placementKey.bind(this);this._panelDown=this.panelPointerDown.bind(this);this._panelMove=this.panelPointerMove.bind(this);this._panelEnd=this.panelPointerEnd.bind(this);this._panelKey=this.panelKey.bind(this);}
 setConfig(c){if(c?.type==='custom:nexus-dashboard')this._haContext=true;this.clearAdjustments();this.liveAll=false;this.config=NexusConfig.normalize(c);this.inspection=null;this.syncLayout();if(this.mobileOrder)this.applyProfileMap(this.mobileOrder);if(this._connected)this.ensureHardware();if(!this.configBusy){this.configDialog=null;this.configStatus='';}if(this._connected)this.render();}
 get isLive(){return this._haContext}
 ready(){return Boolean(this._hass?.states&&this._hass.connected!==false)}
 canControl(){return this.isLive&&this._connected&&this.ready()&&!this.editing&&!this.configDialog&&!this.inspection&&!this.mobileArrange&&typeof this._hass.callService==='function'}
 set hass(h){
  const wasLive=this.isLive,wasReady=this.ready(),wasEditable=this.canEdit(),wasCallable=typeof this._hass?.callService==='function',userChanged=this._hass?.user?.id!==h?.user?.id;
  this._haContext=true;
  if(userChanged){if(this.configDialog&&!this.configBusy){this.configDialog=null;this.editing=false}this.hardwareRegistry=null;this.registryRequest=null;this.registryError='';this.inspection=null;this.clearAdjustments()}
  this._hass=h;const ready=this.ready();
  if(!ready){this.clearAdjustments();this.liveMessage='';this.deviceMessage=''}
  if(!wasReady&&ready)this.registryError='';
  if(!this._connected)return;
  this.ensureHardware();
  if((this.configDialog?.kind==='hardware'||this.configDialog?.returnInspection)&&!this.canEdit()&&!this.configBusy){this.closeConfig();return}
  if(this.editing&&!this.canEdit()&&!this.configBusy){this.editing=false;this.configDialog=null;this.render();return}
  const sig=this.liveSignature(),changed=sig!==this.liveSignatureLast;this.liveSignatureLast=sig;
  if(!this.configDialog&&(!wasLive||wasReady!==ready||wasEditable!==this.canEdit()||wasCallable!==(typeof h?.callService==='function')||userChanged)){this.render();return}
  if(!this.configDialog&&changed)this.patchLive();else if(!this.configDialog)this.patchInspection();
  this.live();
 }
 static getConfigElement(){return document.createElement('nexus-dashboard-editor')}
 static getStubConfig(){return {lights:{}}}
 getCardSize(){return 12}
 connectedCallback(){if(this._connected)return;this._connected=true;this.loadMobileOrder();this.ensureHardware();this.shadowRoot.addEventListener('click',this._click);this.shadowRoot.addEventListener('keydown',this._placementKey);this.shadowRoot.addEventListener('pointerdown',this._panelDown);this.shadowRoot.addEventListener('pointermove',this._panelMove);for(const event of ['pointerup','pointercancel','lostpointercapture'])this.shadowRoot.addEventListener(event,this._panelEnd);this.shadowRoot.addEventListener('keydown',this._panelKey);this.shadowRoot.addEventListener('input',this._input);this.shadowRoot.addEventListener('change',this._change);this.shadowRoot.addEventListener('focusout',this._blur);this.shadowRoot.addEventListener('submit',this._submit);this.observer=new ResizeObserver(()=>this.onBridgeResize());this.observer.observe(this);this.timer=setInterval(()=>{this.phase++;if(!matchMedia('(prefers-reduced-motion: reduce)').matches)this.paintStrip();this.clock()},100);this.render();}
 disconnectedCallback(){this.cancelPanelDrag();this.panelUndo=null;this._connected=false;this.mobileArrange=null;this.inspection=null;this.hardwareRegistry=null;this.registryRequest=null;this.editing=false;this.configDialog=null;this.clearAdjustments();clearInterval(this.timer);this.observer?.disconnect();this.shadowRoot.removeEventListener('click',this._click);this.shadowRoot.removeEventListener('keydown',this._placementKey);this.shadowRoot.removeEventListener('pointerdown',this._panelDown);this.shadowRoot.removeEventListener('pointermove',this._panelMove);for(const event of ['pointerup','pointercancel','lostpointercapture'])this.shadowRoot.removeEventListener(event,this._panelEnd);this.shadowRoot.removeEventListener('keydown',this._panelKey);this.shadowRoot.removeEventListener('input',this._input);this.shadowRoot.removeEventListener('change',this._change);this.shadowRoot.removeEventListener('focusout',this._blur);this.shadowRoot.removeEventListener('submit',this._submit);}
 syncLayout(){C.syncRooms(this.s,this.config);if(!this.zones().includes(this.liveZone)||!NexusLive.ids(this.config,this.liveZone).length){this.liveZone=this.zones().find(z=>NexusLive.ids(this.config,z).length)??this.zones()[0];this.liveId=null}if(!NexusLive.ids(this.config,this.liveZone).includes(this.liveId))this.liveId=NexusLive.ids(this.config,this.liveZone)[0]??null;if(!this.config.layout.levels.some(l=>l.id===this.mapLevel))this.mapLevel='all';if(!this.controlIds(this.deviceZone).includes(this.deviceId)){this.deviceZone=this.zones().find(z=>this.controlIds(z).length)??null;this.deviceId=this.controlIds(this.deviceZone)[0]??null}}
 zones(){return C.zones(this.config)}
 roomName(id,withLevel=false){const r=this.config.layout.rooms.find(r=>r.id===id);return r?(r.name+(withLevel&&this.config.layout.levels.length>1?' · '+this.config.layout.levels.find(l=>l.id===r.level).name:'')):String(id??'')}
 q(s){return this.shadowRoot.querySelector(s)}
 all(s){return [...this.shadowRoot.querySelectorAll(s)]}
 btn(a,label,extra=''){return '<button class="action" data-act="'+esc(a)+'" '+extra+'>'+esc(label)+'</button>'}
 head(a,b=''){return '<div class="head"><h2>'+esc(a)+'</h2><span class="tag">'+esc(b)+'</span></div>'}
 panel(content,cls=''){return '<section class="panel '+cls+'">'+content+'</section>'}
 bar(n){return '<div class="bar"><span style="--v:'+n+'%"></span></div>'}
 kpi(label,value,unit,note,go){return '<button class="kpi" data-act="page" data-value="'+go+'"><span>'+label+'</span><strong>'+value+'<em>'+unit+'</em></strong><span>'+note+'</span></button>'}
 rooms(ids=this.zones()){return '<div class="rooms">'+ids.map(n=>{let r=this.s.rooms[n];return '<div class="room-wrap"><button class="room" data-act="room" data-value="'+esc(n)+'" data-on="'+r.on+'" aria-pressed="'+(this.s.selected===n)+'"><b>'+esc(this.roomName(n,true))+'</b><span>'+r.temperature+'°C · '+(r.on?r.brightness+'%':'Off')+'</span></button>'+this.gear('room',n,'Configure '+this.roomName(n,true))+'</div>'}).join('')+'</div>'}
 model(){
  const l=this.config.layout,levels=l.levels.filter(v=>this.mapLevel==='all'||v.id===this.mapLevel),legacy=!this.isLive&&JSON.stringify(l)===JSON.stringify(C.defaultLayout())&&this.mapMode==='3d',floors=levels.filter(v=>v.kind==='floor'),canStack=this.mapMode==='3d'&&this.mapLevel==='all'&&floors.length>1,stacked=canStack&&this.mapStack;
  const roomTiles=v=>(this.isLive?this.mapLegend(v):this.rooms(l.rooms.filter(r=>r.level===v.id).map(r=>r.id)))+this.sensorLegend(v)+this.controlLegend(v)+this.hardwareLegend(v)+(!this.isLive?this.readOnlyLightLegend(v):'');
  const stairs=v=>(l.stairs??[]).flatMap(link=>{const a=C.stairPoint(l.rooms,link.from),b=C.stairPoint(l.rooms,link.to);if(!a||!b)return [];const target=a.level===v.id?b:b.level===v.id?a:null;if(!target)return [];const level=l.levels.find(k=>k.id===target.level);return [this.btn('map-stair','Stairs → '+level.name,'data-value="'+esc(level.id)+'"')]});
  const stairNav=v=>{const buttons=stairs(v);return buttons.length?'<div class="map-stairs">'+buttons.join('')+'</div>':''};
  const levelMarkup=v=>'<div class="map-level"><h3>'+esc(v.name)+(v.kind==='building'?' · Building':'')+'</h3><div class="model"><canvas '+(legacy?'id="model"':'data-map-canvas="'+esc(v.id)+'"')+' aria-label="'+esc(v.name)+' floor plan"></canvas></div>'+stairNav(v)+roomTiles(v)+'</div>';
  const stackMarkup=stacked?'<div class="map-level"><h3>Exploded house</h3><div class="model"><canvas data-map-stack aria-label="Exploded three-dimensional floor plan" style="--stack-height:'+Math.max(440,floors.length*220)+'px"></canvas></div>'+floors.map(v=>'<div class="map-level"><h3>'+esc(v.name)+'</h3>'+stairNav(v)+roomTiles(v)+'</div>').join('')+'</div>'+levels.filter(v=>v.kind==='building').map(levelMarkup).join(''):levels.map(levelMarkup).join('');
  return this.panel(this.head('Habitat digital twin',this.isLive?(this.ready()?'LIVE STATE':'OFFLINE'):(Object.keys(this.config.sensors).length||Object.keys(this.config.devices).length||(l.hardware_markers??[]).length)?'DEMO LIGHTS · LIVE READINGS':'SIMULATED')+this.gear('layout','','Edit layout')+'<div class="map-controls"><div class="controlrow">'+this.btn('map-mode','2D','data-value="2d" aria-pressed="'+(this.mapMode==='2d')+'"')+this.btn('map-mode','3D','data-value="3d" aria-pressed="'+(this.mapMode==='3d')+'"')+'</div><select aria-label="Floor or building" data-map-level><option value="all" '+(this.mapLevel==='all'?'selected':'')+'>All floors</option>'+l.levels.map(v=>'<option value="'+esc(v.id)+'" '+(this.mapLevel===v.id?'selected':'')+'>'+esc(v.name)+'</option>').join('')+'</select>'+(this.mapMode==='3d'?this.btn('rotate','↻ Rotate')+this.btn('walls','Walls','aria-pressed="'+this.s.walls+'"'):'')+(canStack?this.btn('map-stack','Exploded','aria-pressed="'+stacked+'"'):'')+'</div>'+(this.isLive?'<p class="notice">Reported light state · illustrative glow, not measured illumination. Tap a numbered light to open controls. Tap other markers for readings.</p>':(l.markers?.length||l.sensor_markers?.length||l.device_markers?.length||l.hardware_markers?.length)?'<p class="notice">Tap any device marker to inspect its readings. Lighting is simulated in the standalone preview.</p>':'')+stackMarkup,'floor-plan-panel')
 }
 appearanceFor(id,settings=this.config){return Object.hasOwn(settings.device_appearance??{},id)?settings.device_appearance[id]:{}}
 originalName(id,fallback){return fallback??this.hardware(id)?.name??NexusLive.name(this._hass,id)}
 deviceName(id,fallback,settings=this.config){return this.appearanceFor(id,settings).name||this.originalName(id,fallback)}
 icon(id,settings=this.config){return deviceIcons[this.appearanceFor(id,settings).icon||NexusLive.iconType(this._hass,id,this.hardwareRegistry)]??deviceIcons.hub}
 iconMarkup(id,index='',settings=this.config){const [name,path]=this.icon(id,settings);return '<span class="map-icon" title="'+esc(name+(index?' · '+index:''))+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>'+(index?'<small>'+esc(index)+'</small>':'')+'</span>'}
 mapLegend(level){
  const l=this.config.layout,rooms=l.rooms.filter(r=>r.level===level.id);
  return '<div class="map-legend">'+rooms.map(r=>'<div class="map-legend-room live-room-config"><b>'+esc(r.name)+'</b>'+this.gear('room',r.id,'Configure '+this.roomName(r.id,true))+'<span data-map-summary="'+esc(r.id)+'">'+esc(this.roomText(r.id))+'</span>'+NexusLive.ids(this.config,r.id).map(id=>{
    const index=(l.markers??[]).findIndex(m=>m.room===r.id&&m.entity_id===id),e=NexusLive.info(this._hass,id);
    return '<button class="map-light-row" data-act="map-light" data-room="'+esc(r.id)+'" data-value="'+esc(id)+'" aria-pressed="'+(r.id===this.liveZone&&id===this.targetId())+'" '+(this.pending?'disabled':'')+'>'+this.iconMarkup(id,index<0?'':String(index+1))+'<span>'+esc(this.deviceName(id,e?.name))+'</span><span data-map-device="'+esc(id)+'">'+esc(this.mapDeviceText(e))+'</span></button>';
  }).join('')+'</div>').join('')+'</div>';
 }
 sensorLegend(level,filter=()=>true,title='Live sensors · read only'){
  const l=this.config.layout,rooms=l.rooms.filter(r=>r.level===level.id&&NexusLive.sensorIds(this.config,r.id).some(id=>filter(id,NexusLive.sensorInfo(this._hass,id))));
  if(!rooms.length)return '';
  return '<div class="sensor-legend"><h3>'+esc(title)+'</h3>'+rooms.map(r=>'<div class="map-legend-room"><b>'+esc(r.name)+'</b>'+NexusLive.sensorIds(this.config,r.id).filter(id=>filter(id,NexusLive.sensorInfo(this._hass,id))).map(id=>{
    const index=(l.sensor_markers??[]).findIndex(m=>m.room===r.id&&m.entity_id===id),linked=(l.features??[]).some(f=>f.room===r.id&&f.sensor===id),e=NexusLive.sensorInfo(this._hass,id);
    return '<button class="map-light-row sensor-row" data-act="map-inspect" data-kind="sensor" data-room="'+esc(r.id)+'" data-value="'+esc(id)+'">'+this.iconMarkup(id,index>=0?'S'+(index+1):linked?'◫':'')+'<span>'+esc(this.deviceName(id,e?.name))+'</span><span data-map-sensor="'+esc(id)+'" data-state="'+this.sensorState(e)+'">'+esc(e?.value??'Unavailable')+'</span></button>';
  }).join('')+'</div>').join('')+'</div>';
 }
 sensorState(e){return !e?.available?'unavailable':e.active?'active':'normal'}
 patchSensors(redraw=true){
  for(const el of this.all('[data-map-sensor]')){const e=NexusLive.sensorInfo(this._hass,el.dataset.mapSensor);el.textContent=e?.value??'Unavailable';el.dataset.state=this.sensorState(e)}
  this.patchDevices();this.patchInspection();if(redraw)this.draw();
 }
 ensureHardware(){if(((this.config.layout.hardware_markers??[]).length||this.zones().some(z=>NexusLive.deviceIds(this.config,z).some(id=>id.startsWith('switch.'))))&&!this.hardwareRegistry&&!this.registryRequest&&!this.registryError&&this._hass?.states&&this._hass.connected!==false)void this.refreshHardware()}
 async refreshHardware(){
  if(this.registryRequest){try{await this.registryRequest}catch{}return}
  const h=this._hass;
  if(!h?.states||h.connected===false||typeof h.callWS!=='function')return;
  const task=NexusLive.loadRegistry(h);this.registryRequest=task;this.registryError='';
  try{const list=await task;if(this.registryRequest===task&&this._connected){this.hardwareRegistry=list}}
  catch(err){if(this.registryRequest===task){this.hardwareRegistry=null;this.registryError='Home Assistant device registry unavailable. Individual entity placement still works.'}}
  finally{if(this.registryRequest===task){this.registryRequest=null;if(this._connected&&!this.configDialog){if(this.inspection)this.patchInspection();else this.render()}}}
 }
 hardware(id){return this.hardwareRegistry?.find(d=>d.id===id)}
 hardwareLegend(level){
  const markers=(this.config.layout.hardware_markers??[]).map((m,i)=>({m,i,r:this.config.layout.rooms.find(r=>r.id===m.room)})).filter(v=>v.r?.level===level.id);
  return markers.length?'<div class="sensor-legend"><h3>Whole devices · live readings</h3>'+markers.map(({m,i,r})=>'<button class="map-light-row hardware-row" data-act="map-inspect" data-kind="hardware" data-room="'+esc(r.id)+'" data-value="'+esc(m.device_id)+'">'+this.iconMarkup(m.device_id,'H'+(i+1))+'<span>'+esc(this.deviceName(m.device_id,this.hardware(m.device_id)?.name??'Registered device'))+' · '+esc(r.name)+'</span><span>View stats ›</span></button>').join('')+'</div>':'';
 }
 readOnlyLightLegend(level){
  const markers=(this.config.layout.markers??[]).map((m,i)=>({m,i,r:this.config.layout.rooms.find(r=>r.id===m.room)})).filter(v=>v.r?.level===level.id);
  return markers.length?'<div class="sensor-legend"><h3>Light readings · read only</h3>'+markers.map(({m,i,r})=>'<button class="map-light-row" data-act="map-inspect" data-kind="light" data-room="'+esc(r.id)+'" data-value="'+esc(m.entity_id)+'">'+this.iconMarkup(m.entity_id,String(i+1))+'<span>'+esc(this.deviceName(m.entity_id))+'</span><span>View stats ›</span></button>').join('')+'</div>':'';
 }
 openInspection(room,id,kind){
  if(this.editing||this.configDialog||this.pending||!this._connected)return;
  const valid=kind==='hardware'?(this.config.layout.hardware_markers??[]).some(m=>m.room===room&&m.device_id===id):kind==='sensor'?NexusLive.sensorIds(this.config,room).includes(id):kind==='light'?NexusLive.ids(this.config,room).includes(id):kind==='device'&&this.controlIds(room).includes(id);
  if(!valid)return;
  this.clearAdjustments();this.inspection={room,id,kind};this.render();
  if(!this.hardwareRegistry&&!this.registryRequest)void this.refreshHardware();
 }
 inspectionContent(){
  const i=this.inspection;if(!i)return '';
  const d=i.kind==='hardware'?this.hardware(i.id):this.hardwareRegistry?.find(d=>d.entities.includes(i.id));
  const isHardware=i.kind==='hardware',own=isHardware?null:NexusLive.entityReading(this._hass,i.id);
  const grouped=NexusLive.hardwareReadings(this._hass,d),marker=(this.config.layout.hardware_markers??[]).find(m=>m.room===i.room&&m.device_id===(isHardware?i.id:d?.id));
  const visible=grouped.filter(e=>!marker?.hidden_sensors?.includes(e.id)&&!marker?.hidden_switches?.includes(e.id)),readings=isHardware?visible:[own,...visible.filter(e=>e.id!==i.id)];
  const stat=e=>'<div class="inspect-stat" data-reading-id="'+esc(e.id)+'"><div><b>'+esc(this.deviceName(e.id,e.name))+'</b></div><strong class="'+(e.available?'':'unavailable')+'">'+esc(e.value)+'</strong>'+e.details.map(([k,v])=>'<div class="inspect-detail"><span>'+esc(k)+'</span><b>'+esc(v)+'</b></div>').join('')+'</div>';
  const linked=isHardware?[]:i.kind==='light'&&this.isLive||i.kind==='device'?[i.id]:[];
  const controlIds=isHardware?visible.map(e=>e.id).filter(id=>(this.isLive&&NexusLive.ids(this.config,i.room).includes(id))||this.controlIds(i.room).includes(id)):linked;
  const hiddenSensors=grouped.filter(e=>marker?.hidden_sensors?.includes(e.id)).length,hiddenSwitches=grouped.filter(e=>marker?.hidden_switches?.includes(e.id)).length,hiddenSummary=[hiddenSensors?hiddenSensors+' sensor(s) hidden':'',hiddenSwitches?hiddenSwitches+' switch(es) hidden':''].filter(Boolean).join(' · ');
  return '<div class="inspect-heading"><span class="caption">'+esc(this.roomName(i.room,true))+(controlIds.length?' · DEVICE STATUS':' · READ ONLY')+'</span><h3>'+esc(this.deviceName(i.id,own?.name??d?.name??'Registered device'))+'</h3>'+(d?'<p class="caption">'+esc([this.deviceName(d.id,d.name),d.model].filter(Boolean).join(' · '))+'</p>':'')+'</div>'+(this.canEdit()?'<div class="inspect-visibility">'+this.btn('config-open','⚙ Name & icon','data-kind="appearance" data-value="'+esc(i.id)+'" aria-label="Edit device name and icon"')+'</div>':'')+(isHardware&&marker&&this.canEdit()?'<div class="inspect-visibility">'+this.btn('inspect-sensors','⚙ Configure sensors','aria-label="Configure sensors"')+'<span class="caption">'+(hiddenSummary||'Choose which readings and controls appear')+'</span></div>':'')+(controlIds.length?'<div class="inspect-actions">'+controlIds.map(id=>{
    const e=NexusLive.deviceInfo(this._hass,id);
    if(e?.domain==='switch')return '<div class="inspect-control-row"><b>'+esc(this.deviceName(e.id,e.name))+'</b>'+ (NexusLive.powerHidden(this.config,id)?'<span class="caption">Power protected</span>':this.powerButton(e,'inspect-switch',!this.canInspectDevice(id)||this.pending||!e.available))+(this.canEdit()?this.btn('config-open','Link power sensor','data-kind="power-link" data-value="'+esc(id)+'"'):'')+'</div>';
    if(e)return '<div class="inspect-device-controls" data-inspect-device="'+esc(id)+'">'+this.deviceControls(i.room,id,true)+'</div>';
    return this.btn('inspect-controls','Open controls · '+this.deviceName(id),'data-value="'+esc(id)+'"');
  }).join('')+'</div>':'')+(readings.length?'<div class="inspect-stats">'+readings.map(stat).join('')+'</div>':'<p class="notice">'+esc(this.registryRequest?'Loading device registry…':this.registryError||(grouped.length?'All readings are hidden. Use Configure sensors to show them again.':'No readable entities for this device. It may be unavailable or removed from Home Assistant.'))+'</p>')+(this._hass?.connected===false?'<p class="notice">Home Assistant disconnected.</p>':'')+(i.message?'<p class="notice" role="status">'+esc(i.message)+'</p>':'');
 }
 inspectionMarkup(){return this.inspection?'<dialog class="config-dialog inspect-dialog" aria-labelledby="inspect-title"><div class="dialog-head"><h2 id="inspect-title">Device status</h2>'+this.btn('inspect-close','Close')+'</div><div class="dialog-body" data-inspection-body>'+this.inspectionContent()+'</div></dialog>':''}
 patchInspection(){const el=this.q('[data-inspection-body]');if(el){const markup=this.inspectionContent();if(el._inspectionMarkup!==markup){el.innerHTML=markup;el._inspectionMarkup=markup}}}
 canInspectDevice(id){
  const i=this.inspection;if(!i||this.configDialog||this.editing||!this._connected||!this.isLive||!this.ready()||typeof this._hass?.callService!=='function'||!C.deviceId(id)||!this.controlIds(i.room).includes(id))return false;
  return i.kind==='hardware'?Boolean(this.hardware(i.id)?.entities.includes(id)&&!(this.config.layout.hardware_markers??[]).find(m=>m.room===i.room&&m.device_id===i.id)?.hidden_switches?.includes(id)):i.kind==='device'&&i.id===id;
 }
 async inspectSwitch(id,action){
  if(!id?.startsWith("switch."))return;return this.sendDevice(action,null,id);
 }
 async sendPopupDevice(action,value,id){
  if(this.pending||!this.canInspectDevice(id))return;
  const i=this.inspection,req=NexusLive.deviceRequest(this._hass,this.controlConfig(),i.room,id,action,value,true);if(!req)return;
  this.pending=true;i.message='Sending command…';this.patchInspection();
  try{await this._hass.callService(req.domain,req.service,req.data,req.target);i.message='Command accepted by Home Assistant.'}
  catch(err){i.message='Command failed: '+String(err?.message??err)}
  finally{this.pending=false;if(this.inspection===i)this.patchInspection();else this.render()}
 }
 closeInspection(){this.inspection=null;this.render()}
 async openSensorConfig(){
  const i=this.inspection;if(i?.kind!=='hardware'||!this.canEdit()||this.configBusy||this.configDialog||this.pending)return;
  const d={kind:'hardware',zone:i.id,returnInspection:{...i},userId:this._hass?.user?.id,loading:true,error:'',snapshot:null,draft:NexusConfig.normalize(this.config)};
  this.inspection=null;this.configDialog=d;this.render();
  try{
   const snapshot=await NexusConfig.load(this._hass,this.pagePath());
   if(this.configDialog!==d||!this._connected)return;
   if(JSON.stringify(NexusConfig.normalize(this.config))!==JSON.stringify(snapshot.settings))throw Error('Dashboard settings changed. Refresh the page before editing.');
   await this.refreshHardware();
   if(this.configDialog!==d||!this._connected)return;
   const m=(snapshot.settings.layout.hardware_markers??[]).find(m=>m.device_id===i.id&&m.room===i.room);
   if(!m||!this.hardware(i.id)||this.registryError)throw Error('Device registry unavailable. Close this editor and try again.');
   d.snapshot=snapshot;d.draft=JSON.parse(JSON.stringify(snapshot.settings));
  }catch(err){d.error=String(err?.message??err)}
  finally{if(this.configDialog===d){d.loading=false;this.render()}}
 }
 sensorVisibilityFields(d,disabled){
  const m=(d.draft.layout.hardware_markers??[]).find(m=>m.device_id===d.zone),device=this.hardware(d.zone);
  const sensors=(device?.entities??[]).filter(C.sensorId),switches=(device?.entities??[]).filter(C.switchId);
  const rows=(ids,hidden)=>'<div class="sensor-visibility-list">'+ids.map(id=>{
   const e=NexusLive.entityReading(this._hass,id);
   return '<label class="sensor-visibility-row"><input type="checkbox" data-hardware-sensor="'+esc(id)+'" aria-label="Show '+esc(this.deviceName(e.id,e.name))+'" '+(!hidden.includes(id)?'checked ':'')+disabled+'><span><b>'+esc(this.deviceName(e.id,e.name))+'</b></span><span class="caption">'+esc(e.value)+'</span></label>';
  }).join('')+'</div>';
  return '<p class="notice">Choose the sensor readings and switch controls shown for '+esc(this.deviceName(d.zone,device?.name??'this device'))+'. This changes NEXUS display preferences only, not the actual switch state, Home Assistant entities or automations.</p>'+
  '<h3>Sensors</h3>'+(sensors.length?rows(sensors,m?.hidden_sensors??[]):'<p class="caption">No registered sensors.</p>')+
  '<h3>Switches</h3>'+(switches.length?rows(switches,m?.hidden_switches??[]):'<p class="caption">No registered switches.</p>')+
  '<h3>Power protection</h3>'+this.powerFields(d,disabled,(device?.entities??[]).filter(C.deviceId))+
  '<p class="caption">Hidden switches are also omitted from automatically discovered controls. Separately assigned switches remain available. New entities are visible by default. Preferences are shared by users of this dashboard.</p>';
 }
 powerFields(d,disabled,ids=null){
  const list=ids??[...new Set([...this.zones().flatMap(z=>this.controlIds(z)),...d.draft.power_hidden])];
  return '<p class="notice">Hide power controls everywhere in NEXUS. This does not disable Home Assistant controls or automations.</p><div class="sensor-visibility-list">'+list.map(id=>'<label class="sensor-visibility-row"><input type="checkbox" data-hide-power="'+esc(id)+'" '+(d.draft.power_hidden.includes(id)?'checked ':'')+disabled+'><span>Protect power · '+esc(this.deviceName(id))+'</span></label>').join('')+'</div>';
 }
 powerButton(e,act,blocked){
  const on=e.state==='on',action=on?'off':'on',label=(on?'Switch off':'Switch on');
  return '<button class="action device-power-toggle" data-act="'+act+'" data-value="'+esc(act==='inspect-switch'?e.id:action)+'" data-power="'+action+'" aria-label="'+label+'" aria-pressed="'+on+'" '+(blocked?'disabled':'')+'><span aria-hidden="true">⏻</span> '+(on?'On':'Off')+'</button>';
 }
 sensorVisibilityChange(e){
  const id=e.target.dataset.hardwareSensor,d=this.configDialog,power=e.target.dataset.hidePower;if(power){if(d?.snapshot&&['hardware','power'].includes(d.kind)&&this.canEdit()&&!this.configBusy&&C.deviceId(power)){const set=new Set(d.draft.power_hidden);if(e.target.checked)set.add(power);else set.delete(power);d.draft.power_hidden=[...set].sort()}return true}if(!id)return false;
  if(d?.kind!=='hardware'||!d.snapshot||this.configBusy||!this.canEdit()||!(C.sensorId(id)||C.switchId(id))||!this.hardware(d.zone)?.entities.includes(id))return true;
  const m=d.draft.layout.hardware_markers.find(m=>m.device_id===d.zone);if(!m)return true;
  const key=C.switchId(id)?'hidden_switches':'hidden_sensors',hidden=new Set(m[key]??[]);if(e.target.checked)hidden.delete(id);else hidden.add(id);
  if(hidden.size)m[key]=[...hidden].sort();else delete m[key];return true;
 }
 controlConfig(){return NexusLive.controlConfig(this.config,this.hardwareRegistry,this._hass)}
 controlIds(room){return NexusLive.deviceIds(this.controlConfig(),room)}
 deviceText(e){return !e?.available?'Unavailable':e.domain!=='climate'?(e.state==='on'?'On':'Off'):e.state.replace('_',' / ')+(e.current!==null?' · '+e.current+(e.unit?' '+e.unit:''):'')}
 controlLegend(level){
  const l=this.config.layout,rooms=l.rooms.filter(r=>r.level===level.id&&this.controlIds(r.id).length);
  if(!rooms.length)return '';
  return '<div class="sensor-legend"><h3>Switches & climate</h3>'+rooms.map(r=>'<div class="map-legend-room"><b>'+esc(r.name)+'</b>'+this.controlIds(r.id).map(id=>{
   const e=NexusLive.deviceInfo(this._hass,id),i=(l.device_markers??[]).findIndex(m=>m.room===r.id&&m.entity_id===id);
   return '<button class="map-light-row control-row" data-act="map-control" data-room="'+esc(r.id)+'" data-value="'+esc(id)+'" aria-pressed="'+(r.id===this.deviceZone&&id===this.deviceId)+'" '+(this.pending||this.editing?'disabled':'')+'>'+this.iconMarkup(id,i<0?'':'D'+(i+1))+'<span>'+esc(this.deviceName(id,e?.name))+'</span><span data-control-state="'+esc(id)+'">'+esc(this.deviceText(e))+'</span></button>';
  }).join('')+'</div>').join('')+'</div>';
 }
 deviceDomain(){return this.isLive&&this.s.page==='climate'?'climate':this.isLive&&this.s.page==='energy'?'switch':null}
 pageDeviceIds(zone){const domain=this.deviceDomain();return this.controlIds(zone).filter(id=>!domain||id.startsWith(domain+'.')||domain==='climate'&&id.startsWith('humidifier.'))}
 syncPageDevice(){if(!this.pageDeviceIds(this.deviceZone).includes(this.deviceId)){this.deviceZone=this.zones().find(z=>this.pageDeviceIds(z).length)??null;this.deviceId=this.pageDeviceIds(this.deviceZone)[0]??null}}
 devicePanel(){
  const domain=this.deviceDomain(),title=domain==='climate'?'Heating & cooling':domain==='switch'?'Switches & power':'Switches & climate';
  this.syncPageDevice();
  if(!this.zones().some(z=>this.pageDeviceIds(z).length))return domain?this.panel(this.head(title,'HOME ASSISTANT')+'<p class="notice">No devices assigned. Use Edit dashboard and the room or layout cog on Rooms to assign devices.</p>'+this.btn('page','View rooms','data-value="habitat"')):'';
  return this.panel(this.head(title,'HOME ASSISTANT')+this.gear('power','','Configure power protection')+'<div class="device-arm"><span class="caption">'+(this.canControl()?'Real devices · explicit actions only':'Controls unavailable')+'</span></div><div class="device-room-picker"><label>Room<select aria-label="Device room" data-device-room '+(this.pending?'disabled':'')+'>'+this.zones().filter(z=>this.pageDeviceIds(z).length).map(z=>'<option value="'+esc(z)+'" '+(z===this.deviceZone?'selected':'')+'>'+esc(this.roomName(z,true))+'</option>').join('')+'</select></label><label>Device<select aria-label="Device to control" data-device-id '+(this.pending?'disabled':'')+'>'+this.pageDeviceIds(this.deviceZone).map(id=>'<option value="'+esc(id)+'" '+(id===this.deviceId?'selected':'')+'>'+esc(this.deviceName(id))+'</option>').join('')+'</select></label></div><div class="device-controls" tabindex="-1">'+this.deviceControls()+'</div>','device-panel');
 }
 deviceControls(room=this.deviceZone,id=this.deviceId,popup=false){
  const e=NexusLive.deviceInfo(this._hass,id),power=NexusLive.powerInfo(this._hass,this.config,room,id,this.hardwareRegistry),hidden=NexusLive.powerHidden(this.config,id);
  if(!e)return '<p class="notice">No device selected.</p>';
  const blocked=!(popup?this.canInspectDevice(id):this.canControl())||this.pending||!e.available;
  const field=(v)=>v===null?'—':String(v)+(e.unit?' '+e.unit:'');
  const button=(a,name,value,valid=true,accessible=name)=>this.btn('device-'+a,name,'aria-label="'+esc(accessible)+'" data-value="'+esc(value)+'" '+(blocked||!valid?'disabled':''));
  const mode=Object.hasOwn({cool:1,heat:1,heat_cool:1,auto:1,dry:1,fan_only:1,off:1},e.state)?e.state:'unavailable';
  const modeLabels={cool:'❄ Cooling',heat:'☀ Heating',heat_cool:'↔ Heat / cool',auto:'↻ Automatic',dry:'◈ Dry mode',fan_only:'≋ Fan only',off:'⏻ Off',unavailable:'Unavailable'};
  const stepper=(name,value,lower,upper,action,step=e.step,unit=e.unit)=>'<div class="device-target target-deck" data-target-deck data-thermal-mode="'+(action==='humidity'?'humidity':mode)+'"><div class="target-label">'+esc(name)+(action==='humidity'?'':' · '+esc(modeLabels[mode]))+'</div><div class="target-step">'+button(action,'−',-1,value!==null&&value-step>=lower-1e-8,name+' decrease')+'<div class="setpoint-dial"><strong data-target-preview>'+esc(value===null?'—':value+(unit==='%'?'%':unit?' '+unit:''))+'</strong><span class="caption">Setpoint</span></div>'+button(action,'+',1,value!==null&&value+step<=upper+1e-8,name+' increase')+'</div>'+(['target','humidity'].includes(action)&&value!==null&&Number.isFinite(step)&&step>0?'<input type="range" aria-label="'+esc(name)+' slider" data-device-slider="'+action+'" data-unit="'+esc(unit??'')+'" min="'+lower+'" max="'+upper+'" step="'+step+'" value="'+value+'" '+(blocked?'disabled':'')+'><div class="target-bounds"><span>'+esc(lower+(unit==='%'?'%':unit?' '+unit:''))+'</span><span>'+esc(upper+(unit==='%'?'%':unit?' '+unit:''))+'</span></div>':'')+'</div>';
  const choices=(title,key,values,current)=>'<div class="choice-section"><span class="caption">'+esc(title)+'</span><div class="climate-choice-grid" role="group" aria-label="'+esc(title)+'">'+values.map(v=>this.btn('device-choice',v.replace(/_/g,' '),'data-option="'+esc(key)+'" data-value="'+esc(v)+'" aria-pressed="'+(v===current)+'" '+(blocked||hidden&&key==='hvac'&&v==='off'?'disabled':''))).join('')+'</div></div>';
  let body='<div class="lighthead" data-selected-entity="'+esc(id)+'"><div class="device-title">'+this.iconMarkup(id)+'<h3>'+esc(this.deviceName(e.id,e.name))+'</h3></div><span class="live-state">'+esc(this.deviceText(e))+'</span></div>';
  if(!popup&&this.canEdit())body+='<div class="device-config-actions">'+this.btn('config-open','⚙ Name & icon','data-kind="appearance" data-value="'+esc(id)+'" aria-label="Edit device name and icon"')+'</div>';
  if(e.domain==='switch'){
    body+=hidden?'<p class="caption">Power protected</p>':'<div class="controlrow">'+button('power','Switch on','on')+button('power','Switch off','off')+'</div>';
    body+='<div class="row"><span>Reported power</span><b>'+esc(power?.value??'No power sensor linked')+'</b></div>'+(power?'<p class="caption">'+(power.source==='registry'?'Automatically linked':'Manually linked')+' · '+esc(this.deviceName(power.id,power.name))+'</p>':this.registryRequest?'<p class="caption">Searching device registry…</p>':'<p class="caption">'+esc(this.registryError||'No unique power sensor found. Choose the correct power sensor manually.')+'</p>');
    if(this.canEdit())body+=this.btn('config-open',power?'⚙ Change power sensor':'⚙ Link power sensor','data-kind="power-link" data-value="'+esc(id)+'"');
  }else if(e.domain==='humidifier'){
    body+=(hidden?'<p class="caption">Power protected</p>':'<div class="controlrow">'+(popup?this.powerButton(e,'device-power',blocked):button('power','Turn on','on')+button('power','Turn off','off'))+'</div>')+'<div class="climate-readings"><div><span>Current humidity</span><strong>'+esc(e.currentHumidity===null?'—':e.currentHumidity+'%')+'</strong></div><div><span>Operating</span><strong>'+esc(e.action||e.state)+'</strong></div></div>';
  }else{
    body+='<div class="climate-readings"><div><span>Current temperature</span><strong>'+esc(field(e.current))+'</strong></div><div><span>Operating</span><strong>'+esc(e.available?(e.action||e.state):'Unavailable')+'</strong></div></div>';
    if(hidden)body+='<p class="caption">Power protected</p>';
    if(e.modes.length)body+=choices('HVAC mode','hvac',e.modes.filter(m=>!hidden||m!=='off'||e.state==='off'),e.state);
    if(e.range)body+=stepper('Lower target',e.low,e.min,e.high,'low')+stepper('Upper target',e.high,e.low,e.max,'high');
    else if(e.single)body+=stepper('Target temperature',e.target,e.min,e.max,'target');
    else body+='<div class="target-deck target-inactive" data-thermal-mode="'+mode+'"><div class="target-label">'+esc(modeLabels[mode])+'</div><p>Temperature adjustment unavailable in this mode.</p></div>';
    if(e.min!==null&&e.max!==null)body+='<p class="caption">Device range: '+esc(field(e.min))+' – '+esc(field(e.max))+'</p>';
  }
  if(e.humidity)body+=stepper('Target humidity',e.humidityTarget,e.minHumidity,e.maxHumidity,'humidity',e.humidityStep,'%');
  for(const o of e.options)body+=o.values.length<=8?choices(o.title,o.key,o.values,o.current):'<label class="config-label">'+esc(o.title)+'<select aria-label="'+esc(o.title)+'" data-device-option="'+esc(o.key)+'" '+(blocked?'disabled':'')+'>'+(!o.values.includes(o.current)?'<option value="" selected disabled>Choose setting</option>':'')+o.values.map(v=>'<option value="'+esc(v)+'" '+(v===o.current?'selected':'')+'>'+esc(v.replace(/_/g,' '))+'</option>').join('')+'</select></label>';
  return body+(popup?'':'<p class="notice" role="status">'+esc(this.pending?'Sending command…':this.deviceMessage)+'</p>');
 }
 patchDevices(){
  for(const el of this.all('[data-control-state]'))el.textContent=this.deviceText(NexusLive.deviceInfo(this._hass,el.dataset.controlState));
  for(const b of this.all('[data-act=map-control]'))b.disabled=this.pending||this.editing;
  const el=this.q('.device-controls');if(!el)return;
  const markup=this.deviceControls();if(markup!==this.deviceMarkupLast){this.deviceMarkupLast=markup;const a=this.shadowRoot.activeElement,act=a?.dataset?.act,val=a?.dataset?.value;el.innerHTML=markup;if(act)this.all('.device-controls button').find(b=>b.dataset.act===act&&b.dataset.value===val)?.focus({preventScroll:true})}
 }
 selectDevice(room,id){
  if(!this._connected||this.editing||this.configDialog||this.pending||!this.controlIds(room).includes(id))return;
  this.clearAdjustments();if(this.isLive&&this.s.page!=='overview')this.s.page=id.startsWith('switch.')?'energy':'climate';this.deviceZone=room;this.deviceId=id;this.deviceMessage='';this.render();this.q('.device-controls')?.focus({preventScroll:true});this.q('.device-controls')?.scrollIntoView({block:'nearest'});
 }
 async sendDevice(action,value,popupId=null){
  if(!(popupId?this.canInspectDevice(popupId):this.canControl())||this.pending)return;
  const e=NexusLive.deviceInfo(this._hass,popupId??this.deviceId);
  if(action==='target-set'||action==='humidity-set'){value=Number(value);action=action==='target-set'?'target':'humidity'}else if(action==='humidity'){const delta=Number(value);if(![-1,1].includes(delta)||!e?.humidity)return;value=e.humidityTarget+delta*e.humidityStep;}
  else if(['target','low','high'].includes(action)){
   const delta=Number(value);if(![-1,1].includes(delta)||!e||e.step===null)return;
   const offset=v=>v===null?NaN:Number((v+delta*e.step).toFixed(6));
   if(action==='target')value=offset(e.target);
   else{value=action==='low'?[offset(e.low),e.high]:[e.low,offset(e.high)];action='range'}
  }
  if(popupId)return this.sendPopupDevice(action,value,popupId);
  const req=NexusLive.deviceRequest(this._hass,this.controlConfig(),this.deviceZone,this.deviceId,action,value,this.canControl());
  if(!req){this.deviceMessage='Command blocked: check device availability and supported settings.';this.patchDevices();return}
  this.clearAdjustments();this.pending=true;this.powerPending=true;this.deviceMessage='';this.render();
  try{await this._hass.callService(req.domain,req.service,req.data,req.target);this.deviceMessage='Command accepted. Reported state updates separately.'}
  catch(err){this.deviceMessage='Command failed: '+String(err?.message??err)}
  finally{this.pending=false;this.powerPending=false;if(this._connected)this.render()}
 }
 mapDeviceText(e){return !e?.available?'Unavailable':e.state==='off'?'Off':e.brightness==null?'On':'On · '+e.brightness+'%'}
 scenes(){return '<div class="scenes">'+['Cinema','Night','Focus','All off'].map(n=>'<button class="scene" data-act="scene" data-value="'+n+'" aria-pressed="'+(n===this.s.scene)+'" '+(({Cinema:'Living room',Night:'Bedroom',Focus:'Office'}[n]&&!this.zones().includes({Cinema:'Living room',Night:'Bedroom',Focus:'Office'}[n]))?'disabled':'')+'>'+n+'</button>').join('')+'</div>'}
 light(){const r=this.s.rooms[this.s.selected];return this.panel(this.head('Lighting array','RGBW / WLED')+this.gear('lighting','','Configure lighting')+'<label class="caption" for="roomselect">Selected room</label><select id="roomselect" data-field="selected">'+this.zones().map(n=>'<option value="'+esc(n)+'" '+(n===this.s.selected?'selected':'')+'>'+esc(this.roomName(n,true))+'</option>').join('')+'</select><div class="lighthead"><div><h3>'+esc(this.roomName(this.s.selected,true))+'</h3><div class="caption" id="lightstate">'+(r.on?'On · '+r.brightness+'% brightness':'Off')+'</div></div><button class="switch" data-act="toggle" role="switch" aria-label="Toggle demo light" aria-checked="'+r.on+'"></button></div><div class="strip" aria-label="LED preview">'+Array.from({length:26},()=>'<i></i>').join('')+'</div><div class="rangehead"><label for="brightness">Brightness</label><span id="brightval">'+r.brightness+'%</span></div><input id="brightness" data-field="brightness" type="range" min="1" max="100" value="'+r.brightness+'"><div class="rangehead"><span>Colour</span><span>'+r.colour+'</span></div><div class="colours">'+Object.entries(C.palette).map(([n,c])=>'<button data-act="colour" data-value="'+esc(n)+'" aria-label="'+esc(n)+'" aria-pressed="'+(r.colour===n)+'" style="--c:'+c+'"></button>').join('')+'</div><label class="caption" for="effect">Effect</label><select id="effect" data-field="effect">'+C.effects.map(n=>'<option '+(r.effect===n?'selected':'')+'>'+n+'</option>').join('')+'</select><div class="rangehead"><label for="speed">Effect speed</label><span id="speedval">'+r.speed+'%</span></div><input id="speed" data-field="speed" type="range" min="1" max="100" value="'+r.speed+'">'+this.scenes())}
 energy(){const m=C.metrics(this.s);return this.panel(this.head('Power network','SIMULATED')+'<div class="flow"><div class="node"><b id="gridload">'+m.grid+' W</b><span>Grid import</span></div><div class="flowline"></div><div class="node home"><b id="homeload">'+m.load+' W</b><span>Home load</span></div><div class="node"><b>300 W</b><span>Battery output</span></div><div class="flowline"></div></div><div class="row"><span>Solar generation</span><b>0 W · night</b></div><div class="rangehead"><span>Battery charge</span><span>78%</span></div>'+this.bar(78)+'<div class="row"><span>Sample energy today</span><b>8.2 kWh</b></div>')}
 security(){return this.panel(this.head('Perimeter surveillance','NOT LIVE')+'<div class="camera"><canvas id="camera" aria-label="Illustrated example camera scene"></canvas><span>'+esc(this.s.camera.toUpperCase())+' · DEMO</span></div><div class="camera-controls">'+['Front door','Driveway'].map(n=>this.btn('camera',n,'data-value="'+n+'" aria-pressed="'+(this.s.camera===n)+'"')).join('')+'</div><div class="row"><span>Doors / windows</span><b class="ok">4 closed</b></div><div class="row"><span>Demo alarm</span><b class="ok">'+(this.s.alarm?'Armed':'Disarmed')+'</b></div>'+this.btn('alarm',this.s.alarm?'Disarm demo':'Arm demo alarm'))}
 systems(){return this.panel(this.head('System telemetry','SAMPLE DATA')+[['TrueNAS','Storage used','62%',62],['Jellyfin','CPU load','14%',14],['ESP32 WLED','Wi-Fi signal','−48 dBm',87]].map(([n,l,v,b])=>'<div class="service"><div class="row"><b>'+n+'</b><span class="ok">● Online</span></div><div class="rangehead"><span>'+l+'</span><span>'+v+'</span></div>'+this.bar(b)+'</div>').join(''),'telemetry')}
 climate(){return this.panel(this.head('Thermostat','SIMULATED')+'<div class="tempdial"><div><b>'+this.s.target.toFixed(1)+'°C</b><div class="caption">Target temperature</div></div></div><div class="tempbuttons">'+this.btn('tempdown','−','aria-label="Lower temperature"')+this.btn('tempup','+','aria-label="Raise temperature"')+'</div><div class="row"><span>Current sample temperature</span><b>21.4°C</b></div>')}
 assistant(){return this.panel('<div class="head"><h2>NEXUS assistant</h2><span class="tag">TEXT SIMULATOR</span></div><div class="ai"><div class="orb"></div><form><input id="command" type="text" aria-label="Demo command" placeholder="Try: cinema mode"><button class="action" type="submit">Execute</button></form></div><div class="reply" role="status">'+esc(this.s.reply)+'</div>')}
 liveSection(){return (this.editing||this.config.read_only_entities?.length)?this.panel(this.head('Home Assistant entity monitor','READ ONLY')+this.gear('monitor','','Configure entity monitor')+'<div id="live"></div><p class="notice">Read-only entities · independent of lighting controls.</p>','entity-monitor'):''}
 targetId(){const ids=NexusLive.ids(this.config,this.liveZone);return ids.includes(this.liveId)?this.liveId:ids[0]}
 lightInfo(){return this.liveAll?NexusLive.groupInfo(this._hass,this.config,this.liveZone):NexusLive.info(this._hass,this.targetId())}
 lightRequest(action,value){return this.liveAll?NexusLive.groupRequest(this._hass,this.config,this.liveZone,action,value,this.canControl()):NexusLive.request(this._hass,this.config,this.liveZone,action,value,this.canControl(),this.targetId())}
 roomSummary(zone){const all=NexusLive.ids(this.config,zone),entities=all.map(id=>NexusLive.info(this._hass,id));return {count:all.length,on:entities.filter(e=>e?.state==='on').length,available:entities.filter(e=>e?.available).length}}
 roomText(zone){const st=this.roomSummary(zone);return st.count?st.on+' / '+st.count+' on'+(st.available<st.count?' · '+(st.count-st.available)+' unavailable':''):'Not assigned'}
 liveSignature(){return JSON.stringify([this._hass?.connected!==false,...(this.config.layout.hardware_markers??[]).map(m=>NexusLive.hardwareReadings(this._hass,this.hardware(m.device_id))), ...this.zones().map(z=>[NexusLive.ids(this.config,z).map(id=>NexusLive.info(this._hass,id)),NexusLive.sensorIds(this.config,z).map(id=>NexusLive.sensorInfo(this._hass,id)),this.controlIds(z).map(id=>[NexusLive.deviceInfo(this._hass,id),NexusLive.powerInfo(this._hass,this.config,z,id,this.hardwareRegistry)])])])}
 clearAdjustments(){
  if(this.adjustTimer!=null)clearTimeout(this.adjustTimer);
  this.adjustTimer=null;this.adjustQueue.clear();this.adjustEpoch++;this.liveDraft={};this.lastColorInput=null;this.colorSelection=null;
 }
 liveStructure(){
  const e=this.lightInfo();
  return JSON.stringify([this.liveZone,e?.id,e?.available,e?.dim,e?.color,e?.temperature,e?.minKelvin,e?.maxKelvin,e?.effects,e?.targets,typeof this._hass?.callService==='function']);
 }
 patchLive(){
  if(!this.isLive||!this._connected)return;
  // Rebuild only for changed capabilities, entity availability or room, not normal state feedback.
  const structure=this.liveStructure();
  if(structure!==this.liveStructureLast){this.render();return}
  const e=this.lightInfo(),d=this.liveDraft;
  const disabled=!e?.available||!this.canControl();
  const state=this.q('.live-controls .live-state');if(state)state.textContent=e?.state==='on'?'On':e?.state==='off'?'Off':e?.state==='mixed'?'Mixed':e?.id?'Unavailable':'Not assigned';
  const reported=this.q('#live-reported');if(reported)reported.textContent='Reported brightness: '+(e?.brightness==null?'—':e.brightness+'%')+' · White: '+(e?.kelvin?e.kelvin+' K':'—')+' · Effect: '+(e?.effect??'—');
  const feedback=this.q('#live-feedback');if(feedback)feedback.textContent=this.pending?'Sending command…':this.adjustQueue.size?'Updating…':this.liveMessage;
  for(const btn of this.all('[data-act="live-on"],[data-act="live-off"]'))btn.disabled=disabled||this.pending;
  for(const btn of this.all('[data-act="live-zone"],[data-act="live-device"],[data-act="map-light"],[data-act="edit-mode"]'))btn.disabled=this.pending;
  const summary=this.roomSummary(this.liveZone);for(const btn of this.all('[data-act="room-on"],[data-act="room-off"]'))btn.disabled=this.pending||!summary.available||!this.canControl();
  for(const btn of this.all('[data-act="live-temperature"]'))btn.setAttribute('aria-pressed',String(Number(btn.dataset.value)===e?.kelvin));
  const temp=this.q('#live-temp-value');if(temp)temp.textContent=e?.kelvin?e.kelvin+' K':'—';
  for(const tile of this.all('[data-act="live-device"]')){const item=NexusLive.info(this._hass,tile.dataset.value);const span=tile.querySelector('[data-light-tile-state]');if(span)span.textContent=item?.state??'unavailable'}
  for(const tile of this.all('[data-act="live-zone"]')){
    const spans=tile.querySelectorAll('span');if(spans[0])spans[0].textContent=this.roomText(tile.dataset.value);
  }
  const active=this.shadowRoot.activeElement;
  const brightness=this.q('#live-brightness'),label=this.q('#live-brightness-val');
  if(brightness&&active!==brightness&&d.brightness==null){brightness.value=String(Math.max(1,e?.brightness??50));if(label)label.textContent=brightness.value+'%'}
  const color=this.q('#live-color'),reportedColor='#'+(e?.rgb?.map(x=>x.toString(16).padStart(2,'0')).join('')??'ffffff');
  if(this.colorSelection&&(this.colorSelection.value===reportedColor||this.colorSelection.reported!==reportedColor||Date.now()>this.colorSelection.until)){this.colorSelection=null;this.lastColorInput=null}
  const selectedColor=d.color??this.colorSelection?.value??reportedColor;
  if(color&&active!==color)color.value=selectedColor;
  for(const [i,axis] of ['red','green','blue'].entries()){const slider=this.q('[data-rgb-channel="'+axis+'"]');if(slider&&active!==slider)slider.value=String(parseInt(selectedColor.slice(1+i*2,3+i*2),16))}
  const swatch=this.q('[data-color-preview]');if(swatch)swatch.style.backgroundColor=selectedColor;
  const effect=this.q('#live-effect');if(effect&&active!==effect&&d.effect==null)effect.value=e?.effect??'';
  for(const el of this.all('[data-map-summary]'))el.textContent=this.roomText(el.dataset.mapSummary);
  for(const el of this.all('[data-map-device]'))el.textContent=this.mapDeviceText(NexusLive.info(this._hass,el.dataset.mapDevice));
  this.patchSensors();
 }
 commitColor(value){if(!this.canControl()||this.powerPending||!/^#[0-9a-f]{6}$/i.test(value))return;const token=this.adjustEpoch+'|'+this.targetId()+'|'+value;if(this.lastColorInput===token)return;this.lastColorInput=token;const e=this.lightInfo();this.colorSelection={value,reported:'#'+(e?.rgb?.map(x=>x.toString(16).padStart(2,'0')).join('')??'ffffff'),until:Date.now()+5000};this.queueAdjustment('color',value)}
 queueAdjustment(action,value){
  if(!this.canControl()||this.powerPending||!['brightness','color','temperature','effect'].includes(action))return;
  const r=this.lightRequest(action,value);
  if(!r)return;
  this.liveDraft[action]=value;
  this.adjustQueue.set(action,{action,value,zone:this.liveZone,id:r.target.entity_id,epoch:this.adjustEpoch});
  this.liveMessage='';this.scheduleAdjustment(action==='brightness'||action==='color'?120:0);this.patchLive();
 }
 scheduleAdjustment(delay=0){
  if(this.pending||!this.adjustQueue.size)return;
  if(this.adjustTimer!=null)clearTimeout(this.adjustTimer);
  // Coalesce rapid changes, serialize requests and keep at least 180 ms between starts.
  const wait=Math.max(delay,180-(Date.now()-this.adjustLast));
  this.adjustTimer=setTimeout(()=>{this.adjustTimer=null;void this.flushAdjustment()},wait);
 }
 async flushAdjustment(){
  if(this.pending||!this.canControl()||!this.adjustQueue.size)return;
  const next=this.adjustQueue.values().next().value;this.adjustQueue.delete(next.action);
  const r=this.lightRequest(next.action,next.value);
  if(!r||next.epoch!==this.adjustEpoch||next.zone!==this.liveZone||JSON.stringify(r.target.entity_id)!==JSON.stringify(next.id)){
    if(this.liveDraft[next.action]===next.value)delete this.liveDraft[next.action];this.scheduleAdjustment();this.patchLive();return;
  }
  this.pending=true;this.adjustLast=Date.now();this.patchLive();
  try{
    await this._hass.callService(r.domain,r.service,r.data,r.target);
    if(next.epoch===this.adjustEpoch)this.liveMessage='Command accepted by Home Assistant.';
  }catch(err){if(next.epoch===this.adjustEpoch){this.liveMessage='Command failed: '+String(err?.message??err);if(next.action==='color'){this.colorSelection=null;this.lastColorInput=null}}}
  finally{
    this.pending=false;
    if(next.epoch===this.adjustEpoch&&!this.adjustQueue.has(next.action))delete this.liveDraft[next.action];
    if(this.isLive){this.patchLive();this.scheduleAdjustment()}else if(this._connected)this.render();
  }
 }

 liveLighting(){
  const zone=this.liveZone,id=this.targetId(),e=this.lightInfo(),d=this.liveDraft,ids=NexusLive.ids(this.config,zone),room=this.roomSummary(zone);
  const disabled=(!e?.available||this.powerPending||!this.canControl())?'disabled':'';const powerDisabled=disabled||this.pending?'disabled':'';
  const rgb=e?.rgb?.map(x=>x.toString(16).padStart(2,'0')).join('')??'ffffff';
  const b=d.brightness??Math.max(1,e?.brightness??50),col=d.color??this.colorSelection?.value??'#'+rgb,eff=d.effect??e?.effect??'';
  const status=e?.state==='on'?'On':e?.state==='off'?'Off':e?.state==='mixed'?'Mixed':id?'Unavailable':'Not assigned';
  return this.panel(this.head('Lighting','HOME ASSISTANT')+this.gear('lighting','','Configure lighting')+this.btn('map-jump','View floor plan','aria-label="View floor plan"')+'<p class="notice">Choose a room and light. Adjustments apply directly; room power affects its available assigned lights.</p><div class="rooms live-zones">'+this.zones().map(z=>{
    return '<button class="room" data-act="live-zone" data-value="'+esc(z)+'" aria-pressed="'+(z===zone)+'" '+(this.pending?'disabled':'')+'><b>'+esc(this.roomName(z,true))+'</b><span>'+esc(this.roomText(z))+'</span></button>'
  }).join('')+'</div><div class="room-lights-head"><h3>'+esc(this.roomName(zone,true))+' lights</h3>'+ (ids.length>1?'<div class="controlrow">'+this.btn('room-on','Room lights on',this.pending||!room.available||!this.canControl()?'disabled':'')+this.btn('room-off','Room lights off',this.pending||!room.available||!this.canControl()?'disabled':'')+'</div>':'')+'</div><div class="device-list">'+(ids.length>1?this.btn('live-all','Select all lights','aria-pressed="'+this.liveAll+'" '+(this.pending?'disabled':'')):'')+ids.map(device=>{const item=NexusLive.info(this._hass,device);return '<button class="room device-tile" data-act="live-device" data-value="'+esc(device)+'" aria-pressed="'+(!this.liveAll&&device===id)+'" '+(this.pending?'disabled':'')+'><b class="light-tile-title">'+this.iconMarkup(device)+esc(this.deviceName(device,item?.name))+'</b><span data-light-tile-state>'+esc(item?.state??'unavailable')+'</span></button>'}).join('')+'</div><div class="live-controls" tabindex="-1"><div class="lighthead" data-selected-entity="'+esc(id??'')+'"><div><h3>'+esc(this.liveAll?'All room lights':id?this.deviceName(id,e?.name):this.roomName(zone,true))+'</h3>'+(!id?'<p class="caption">Assign a light using Edit dashboard</p>':'')+'</div><span class="live-state">'+status+'</span></div>'+(!this.liveAll&&id&&this.canEdit()?'<div class="device-config-actions">'+this.btn('config-open','⚙ Name & icon','data-kind="appearance" data-value="'+esc(id)+'" aria-label="Edit light name and icon"')+'</div>':'')+(this.liveAll?'<p class="notice">Controls shared by all available lights. Mixed values are not reported as a single reading.</p>':'')+
  '<div class="controlrow">'+this.btn('live-on','Turn on',powerDisabled)+this.btn('live-off','Turn off',powerDisabled)+'</div>'+
  (e?.dim?'<div class="rangehead"><label for="live-brightness">Brightness</label><span id="live-brightness-val">'+b+'%</span></div><div class="controlrow live-adjust"><input id="live-brightness" data-live-field="brightness" type="range" min="1" max="100" value="'+Math.max(1,b)+'" '+disabled+'>'+'</div>':'')+
  (e?.temperature&&e.minKelvin<=e.maxKelvin?'<div class="rangehead"><span>White temperature</span><span id="live-temp-value">'+(e.kelvin?e.kelvin+' K':'—')+'</span></div><div class="kelvin-presets">'+NexusLive.presets.map(([name,k])=>'<button class="action temp-preset" data-act="live-temperature" data-value="'+k+'" aria-pressed="'+(e.kelvin===k)+'" '+(disabled||k<e.minKelvin||k>e.maxKelvin?'disabled':'')+' style="--swatch:'+({2200:'#ffb567',2700:'#ffd18a',3000:'#ffdfa9',4000:'#fff4df',5000:'#eaf4ff',6500:'#d2e5ff'}[k])+'"><i></i><b>'+esc(name)+'</b><span>'+k+' K</span></button>').join('')+'</div><p class="caption">Supported range: '+e.minKelvin+'–'+e.maxKelvin+' K</p>':'')+
  (e?.color?'<label class="caption" for="live-color">RGB colour</label><div class="controlrow live-adjust"><input id="live-color" data-live-field="color" type="color" value="'+esc(col)+'" '+disabled+'>'+'</div><div class="rgb-inline"><span class="rgb-preview" data-color-preview style="background-color:'+esc(col)+'"></span>'+['red','green','blue'].map((axis,i)=>'<label><span>'+axis+'</span><input aria-label="'+axis+' channel" type="range" min="0" max="255" data-rgb-channel="'+axis+'" value="'+parseInt(col.slice(1+i*2,3+i*2),16)+'" '+disabled+'></label>').join('')+'</div><div class="rgb-presets">'+[['Red','#ff3030'],['Amber','#ff9900'],['Green','#40d65c'],['Cyan','#30dfff'],['Blue','#356dff'],['Violet','#b04bff'],['Pink','#ff55b8'],['White','#ffffff']].map(([n,v])=>this.btn('live-color-preset',n,'data-value="'+v+'" style="--rgb:'+v+'" '+disabled)).join('')+'</div>':'')+
  (e?.effects.length?'<label class="caption" for="live-effect">Device effect</label><div class="controlrow live-adjust"><select id="live-effect" data-live-field="effect" '+disabled+'><option value="">Choose effect</option>'+e.effects.map(v=>'<option value="'+esc(v)+'" '+(v===eff?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select>'+'</div>':'')+
  '<p class="notice" id="live-reported">Reported brightness: '+(e?.brightness==null?'—':e.brightness+'%')+' · White: '+(e?.kelvin?e.kelvin+' K':'—')+' · Effect: '+esc(e?.effect??'—')+'</p><p class="notice" id="live-feedback" role="status">'+esc(this.pending?'Sending command…':this.liveMessage)+'</p></div>','live-lights');
 }
 async sendLight(action,roomWide=false){
  if(!this.canControl()||this.pending||!['on','off'].includes(action))return;
  this.clearAdjustments();
  const d=this.liveDraft,e=this.lightInfo();
  const value=action==='brightness'?(d.brightness??Math.max(1,e?.brightness??50)):action==='color'?(d.color??'#'+(e?.rgb?.map(x=>x.toString(16).padStart(2,'0')).join('')??'ffffff')):action==='effect'?(d.effect??e?.effect):undefined;
  const r=roomWide?NexusLive.roomRequest(this._hass,this.config,this.liveZone,action,this.canControl()):this.lightRequest(action,value);
  if(!r){this.liveMessage='Command blocked: light unavailable or action unsupported.';this.render();return}
  this.pending=true;this.powerPending=true;this.liveMessage='';this.render();
  try{
    await this._hass.callService(r.domain,r.service,r.data,r.target);
    this.liveMessage='Command accepted by Home Assistant.'+(r.skipped?' '+r.skipped+' unavailable light(s) skipped.':'')+' Device state is reported separately.';
    this.liveDraft={};
  }catch(err){this.liveMessage='Command failed: '+String(err?.message??err);}
  finally{this.pending=false;this.powerPending=false;this.render();}
 }

 pagePath(){return typeof location==='undefined'?'':location.pathname}
 canEdit(){return NexusConfig.allowed(this._hass,this.pagePath())}
 gear(kind,zone='',label='Configure'){
  if(!this.editing&&!(kind==='layout'&&this.canEdit()))return '';
  return '<button type="button" class="cog" data-act="config-open" data-kind="'+esc(kind)+'" data-value="'+esc(zone)+'" aria-label="'+esc(label)+'" title="'+esc(label)+'">⚙</button>';
 }
 async toggleEdit(){
  if(this.pending||this.configBusy)return;
  if(this.editing){this.cancelPanelDrag();this.layoutPreview='auto';this.layoutHistory={};this.resetLayoutConfirm=false;this.panelUndo=null;this.editing=false;this.configDialog=null;this.configStatus='';this.render();return}
  if(!this.canEdit())return;
  this.clearAdjustments();this.inspection=null;this.layoutPreview='auto';this.layoutHistory={};this.resetLayoutConfirm=false;this.panelUndo=null;this.editing=true;this.configStatus='';this.render();
 }
 async openConfig(kind,zone){
  if(this.pending||this.configBusy||this.configDialog||!this.canEdit())return;
  if(kind==='appearance'&&zone&&!this.appearanceIds().includes(zone)||kind==='power-link'&&!this.zones().some(z=>this.controlIds(z).includes(zone)&&C.switchId(zone)))return;
  const fromInspection=this.inspection&&['appearance','power-link'].includes(kind)?this.inspection:null;
  if(fromInspection){this.clearAdjustments();this.inspection=null;}
  if(!this.editing&&!fromInspection&&['layout','power','appearance','power-link'].includes(kind)){this.clearAdjustments();this.editing=true}
  if(!this.editing&&!fromInspection)return;
  if(!['lighting','room','monitor','layout','power','appearance','power-link'].includes(kind)||(kind==='room'&&!this.zones().includes(zone)))return;
  const d={kind,zone,appearanceId:kind==='appearance'?zone:null,returnInspection:fromInspection,userId:this._hass?.user?.id,loading:true,error:'',snapshot:null,draft:NexusConfig.normalize(this.config)};
  this.configDialog=d;this.render();
  try{
    const snapshot=await NexusConfig.load(this._hass,this.pagePath());
    if(this.configDialog!==d||!this._connected)return;
    if(JSON.stringify(NexusConfig.normalize(this.config))!==JSON.stringify(snapshot.settings))throw Error('Dashboard settings changed. Refresh the page before editing.');
    d.snapshot=snapshot;d.draft=JSON.parse(JSON.stringify(snapshot.settings));if(['layout','appearance'].includes(kind))await this.refreshHardware();
  }catch(err){d.error=String(err?.message??err)}
  finally{if(this.configDialog===d){d.loading=false;this.render()}}
 }
 closeConfig(){
  if(this.configBusy)return;
  const d=this.configDialog;this.configDialog=null;if(d?.returnInspection&&this._hass?.user?.id===d.userId)this.inspection=d.returnInspection;this.render();
  if(d)this.all('[data-act="config-open"]').find(b=>b.dataset.kind===d.kind&&b.dataset.value===d.zone&&b.offsetParent!==null)?.focus?.({preventScroll:true});
 }
 lightSelect(zone,current,disabled){
  const ids=NexusLive.ids({...this.config,lights:{[zone]:current}},zone),choices=NexusLive.choices(this._hass).filter(o=>!ids.includes(o.id));
  return '<div class="config-zone"><b>'+esc(this.roomName(zone,true))+'</b><div class="assigned-lights">'+ids.map(id=>'<div class="row"><span>'+esc(this.deviceName(id))+'</span>'+this.btn('config-light-remove','Remove','data-zone="'+esc(zone)+'" data-value="'+esc(id)+'" '+disabled)+'</div>').join('')+'</div><label class="config-label">Add light<select data-config-zone="'+esc(zone)+'" '+disabled+'><option value="">Choose a light</option>'+choices.map(o=>'<option value="'+esc(o.id)+'">'+esc(this.deviceName(o.id,o.name))+'</option>').join('')+'</select></label></div>';
 }
 sensorSelect(zone,d,disabled){
  const ids=NexusLive.sensorIds(d.draft,zone),choices=NexusLive.sensorChoices(this._hass).filter(e=>!ids.includes(e.id));
  return '<div class="config-zone"><h3>Read-only sensors</h3><p class="notice">Temperature, humidity, motion, contact and other sensor entities.</p>'+ids.map(id=>'<div class="row"><span>'+esc(this.deviceName(id))+'</span>'+this.btn('config-sensor-remove','Remove sensor','data-zone="'+esc(zone)+'" data-value="'+esc(id)+'" '+disabled)+'</div>').join('')+'<label class="config-label">Add sensor<select data-config-sensor="'+esc(zone)+'" '+disabled+'><option value="">Choose a sensor</option>'+choices.map(e=>'<option value="'+esc(e.id)+'">'+esc(this.deviceName(e.id,e.name))+'</option>').join('')+'</select></label></div>';
 }
 deviceSelect(zone,d,disabled){
  const ids=NexusLive.deviceIds(d.draft,zone),choices=NexusLive.deviceChoices(this._hass).filter(e=>!ids.includes(e.id)),power=NexusLive.sensorIds(d.draft,zone).filter(id=>id.startsWith('sensor.')&&NexusLive.sensorInfo(this._hass,id)?.kind==='power');
  return '<div class="config-zone"><h3>Switches & climate</h3><p class="notice">Only assign devices you intend to control. For plug power, assign its power sensor above first.</p>'+ids.map(id=>'<div class="feature-item"><div class="row"><span>'+esc(this.deviceName(id))+'</span>'+this.btn('config-device-remove','Remove device','data-zone="'+esc(zone)+'" data-value="'+esc(id)+'" '+disabled)+'</div>'+(id.startsWith('switch.')?'<label class="config-label">Power sensor<select aria-label="Power sensor for '+esc(id)+'" data-config-power="'+esc(id)+'" '+disabled+'><option value="">Not linked</option>'+[...new Set([...power,d.draft.device_power?.[zone]?.[id]].filter(Boolean))].map(s=>'<option value="'+esc(s)+'" '+(d.draft.device_power?.[zone]?.[id]===s?'selected':'')+'>'+esc(this.deviceName(s))+'</option>').join('')+'</select></label>':'')+'</div>').join('')+'<label class="config-label">Add switch or thermostat<select data-config-device="'+esc(zone)+'" '+disabled+'><option value="">Choose device</option>'+choices.map(e=>'<option value="'+esc(e.id)+'">'+esc(this.deviceName(e.id,e.name))+'</option>').join('')+'</select></label></div>';
 }
 graphState(d){if(!d.graph)d.graph={level:d.draft.layout.levels.some(l=>l.id===this.mapLevel)?this.mapLevel:d.draft.layout.levels[0].id,room:'',tool:'move',outline:[],stairFrom:null,views:{},images:{},notice:'',drag:null};const g=d.graph;if(!d.draft.layout.levels.some(l=>l.id===g.level)){g.level=d.draft.layout.levels[0].id;g.room='';g.outline=[]}if(g.room&&!d.draft.layout.rooms.some(r=>r.id===g.room&&r.level===g.level)){g.room='';g.outline=[];if(g.tool==='redraw')g.tool='move'}return g}
 graphView(d){const st=this.graphState(d),rooms=d.draft.layout.rooms.filter(r=>r.level===st.level);if(!st.views[st.level])st.views[st.level]={w:Math.min(1000,Math.max(16,...rooms.map(r=>r.x+r.w+5).filter(Number.isFinite))),h:Math.min(1000,Math.max(12,...rooms.map(r=>r.y+r.h+5).filter(Number.isFinite)))};return st.views[st.level]}
 graphMarkup(d,disabled){
  const g=this.graphState(d),l=d.draft.layout,rooms=l.rooms.filter(r=>r.level===g.level),selected=rooms.find(r=>r.id===g.room),features=(l.features??[]).map((f,i)=>({f,i,r:rooms.find(r=>r.id===f.room)})).filter(v=>v.r);
  const activeLevel=l.levels.find(v=>v.id===g.level),deleteReason=!selected?'Select a room first.':l.rooms.length<=1?'At least one room is required.':NexusLive.ids(d.draft,selected.id).length?'Remove assigned lights before deleting this room.':NexusLive.sensorIds(d.draft,selected.id).length?'Remove assigned sensors before deleting this room.':NexusLive.deviceIds(d.draft,selected.id).length?'Remove assigned switches and thermostats before deleting this room.':(l.hardware_markers??[]).some(m=>m.room===selected.id)?'Remove whole-device assignments first.':(g.outline.length||g.stairFrom||g.markerMove||g.confirmMarker)?'Finish or cancel the current edit first.':'';
  const tools=[['Geometry',[['move','Move','↔'],['resize','Resize','↘'],['rect','Draw room','□'],['outline','Draw outline','◇'],['redraw','Redraw room','✎']]],['Connections',[['door','Doorway','│'],['window','Window','◫'],['divider','Divider','┄'],['stairs','Stairs','↕']]],['Devices',[['markers','Edit devices','✥'],['light','Place light','☼'],['sensor','Place sensor','◇'],['device','Place switch / heating','ϟ'],['hardware','Place whole device','⬡']]]];
  const toolMarkup=tools.map(([name,items])=>'<div class="tool-group"><span class="tool-group-name">'+name+'</span><div class="tool-buttons">'+items.map(([k,n,ico])=>'<button class="action graph-tool" data-act="layout-graph-tool" data-value="'+k+'" aria-pressed="'+(g.tool===k)+'" '+(disabled||(k==='redraw'&&!selected)||(k==='stairs'&&(activeLevel.kind!=='floor'||C.floorLevels(l).length<2))?'disabled':'')+'><span aria-hidden="true">'+ico+'</span>'+esc(n)+'</button>').join('')+'</div></div>').join('');
  const help={move:'Drag a room or device marker to move it. Tap a marker to select it.',markers:'Tap or drag a device marker. For another floor, select a marker and choose Reposition.',resize:'Drag the lower-right corner of a rectangular room.',rect:'Drag from one grid corner to the opposite corner.',outline:'Tap each right-angle corner, then Finish outline.',redraw:'Select a room, tap its new corners, then Finish outline. Its ID stays unchanged.',door:'Drag along a room edge to mark an opening.',window:'Drag along a room edge to mark a window. Link a contact sensor in the openings list below.',sensor:'Choose an assigned or unassigned sensor, then tap inside the room.',device:'Choose a switch or thermostat and tap inside the room.',hardware:'Choose a registered Home Assistant device, then tap inside the room. All its readings share one marker.',divider:'Drag along a room edge to mark an open room divider.',stairs:g.stairFrom?'Choose a different house floor and tap the destination landing.':'Tap a stair landing inside a room, then choose another floor.',light:'Choose an assigned or unassigned light, then tap inside the room to assign and place it.'};
  return '<section class="graph-editor"><div class="graph-pickers"><label>Editing level<select aria-label="Editing level" data-graph="level" '+disabled+'>'+l.levels.map(v=>'<option value="'+esc(v.id)+'" '+(v.id===g.level?'selected':'')+'>'+esc(v.name)+'</option>').join('')+'</select></label><label>Selected room<select aria-label="Selected layout room" data-graph="room" '+disabled+'><option value="">Select room</option>'+rooms.map(r=>'<option value="'+esc(r.id)+'" '+(r.id===g.room?'selected':'')+'>'+esc(r.name)+'</option>').join('')+'</select></label><label>Level type<select aria-label="Editing level type" data-graph="kind" '+(disabled||g.outline.length||g.stairFrom?'disabled':'')+'><option value="floor" '+(activeLevel.kind==='floor'?'selected':'')+'>Floor</option><option value="building" '+(activeLevel.kind==='building'?'selected':'')+'>Detached building</option></select></label></div><div class="graph-tools graph-manage">'+this.btn('layout-add-level','New floor / building',disabled||l.levels.length>=16||g.outline.length||g.stairFrom?'disabled':'')+this.btn('layout-graph-delete-room','Delete room','title="'+esc(deleteReason||'Delete the selected room from the draft')+'" '+(disabled||deleteReason?'disabled':''))+'</div><div class="graph-toolbar">'+toolMarkup+'</div><div class="graph-workspace"><div class="graph-stage"><div class="graph-stage-head"><strong>'+esc(activeLevel.name)+'</strong><span>'+rooms.length+' '+(rooms.length===1?'room':'rooms')+' · '+(activeLevel.kind==='building'?'Building':'Floor')+'</span></div><canvas class="graph-canvas" aria-label="Graphical room layout editor"></canvas><div class="graph-key"><span> <i class="key-room"></i> Room</span><span><i class="key-door"></i> Doorway</span><span><i class="key-window"></i> Window</span><span><i class="key-divider"></i> Divider</span><span><i class="key-stair"></i> Stairs</span><span><i class="key-light"></i> Light</span><span><i class="key-sensor"></i> Sensor</span><span><i class="key-device"></i> Switch/heat</span><span><i class="key-hardware"></i> Whole device</span></div></div><div class="graph-inspector"><div class="graph-inspector-head"><span class="caption">Active tool</span><strong>'+esc(tools.flatMap(t=>t[1]).find(t=>t[0]===g.tool)?.[1]??'Move')+'</strong></div><p class="notice">'+esc(help[g.tool])+'</p><div class="graph-detail"><span>Snap</span><b>'+(['light','sensor','device','hardware','markers','stairs'].includes(g.tool)?'½':'1')+' grid unit</b></div><div class="graph-detail"><span>Selected</span><b>'+esc(selected?.name??'None')+'</b></div>'+this.markerPicker(d,disabled)+this.sensorPicker(d,disabled)+this.devicePicker(d,disabled)+this.hardwarePicker(d,disabled)+this.markerInspector(d,disabled)+'<div class="graph-tools graph-view-tools">'+this.btn('layout-graph-fit','Fit grid',disabled)+this.btn('layout-graph-expand','Expand grid',disabled)+(['outline','redraw'].includes(g.tool)?this.btn('layout-graph-finish','Finish outline',disabled||g.outline.length<4?'disabled':'')+this.btn('layout-graph-undo','Undo corner',disabled||!g.outline.length?'disabled':'')+this.btn('layout-graph-cancel-outline','Cancel outline',disabled||!g.outline.length?'disabled':''):'')+(g.stairFrom?this.btn('layout-graph-cancel-stair','Cancel stair connection',disabled):'')+'</div><p class="graph-status" role="status">'+esc(g.notice||'Draft only · Save configuration to retain changes.')+'</p></div></div><div class="graph-reference"><div class="graph-tools"><label class="graph-upload">Trace image (optional)<input type="file" accept="image/png,image/jpeg,image/webp" data-graph="image" '+disabled+'></label>'+this.btn('layout-graph-clear-image','Remove image',disabled||!g.images[g.level]?'disabled':'')+'</div><p class="caption">Trace images stay in this editor and are never saved or uploaded.</p></div>'+this.stairList(d,disabled)+this.markerList(d,disabled)+this.sensorMarkerList(d,disabled)+this.deviceMarkerList(d,disabled)+this.hardwareMarkerList(d,disabled)+this.featureList(d,features,disabled)+'</section>';
 }
 markerName(ref){
  return this.deviceName(ref.id);
 }
 markerInspector(d,disabled){
  const g=this.graphState(d),l=d.draft.layout;if(!['move','markers'].includes(g.tool))return '';
  const list=NexusConfig.levelMarkers(l,g.level),ref=g.selectedMarker,found=ref&&NexusConfig.marker(l,ref),same=(a,b)=>a&&b&&a.kind===b.kind&&a.room===b.room&&a.id===b.id;
  const options=list.map((m,i)=>'<option value="'+i+'" '+(same(m,ref)?'selected':'')+'>'+esc(this.markerName(m)+' · '+(l.rooms.find(r=>r.id===m.room)?.name??m.room))+'</option>').join('');
  let body='<label class="graph-light-picker">Device marker<select aria-label="Device marker to edit" data-graph="edit-marker" '+(disabled||!list.length?'disabled':'')+'><option value="">Select a marker</option>'+options+'</select></label>';
  if(!found)return body+'<p class="caption">Tap a marker or select it from the list.</p>';
  const whole=ref.kind==='hardware',name=this.markerName(ref),room=l.rooms.find(r=>r.id===ref.room)?.name??ref.room;
  body+='<div class="selected-marker"><span class="caption">Selected device</span><strong>'+esc(name)+'</strong><span class="caption">'+esc(room)+'</span>';
  if(g.markerMove)return body+'<p class="notice">Choose any floor, then tap inside the destination room. Moving to a different room transfers this NEXUS assignment; incompatible links are cleared.</p>'+this.btn('layout-marker-cancel-move','Cancel reposition',disabled)+'</div>';
  if(g.confirmMarker)return body+'<p class="notice">Remove '+esc(name)+' from '+esc(room)+'? Its marker and this room assignment will be removed. Related links in this room may be cleared.</p><div class="graph-tools">'+this.btn('layout-marker-cancel-remove','Keep device',disabled)+this.btn('layout-marker-confirm-remove','Confirm remove from room',disabled)+'</div></div>';
  return body+'<div class="graph-tools">'+this.btn('layout-marker-reposition','Reposition',disabled)+(!whole?this.btn('layout-marker-remove','Remove from map',disabled):'')+this.btn('layout-marker-unassign','Remove from room',disabled)+'</div><p class="caption">'+(whole?'Whole-device assignment and its marker are the same; individual entity assignments remain untouched.':'Removing from map keeps the room assignment. Removing from room also removes its marker and incompatible links.')+'</p></div>';
 }
 selectMarker(d,ref){
  const g=this.graphState(d);if(!NexusConfig.marker(d.draft.layout,ref))return false;
  g.selectedMarker={kind:ref.kind,room:ref.room,id:ref.id};g.room=ref.room;g.confirmMarker=false;g.markerMove=false;g.tool='markers';return true;
 }
 applyMarker(d,action,target){
  const g=this.graphState(d),ref=g.selectedMarker;if(!ref)throw Error('Select a device marker first.');
  const before=d.draft;
  d.draft=NexusConfig.editMarker(before,ref,action,target);
  if(action==='move'){
    const transferred=ref.room!==target.room;g.selectedMarker={...ref,room:target.room};g.room=target.room;g.markerMove=false;g.confirmMarker=false;
    g.notice=transferred?'Device moved and reassigned in draft. Any incompatible room links are cleared.':'Device marker moved in draft.';
  }else{g.selectedMarker=null;g.markerMove=false;g.confirmMarker=false;g.notice=action==='unassign'||ref.kind==='hardware'?'Device removed from room in draft.':'Device marker removed; room assignment unchanged.'}
 }
 featureList(d,features,disabled){
  if(!features.length)return '';
  return '<div class="graph-marks"><h3>Openings and dividers</h3>'+features.map(({f,i,r})=>{
    const label={door:'Doorway',window:'Window',divider:'Divider'}[f.kind],choices=NexusLive.sensorIds(d.draft,r.id).filter(id=>id===f.sensor||NexusLive.sensorInfo(this._hass,id)?.contact);
    return '<div class="feature-item"><div class="row"><span>'+esc(label+' · '+r.name+' · '+f.a.join(',')+' → '+f.b.join(','))+'</span>'+this.btn('layout-graph-remove-mark','Remove','data-value="'+i+'" '+disabled)+'</div>'+(['door','window'].includes(f.kind)?'<label class="graph-light-picker">Contact sensor<select aria-label="Contact sensor for '+esc(label)+'" data-graph="contact" data-feature="'+i+'" '+disabled+'><option value="">Not linked</option>'+choices.map(id=>'<option value="'+esc(id)+'" '+(f.sensor===id?'selected':'')+'>'+esc(this.deviceName(id))+'</option>').join('')+'</select></label>':'')+'</div>';
  }).join('')+'</div>';
 }
 placementOptions(d,kind,room){
  const ids=kind==='light'?NexusLive.ids:kind==='sensor'?NexusLive.sensorIds:NexusLive.deviceIds,choices=kind==='light'?NexusLive.choices:kind==='sensor'?NexusLive.sensorChoices:NexusLive.deviceChoices;
  const assigned=ids(d.draft,room),all=choices(this._hass),elsewhere=new Set(d.draft.layout.rooms.filter(r=>r.id!==room).flatMap(r=>ids(d.draft,r.id)));
  return {assigned:assigned.map(id=>all.find(e=>e.id===id)??{id,name:id}),unassigned:all.filter(e=>!assigned.includes(e.id)&&!elsewhere.has(e.id))};
 }
 placementCombo(kind,label,assigned,unassigned,selected,disabled){
  const options=[...assigned,...unassigned],chosen=options.find(o=>o.id===selected);
  const rows=(items,group)=>items.length?'<div class="placement-group" data-placement-group><span>'+esc(group)+'</span>'+items.map((o,i)=>'<button type="button" role="option" id="place-'+kind+'-'+(group==='Assigned'?0:1)+'-'+i+'" data-act="placement-choice" data-kind="'+kind+'" data-value="'+esc(o.id)+'" aria-selected="'+(o.id===selected)+'" data-filter="'+esc((this.deviceName(o.id,o.name)+' '+o.name+' '+(o.model??'')+' '+o.id).toLowerCase())+'">'+this.iconMarkup(o.id)+'<span>'+esc(this.deviceName(o.id,o.name)+(o.model?' · '+o.model:''))+'</span></button>').join('')+'</div>':'';
  return '<div class="graph-light-picker placement-combo" data-combo="'+kind+'"><label for="place-'+kind+'">'+esc(label)+'</label><div class="placement-field"><input id="place-'+kind+'" role="combobox" type="search" autocomplete="off" aria-autocomplete="list" aria-expanded="false" aria-controls="options-'+kind+'" data-placement-search="'+kind+'" data-selected-name="'+esc(chosen?this.deviceName(chosen.id,chosen.name)+(chosen.model?' · '+chosen.model:''):'')+'" placeholder="Search or choose…" value="'+esc(chosen?this.deviceName(chosen.id,chosen.name)+(chosen.model?' · '+chosen.model:''):'')+'" '+disabled+'>'+this.btn('placement-open','⌄','data-kind="'+kind+'" aria-label="Open '+esc(label.toLowerCase())+' choices" '+disabled)+'</div><div id="options-'+kind+'" class="placement-options" role="listbox" hidden>'+rows(assigned,'Assigned')+rows(unassigned,'Unassigned')+'<p data-placement-empty hidden>No matching devices</p></div></div>';
 }
 openPlacement(input,reset=false){
  if(!input||input.disabled)return;const wrap=input.closest('.placement-combo'),list=wrap.querySelector('.placement-options');
  if(reset&&list.hidden){input.value='';input.focus()}
  list.hidden=false;input.setAttribute('aria-expanded','true');this.filterPlacement(input);
 }
 closePlacement(wrap){
  if(!wrap)return;const input=wrap.querySelector('[data-placement-search]');wrap.querySelector('.placement-options').hidden=true;input.value=input.dataset.selectedName;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');
 }
 filterPlacement(input){
  const wrap=input.closest('.placement-combo'),list=wrap.querySelector('.placement-options'),q=input.value.trim().toLowerCase();list.hidden=false;input.setAttribute('aria-expanded','true');
  for(const o of list.querySelectorAll('[role=option]'))o.hidden=!o.dataset.filter.includes(q);
  for(const group of list.querySelectorAll('[data-placement-group]'))group.hidden=![...group.querySelectorAll('[role=option]')].some(o=>!o.hidden);
  list.querySelector('[data-placement-empty]').hidden=!!list.querySelector('[role=option]:not([hidden])');input.removeAttribute('aria-activedescendant');
  for(const o of list.querySelectorAll('[role=option]'))o.classList.remove('keyboard-active');
 }
 placementKey(e){
  const input=e.target.closest?.('[data-placement-search]');if(!input)return;const wrap=input.closest('.placement-combo'),list=wrap.querySelector('.placement-options');
  if(e.key==='Escape'){if(!list.hidden){e.preventDefault();e.stopPropagation();this.closePlacement(wrap)}return}
  if(e.key==='Tab'){this.closePlacement(wrap);return}
  if(!['ArrowDown','ArrowUp','Enter'].includes(e.key))return;
  e.preventDefault();if(list.hidden){this.openPlacement(input,true);return}
  const options=[...list.querySelectorAll('[role=option]:not([hidden])')],i=options.findIndex(o=>o.classList.contains('keyboard-active'));if(!options.length)return;
  if(e.key==='Enter'){(options[i]??options[0]).click();return}
  const next=options[i<0?(e.key==='ArrowDown'?0:options.length-1):(i+(e.key==='ArrowDown'?1:-1)+options.length)%options.length];options.forEach(o=>o.classList.toggle('keyboard-active',o===next));input.setAttribute('aria-activedescendant',next.id);next.scrollIntoView({block:'nearest'});
 }
 entityPlacementPicker(d,disabled,kind){
  const g=this.graphState(d);if(g.tool!==kind)return '';
  const {assigned,unassigned}=this.placementOptions(d,kind,g.room),key=kind+'Id',options=[...assigned,...unassigned],label=kind==='light'?'Light':kind==='sensor'?'Sensor':'Device';
  if(!options.some(o=>o.id===g[key]))g[key]=assigned[0]?.id??'';
  return this.placementCombo(kind,label+' to place',assigned,unassigned,g[key],disabled||!g.room||!options.length?'disabled':'')+'<p class="notice">'+(!g.room?'Select a room first.':g[key]&&unassigned.some(o=>o.id===g[key])?'Placing this entity will assign it to the room.':'Choose an entity and tap inside the room.')+'</p>';
 }
 hardwarePicker(d,disabled){
  const g=this.graphState(d);if(g.tool!=='hardware')return '';
  const markers=d.draft.layout.hardware_markers??[],current=markers.filter(m=>m.room===g.room),other=new Set(markers.filter(m=>m.room!==g.room).map(m=>m.device_id));
  const assigned=current.map(m=>this.hardware(m.device_id)??{id:m.device_id,name:'Registered device'}),unassigned=(this.hardwareRegistry??[]).filter(v=>!other.has(v.id)&&!assigned.some(a=>a.id===v.id)),options=[...assigned,...unassigned];
  if(!options.some(o=>o.id===g.hardwareId))g.hardwareId=assigned[0]?.id??'';
  return this.placementCombo('hardware','Whole device to place',assigned,unassigned,g.hardwareId,disabled||!g.room||!options.length?'disabled':'')+'<p class="notice">'+esc(this.registryError||'One marker per device. This does not change Home Assistant areas. Supported registered switches and climate controls appear automatically.')+'</p>';
 }
 hardwareMarkerList(d,disabled){
  const g=this.graphState(d),l=d.draft.layout,items=(l.hardware_markers??[]).map((m,i)=>({m,i,r:l.rooms.find(r=>r.id===m.room)})).filter(v=>v.r?.level===g.level);
  return items.length?'<div class="graph-marks"><h3>Whole-device assignments</h3>'+items.map(({m,i,r})=>'<div class="row"><span>'+esc('H'+(i+1)+' · '+r.name+' · '+(this.deviceName(m.device_id)))+'</span>'+this.btn('layout-graph-remove-hardware','Remove device assignment','data-value="'+i+'" '+disabled)+'</div>').join('')+'</div>':'';
 }
 devicePicker(d,disabled){return this.entityPlacementPicker(d,disabled,'device')}
 deviceMarkerList(d,disabled){
  const g=this.graphState(d),l=d.draft.layout,items=(l.device_markers??[]).map((m,i)=>({m,i,r:l.rooms.find(r=>r.id===m.room)})).filter(v=>v.r?.level===g.level);
  return items.length?'<div class="graph-marks"><h3>Switch and climate markers</h3>'+items.map(({m,i,r})=>'<div class="row"><span>'+esc('D'+(i+1)+' · '+r.name+' · '+(this.deviceName(m.entity_id)))+'</span>'+this.btn('layout-graph-remove-device','Remove device marker','data-value="'+i+'" '+disabled)+'</div>').join('')+'</div>':'';
 }
 sensorPicker(d,disabled){return this.entityPlacementPicker(d,disabled,'sensor')}
 sensorMarkerList(d,disabled){
  const g=this.graphState(d),l=d.draft.layout,items=(l.sensor_markers??[]).map((m,i)=>({m,i,r:l.rooms.find(r=>r.id===m.room)})).filter(v=>v.r?.level===g.level);
  return items.length?'<div class="graph-marks"><h3>Sensor markers</h3>'+items.map(({m,i,r})=>'<div class="row"><span>'+esc('S'+(i+1)+' · '+r.name+' · '+(this.deviceName(m.entity_id)))+'</span>'+this.btn('layout-graph-remove-sensor','Remove sensor marker','data-value="'+i+'" '+disabled)+'</div>').join('')+'</div>':'';
 }
 markerPicker(d,disabled){return this.entityPlacementPicker(d,disabled,'light')}
 markerList(d,disabled){
  const g=this.graphState(d),l=d.draft.layout,items=(l.markers??[]).map((m,i)=>({m,i,r:l.rooms.find(r=>r.id===m.room)})).filter(v=>v.r?.level===g.level);
  return items.length?'<div class="graph-marks"><h3>Light markers</h3>'+items.map(({m,i,r})=>'<div class="row"><span>'+esc((i+1)+' · '+r.name+' · '+(this.deviceName(m.entity_id)))+'</span>'+this.btn('layout-graph-remove-light','Remove marker','data-value="'+i+'" '+disabled)+'</div>').join('')+'</div>':'';
 }
 stairList(d,disabled){
  const g=this.graphState(d),l=d.draft.layout,items=(l.stairs??[]).map((s,i)=>({s,i,a:l.rooms.find(r=>r.id===s.from.room),b:l.rooms.find(r=>r.id===s.to.room)})).filter(({a,b})=>a&&b&&(a.level===g.level||b.level===g.level));
  if(!items.length)return '';const name=r=>r.name+' ('+(l.levels.find(v=>v.id===r.level)?.name??'Floor')+')';
  return '<div class="graph-marks"><h3>Stair connections</h3>'+items.map(({i,a,b})=>'<div class="row"><span>'+esc(name(a)+' ↔ '+name(b))+'</span>'+this.btn('layout-graph-remove-stair','Remove stairs','data-value="'+i+'" '+disabled)+'</div>').join('')+'</div>';
 }
 graphRender(){const old=this.q('.config-dialog')?.scrollTop??0;this.render();const dialog=this.q('.config-dialog');if(dialog)dialog.scrollTop=old}
 ensureRoomDeletable(d,id){
  const l=d.draft.layout;if(!l.rooms.some(r=>r.id===id))throw Error('Select a room first.');
  if(l.rooms.length<=1)throw Error('At least one room is required.');
  if(NexusLive.ids(d.draft,id).length)throw Error('Remove assigned lights before deleting this room.');
  if(NexusLive.sensorIds(d.draft,id).length)throw Error('Remove assigned sensors before deleting this room.');
  if(NexusLive.deviceIds(d.draft,id).length)throw Error('Remove assigned switches and thermostats before deleting this room.');
  if((l.hardware_markers??[]).some(m=>m.room===id))throw Error('Remove whole-device assignments first.');if(d.graph?.outline.length||d.graph?.stairFrom||d.graph?.markerMove||d.graph?.confirmMarker)throw Error('Finish or cancel the current edit first.');
 }
 requestRoomDelete(d,id){
  this.ensureRoomDeletable(d,id);d.confirmDelete=id;d.confirmScroll=this.q('.config-dialog')?.scrollTop??0;this.render();this.q('[data-act=layout-delete-cancel]')?.focus();
 }
 confirmRoomDelete(d,yes){
  const id=d.confirmDelete;if(!id)return;const scroll=d.confirmScroll??0;delete d.confirmDelete;delete d.confirmScroll;
  if(yes){try{this.deleteLayoutRoom(d,id);this.graphState(d).notice='Room deleted from draft. Cancel configuration to discard changes.'}catch(err){d.error=String(err?.message??err)}}
  this.render();const dialog=this.q('.config-dialog');if(dialog)dialog.scrollTop=scroll;this.q('[data-act=layout-graph-delete-room]')?.focus({preventScroll:true});
 }
 deleteLayoutRoom(d,id){
  this.ensureRoomDeletable(d,id);const l=d.draft.layout;
  if(d.graph?.room===id){d.graph.room='';d.graph.tool='move';d.graph.drag=null}
  l.rooms=l.rooms.filter(r=>r.id!==id);if(l.markers)l.markers=l.markers.filter(m=>m.room!==id);if(l.sensor_markers)l.sensor_markers=l.sensor_markers.filter(m=>m.room!==id);if(l.device_markers)l.device_markers=l.device_markers.filter(m=>m.room!==id);if(l.hardware_markers)l.hardware_markers=l.hardware_markers.filter(m=>m.room!==id);if(l.features)l.features=l.features.filter(f=>f.room!==id);if(l.stairs)l.stairs=l.stairs.filter(s=>s.from.room!==id&&s.to.room!==id);
 }
 graphAction(a,v){
  const d=this.configDialog;if(!d||d.kind!=='layout'||this.configBusy||!d.snapshot)return;const g=this.graphState(d),l=d.draft.layout;g.notice='';
  try{
   if(a==='layout-graph-tool'){if((g.outline.length||g.stairFrom)&&v!==g.tool)throw Error('Finish or cancel the current drawing first.');if(!['move','markers','resize','rect','outline','redraw','door','window','divider','stairs','light','sensor','device','hardware'].includes(v))return;g.tool=v;g.outline=[];g.drag=null;g.markerMove=false;g.confirmMarker=false;if(!['move','markers'].includes(v))g.selectedMarker=null}
   else if(a==='layout-marker-reposition'){if(g.selectedMarker){g.markerMove=true;g.confirmMarker=false;g.notice='Tap a destination inside a room.'}}
   else if(a==='layout-marker-cancel-move'){g.markerMove=false;const r=d.draft.layout.rooms.find(r=>r.id===g.selectedMarker?.room);if(r){g.level=r.level;g.room=r.id}g.notice='Reposition canceled.'}
   else if(a==='layout-marker-remove'){this.applyMarker(d,'remove')}
   else if(a==='layout-marker-unassign'){if(g.selectedMarker){g.confirmMarker=true;g.markerMove=false}}
   else if(a==='layout-marker-cancel-remove'){g.confirmMarker=false}
   else if(a==='layout-marker-confirm-remove'){if(g.confirmMarker)this.applyMarker(d,'unassign')}
   else if(a==='layout-graph-delete-room'){const r=l.rooms.find(r=>r.id===g.room&&r.level===g.level);if(!r)throw Error('Select a room first.');return this.requestRoomDelete(d,r.id)}
   else if(a==='layout-graph-cancel-stair'){g.stairFrom=null;g.tool='move';g.notice='Stair connection canceled.'}
   else if(a==='layout-graph-remove-hardware'){const i=Number(v);if(Number.isInteger(i)&&i>=0&&i<(l.hardware_markers??[]).length)l.hardware_markers.splice(i,1);g.notice='Whole-device assignment removed from draft.'}
   else if(a==='layout-graph-remove-light'){const i=Number(v);if(Number.isInteger(i)&&i>=0&&i<(l.markers??[]).length)l.markers.splice(i,1);g.notice='Marker removed; light assignment unchanged.'}
   else if(a==='layout-graph-remove-device'){const i=Number(v);if(Number.isInteger(i)&&i>=0&&i<(l.device_markers??[]).length)l.device_markers.splice(i,1);g.notice='Device marker removed; assignment unchanged.'}
   else if(a==='layout-graph-remove-sensor'){const i=Number(v);if(Number.isInteger(i)&&i>=0&&i<(l.sensor_markers??[]).length)l.sensor_markers.splice(i,1);g.notice='Sensor marker removed; assignment unchanged.'}
   else if(a==='layout-graph-remove-stair'){const i=Number(v);if(Number.isInteger(i)&&i>=0&&i<(l.stairs??[]).length)l.stairs.splice(i,1)}
   else if(a==='layout-graph-fit'){delete g.views[g.level]}
   else if(a==='layout-graph-expand'){const view=this.graphView(d);view.w=Math.min(1000,Math.ceil(view.w*1.5));view.h=Math.min(1000,Math.ceil(view.h*1.5))}
   else if(a==='layout-graph-undo')g.outline.pop();
   else if(a==='layout-graph-cancel-outline'){g.outline=[];g.tool='move'}
   else if(a==='layout-graph-clear-image')delete g.images[g.level];
   else if(a==='layout-graph-remove-mark'){const i=Number(v);if(Number.isInteger(i)&&i>=0&&i<(l.features??[]).length)l.features.splice(i,1)}
   else if(a==='layout-graph-finish'){
    if(!['outline','redraw'].includes(g.tool))return;
    const shape=C.shapeFromPoints(g.outline),next=JSON.parse(JSON.stringify(l));
    let r=next.rooms.find(r=>r.id===g.room&&r.level===g.level);
    if(g.tool==='redraw'){if(!r)throw Error('Select a room to redraw.');Object.assign(r,shape)}
    else{r={id:C.nextId(next.rooms,'room'),name:'New room',level:g.level,...shape};next.rooms.push(r)}
    d.draft.layout=C.layout({layout:next});g.room=r.id;g.outline=[];g.tool='move';g.notice='Room outline saved in draft.';
   }
  }catch(err){g.notice=String(err?.message??err)}if(g.selectedMarker&&!NexusConfig.marker(d.draft.layout,g.selectedMarker)){g.selectedMarker=null;g.markerMove=false;g.confirmMarker=false}this.graphRender();
 }
 async graphInput(e){
  const key=e.target.dataset.graph,d=this.configDialog;if(!key||!d||d.kind!=='layout'||this.configBusy)return false;
  const g=this.graphState(d),value=e.target.value;
  if(key==='level'){if(g.outline.length){g.notice='Finish or cancel the current outline first.';this.graphRender();return true}if(d.draft.layout.levels.some(l=>l.id===value)){if(g.stairFrom&&d.draft.layout.levels.find(l=>l.id===value).kind!=='floor'){g.notice='Choose a house floor, not a detached building.';this.graphRender();return true}g.level=value;g.room='';g.outline=[];g.drag=null;if(!g.markerMove){g.selectedMarker=null;g.confirmMarker=false}g.tool=g.stairFrom?'stairs':g.markerMove?'markers':'move';g.notice=g.stairFrom?'Tap the destination landing inside a room.':g.markerMove?'Tap inside a destination room.':'';this.graphRender()}}
  else if(key==='kind'){if(!g.outline.length&&!g.stairFrom&&['floor','building'].includes(value)){const active=d.draft.layout.levels.find(l=>l.id===g.level);if(active){active.kind=value;this.graphRender()}}}
  else if(key==='room'){if(g.outline.length){g.notice='Finish or cancel the current outline first.';this.graphRender();return true}g.room=value;g.outline=[];g.notice='';this.graphRender()}
  else if(key==='edit-marker'){const ref=value!==''?NexusConfig.levelMarkers(d.draft.layout,g.level)[Number(value)]:null;if(ref)this.selectMarker(d,ref);else{g.selectedMarker=null;g.confirmMarker=false;g.markerMove=false}this.graphRender()}
  else if(key==='contact'){
   const i=Number(e.target.dataset.feature),next=JSON.parse(JSON.stringify(d.draft.layout)),f=next.features?.[i];
   try{if(!f||!['door','window'].includes(f.kind))throw Error('Choose an existing door or window.');
    if(value){if(!NexusLive.sensorIds(d.draft,f.room).includes(value)||!NexusLive.sensorInfo(this._hass,value)?.contact)throw Error('Assign a compatible contact sensor to this room first.');f.sensor=value}else delete f.sensor;
    d.draft.layout=C.layout({layout:next});g.notice=value?'Contact sensor linked in draft.':'Contact sensor unlinked in draft.';
   }catch(err){g.notice=String(err?.message??err)}this.graphRender();
  }
  else if(['light','sensor','device'].includes(key)){const {assigned,unassigned}=this.placementOptions(d,key,g.room);if([...assigned,...unassigned].some(o=>o.id===value)){g[key+'Id']=value;g.notice='Tap inside the selected room.';this.graphRender()}else if(!value){g[key+'Id']='';this.graphRender()}}
  else if(key==='hardware'){if(!value||this.hardware(value)||(d.draft.layout.hardware_markers??[]).some(m=>m.room===g.room&&m.device_id===value)){g.hardwareId=value;g.notice='Tap inside the selected room.';this.graphRender()}}
  else if(key==='image'){
   const file=e.target.files?.[0],level=g.level;if(!file)return true;
   if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>8*1024*1024){g.notice='Select a PNG, JPEG or WebP image no larger than 8 MB.';this.graphRender();return true}
   const url=URL.createObjectURL(file);try{const img=new Image();img.src=url;await img.decode();
    if(this.configDialog!==d||this.configBusy)return true;
    if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth>8192||img.naturalHeight>8192)throw Error('Image dimensions must be 8192 pixels or smaller.');
    const view=g.views[level]??{w:16,h:12},scale=Math.min(view.w/img.naturalWidth,view.h/img.naturalHeight);
    g.images[level]={img,w:img.naturalWidth*scale,h:img.naturalHeight*scale};g.notice='Trace image loaded locally.';this.graphRender();
   }catch(err){if(this.configDialog===d){g.notice=String(err?.message??err);this.graphRender()}}finally{URL.revokeObjectURL(url)}
  }return true;
 }
 setupGraph(){
  const canvas=this.q('.graph-canvas');if(!canvas)return;
  for(const type of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,e=>this.graphPointer(e,canvas));
 }
 graphPointer(e,canvas){
  const d=this.configDialog;if(!d||d.kind!=='layout'||!d.snapshot||this.configBusy||!canvas._grid)return;
  const g=this.graphState(d),l=d.draft.layout,view=this.graphView(d),b=canvas.getBoundingClientRect(),p=canvas._grid;
  const raw=[(e.clientX-b.left-p.ox)/p.scale,(e.clientY-b.top-p.oy)/p.scale],pt=[C.clamp(Math.round(raw[0]),0,view.w),C.clamp(Math.round(raw[1]),0,view.h)];
  if(e.type==='pointerdown'){
   if(e.button!==0||g.drag)return;e.preventDefault();const open=this.q('.placement-options:not([hidden])');if(open){this.closePlacement(open.closest('.placement-combo'));return;}
   try{C.layout({layout:l})}catch(err){g.notice='Correct the numeric layout first: '+err.message;this.drawGraph();return}
   if(raw[0]<-.5||raw[1]<-.5||raw[0]>view.w+.5||raw[1]>view.h+.5)return;
   if(['move','markers'].includes(g.tool)){
    if(g.markerMove&&g.selectedMarker){
      try{const [x,y]=raw.map(v=>Math.round(v*2)/2),dest=l.rooms.find(r=>r.level===g.level&&C.interior(r,x,y));if(!dest)throw Error('Place the marker inside a room.');this.applyMarker(d,'move',{room:dest.id,x,y})}catch(err){g.notice=String(err?.message??err)}this.graphRender();return;
    }
    const hit=NexusConfig.levelMarkers(l,g.level).map(m=>({...m,d:Math.hypot((m.x-raw[0])*p.scale,(m.y-raw[1])*p.scale)})).filter(m=>m.d<=15).sort((a,b)=>a.d-b.d)[0];
    if(hit){this.selectMarker(d,hit);g.drag={id:e.pointerId,tool:'marker',ref:g.selectedMarker,start:[hit.x,hit.y],end:[hit.x,hit.y],rawStart:raw,pixelScale:p.scale};try{canvas.setPointerCapture(e.pointerId)}catch{}this.drawGraph();return}
    if(g.tool==='markers'){g.selectedMarker=null;g.confirmMarker=false;g.notice='Tap a device marker to select it.';this.graphRender();return}
    g.selectedMarker=null;g.confirmMarker=false;
   }
   if(['device','sensor','light','hardware'].includes(g.tool)){
    try{
      const kind=g.tool,whole=kind==='hardware',label=whole?'Whole device':kind[0].toUpperCase()+kind.slice(1),hit=l.rooms.find(r=>r.level===g.level&&C.interior(r,...raw));
      if(hit&&hit.id!==g.room){g.room=hit.id;g[kind+'Id']='';g.notice='Selected '+hit.name+'. Choose a '+label.toLowerCase()+' and tap to place it.';this.graphRender();return}
      const r=l.rooms.find(r=>r.id===g.room&&r.level===g.level),id=g[kind+'Id'];
      if(!r||!id)throw Error('Choose a room and '+label.toLowerCase()+' first.');
      const {assigned,unassigned}=whole?{assigned:(l.hardware_markers??[]).filter(m=>m.room===r.id).map(m=>({id:m.device_id})),unassigned:(this.hardwareRegistry??[]).filter(v=>!(l.hardware_markers??[]).some(m=>m.device_id===v.id))}:this.placementOptions(d,kind,r.id);
      if(![...assigned,...unassigned].some(o=>o.id===id))throw Error('Choose an entity available for this room.');
      const [x,y]=raw.map(x=>Math.round(x*2)/2);if(!C.interior(r,x,y))throw Error('Place the '+label.toLowerCase()+' inside the selected room.');
      const next=JSON.parse(JSON.stringify(l)),field=whole?'hardware_markers':kind==='light'?'markers':kind+'_markers',idKey=whole?'device_id':'entity_id',markers=next[field]??[],i=markers.findIndex(m=>m.room===r.id&&m[idKey]===id),m={room:r.id,[idKey]:id,x:x-r.x,y:y-r.y};
      if(i<0)markers.push(m);else markers[i]={...markers[i],...m};next[field]=markers;
      const checked=C.layout({layout:next});
      if(!whole&&!assigned.some(o=>o.id===id)){
        const key=kind==='light'?'lights':kind==='sensor'?'sensors':'devices',mapping=kind==='light'?NexusLive.mappings:kind==='sensor'?NexusLive.sensorMappings:NexusLive.deviceMappings;
        d.draft[key]=mapping({...d.draft,[key]:{...d.draft[key],[r.id]:[...assigned.map(o=>o.id),id]}});
      }
      d.draft.layout=checked;g.notice=label+' marker placed in draft.';
    }catch(err){g.notice=String(err?.message??err)}this.graphRender();return;
   }
   if(g.tool==='stairs'){
    try{
      if(l.levels.find(v=>v.id===g.level)?.kind!=='floor')throw Error('Stairs connect house floors only.');
      const p=raw.map(x=>Math.round(x*2)/2),end=C.stairEndpoint(l.rooms,g.level,...p);
      if(!g.stairFrom){g.stairFrom=end;g.notice='First landing placed. Select another floor.'}
      else{const next=JSON.parse(JSON.stringify(l));(next.stairs??=[]).push({from:g.stairFrom,to:end});d.draft.layout=C.layout({layout:next});g.stairFrom=null;g.tool='move';g.notice='Stair connection added to draft.'}
    }catch(err){g.notice=String(err?.message??err)}this.graphRender();return;
   }
   if(['outline','redraw'].includes(g.tool)){
    const prev=g.outline.at(-1);if(g.tool==='redraw'&&!l.rooms.some(r=>r.id===g.room&&r.level===g.level)){g.notice='Select a room to redraw.';this.drawGraph();return}
    if(g.outline.length>=4&&pt[0]===g.outline[0][0]&&pt[1]===g.outline[0][1]){this.graphAction('layout-graph-finish');return}
    if(prev&&((prev[0]===pt[0]&&prev[1]===pt[1])||(prev[0]!==pt[0]&&prev[1]!==pt[1]))){g.notice='Choose a different corner on the same horizontal or vertical line.';this.drawGraph();return}
    if(g.outline.length>=32){g.notice='Maximum 32 corners; finish the outline.';this.drawGraph();return}
    g.outline.push(pt);g.notice='';this.graphRender();return;
   }
   let r=null;
   if(g.tool==='move'||g.tool==='resize'){
    const peers=l.rooms.filter(r=>r.level===g.level);
    if(g.tool==='resize')r=peers.find(r=>r.id===g.room&&!r.points&&Math.abs(raw[0]-r.x-r.w)<=Math.max(.7,12/p.scale)&&Math.abs(raw[1]-r.y-r.h)<=Math.max(.7,12/p.scale));
    if(!r)r=peers.find(r=>C.contains(C.corners(r),...raw));
    if(!r){g.room='';this.graphRender();return}g.room=r.id;
    if(g.tool==='resize'&&r.points){g.notice='Use Redraw room for an irregular outline.';this.graphRender();return}
   }
   g.drag={id:e.pointerId,start:pt,end:pt,room:r?.id,tool:g.tool};try{canvas.setPointerCapture(e.pointerId)}catch{}this.drawGraph();return;
  }
  if(!g.drag||g.drag.id!==e.pointerId)return;
  if(e.type==='pointercancel'||e.type==='lostpointercapture'){const marker=g.drag.tool==='marker';g.drag=null;if(marker)this.graphRender();else this.drawGraph();return}
  if(g.drag.tool==='marker'){
    const drag=g.drag,dx=raw[0]-drag.rawStart[0],dy=raw[1]-drag.rawStart[1];drag.end=[Math.round((drag.start[0]+dx)*2)/2,Math.round((drag.start[1]+dy)*2)/2];this.drawGraph();if(e.type!=='pointerup')return;
    g.drag=null;
    try{if(Math.hypot(dx,dy)*drag.pixelScale>=5){const [x,y]=drag.end,dest=l.rooms.find(r=>r.level===g.level&&C.interior(r,x,y));if(!dest)throw Error('Place the marker inside a room.');this.applyMarker(d,'move',{room:dest.id,x,y})}else g.notice='Device selected. Drag it, reposition it or remove it.';}catch(err){g.notice=String(err?.message??err)}this.graphRender();return;
  }
  g.drag.end=pt;this.drawGraph();if(e.type!=='pointerup')return;
  const drag=g.drag;g.drag=null;
  try{
   const next=JSON.parse(JSON.stringify(l)),[x,y]=drag.start,[X,Y]=drag.end,dx=X-x,dy=Y-y;
   const r=next.rooms.find(r=>r.id===drag.room);let id=r?.id;
   if(drag.tool==='move'&&r){r.x+=dx;r.y+=dy}
   else if(drag.tool==='resize'&&r){r.w+=dx;r.h+=dy}
   else if(drag.tool==='rect'){if(!dx||!dy)throw Error('Draw a rectangle at least one grid unit wide and deep.');id=C.nextId(next.rooms,'room');next.rooms.push({id,name:'New room',level:g.level,x:Math.min(x,X),y:Math.min(y,Y),w:Math.abs(dx),h:Math.abs(dy)})}
   else if(['door','window','divider'].includes(drag.tool)){const mark=C.featureFromLine(next.rooms,g.level,drag.start,drag.end,drag.tool);(next.features??=[]).push(mark)}
   d.draft.layout=C.layout({layout:next});if(id)g.room=id;g.notice='Draft updated.';
  }catch(err){g.notice=String(err?.message??err)}
  this.graphRender();
 }
 drawGraph(){
  const canvas=this.q('.graph-canvas'),d=this.configDialog;if(!canvas||!d||d.kind!=='layout')return;const a=this.canvas(canvas);if(!a)return;
  const [ctx,w,h]=a,g=this.graphState(d),v=this.graphView(d),scale=Math.max(.1,Math.min((w-24)/v.w,(h-24)/v.h)),ox=(w-v.w*scale)/2,oy=(h-v.h*scale)/2,at=(x,y)=>[ox+x*scale,oy+y*scale];canvas._grid={scale,ox,oy};
  ctx.fillStyle='#081723';ctx.fillRect(0,0,w,h);const bg=g.images[g.level];if(bg){ctx.save();ctx.globalAlpha=.42;ctx.drawImage(bg.img,ox,oy,bg.w*scale,bg.h*scale);ctx.restore()}
  function line(p,q,color,width=1,dash=[]){ctx.beginPath();ctx.setLineDash(dash);ctx.moveTo(...at(...p));ctx.lineTo(...at(...q));ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();ctx.setLineDash([])}
  function poly(points,fill,stroke){ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(...at(...p)):ctx.moveTo(...at(...p)));ctx.closePath();ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=1.5;ctx.stroke()}
  const step=Math.max(1,Math.ceil(12/scale));for(let x=0;x<=v.w;x+=step)line([x,0],[x,v.h],x%(step*5)===0?'#365b6b':'#1b3847');for(let y=0;y<=v.h;y+=step)line([0,y],[v.w,y],y%(step*5)===0?'#365b6b':'#1b3847');
  ctx.strokeStyle='#436b7b';ctx.lineWidth=1;ctx.strokeRect(ox,oy,v.w*scale,v.h*scale);
  const rooms=d.draft.layout.rooms.filter(r=>r.level===g.level&&[r.x,r.y,r.w,r.h].every(Number.isFinite)&&r.w>0&&r.h>0);
  ctx.font='600 11px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
  for(const r of rooms){const selected=r.id===g.room;ctx.save();if(selected){ctx.shadowColor='#61e6ef';ctx.shadowBlur=7}poly(C.corners(r),selected?'#20586d':'#214b605d',selected?'#a3f4ff':'#71a0b3');ctx.restore();const b=C.parts(r).sort((a,b)=>b.w*b.h-a.w*a.h)[0]??r;const name=r.name.slice(0,26);ctx.fillStyle='#e0f5ff';ctx.fillText(name,...at(b.x+b.w/2,b.y+b.h/2),Math.max(12,b.w*scale-4));if(selected&&!r.points){const p=at(r.x+r.w,r.y+r.h);ctx.fillStyle='#9df4ff';ctx.fillRect(p[0]-5,p[1]-5,10,10)}}
  try{for(const e of C.wallSegments(rooms,d.draft.layout.features??[]))if(e.kind!=='wall')line(e.a,e.b,e.kind==='door'?'#ffdb8c':e.kind==='window'?'#7edfff':'#ff8b9a',3,e.kind==='divider'?[5,4]:[])}catch{}
  for(const link of d.draft.layout.stairs??[]){for(const end of [link.from,link.to]){const p=C.stairPoint(d.draft.layout.rooms,end);if(p?.level===g.level)this.paintStair(ctx,at(p.x,p.y),'↕')}}
  for(const [i,m] of (d.draft.layout.markers??[]).entries()){const p=C.stairPoint(d.draft.layout.rooms,m);if(p?.level===g.level)this.paintLightMarker(ctx,at(p.x,p.y),i+1,NexusLive.info(this._hass,m.entity_id)??{id:m.entity_id},true)}
  for(const [i,m] of (d.draft.layout.sensor_markers??[]).entries()){const p=C.stairPoint(d.draft.layout.rooms,m);if(p?.level===g.level)this.paintSensorMarker(ctx,at(p.x,p.y),i+1,NexusLive.sensorInfo(this._hass,m.entity_id)??{id:m.entity_id},true)}
  for(const [i,m] of (d.draft.layout.hardware_markers??[]).entries()){const p=C.stairPoint(d.draft.layout.rooms,m);if(p?.level===g.level)this.paintHardwareMarker(ctx,at(p.x,p.y),i+1,true,m.device_id)}
  for(const [i,m] of (d.draft.layout.device_markers??[]).entries()){const p=C.stairPoint(d.draft.layout.rooms,m);if(p?.level===g.level)this.paintDeviceMarker(ctx,at(p.x,p.y),i+1,NexusLive.deviceInfo(this._hass,m.entity_id)??{id:m.entity_id},true)}
  if(g.stairFrom){const p=C.stairPoint(d.draft.layout.rooms,g.stairFrom);if(p?.level===g.level)this.paintStair(ctx,at(p.x,p.y),'•')}
  if(g.outline.length){for(let i=1;i<g.outline.length;i++)line(g.outline[i-1],g.outline[i],'#a6f4ff',2);for(const p of g.outline){const [x,y]=at(...p);ctx.fillStyle='#a6f4ff';ctx.fillRect(x-3,y-3,6,6)}}
  const ref=g.selectedMarker,selected=ref&&NexusConfig.marker(d.draft.layout,ref);
  if(selected){const p=C.stairPoint(d.draft.layout.rooms,selected.m);if(p?.level===g.level){const [x,y]=at(p.x,p.y);ctx.save();ctx.strokeStyle='#94f3ff';ctx.lineWidth=2;ctx.shadowColor='#61e6ef';ctx.shadowBlur=7;ctx.beginPath();ctx.arc(x,y,19,0,Math.PI*2);ctx.stroke();ctx.restore()}}
  if(g.drag?.tool==='marker'){const [x,y]=at(...g.drag.end);ctx.save();ctx.strokeStyle='#a6f4ff';ctx.fillStyle='#65d4e837';ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,y,16,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.restore()}
  if(g.drag&&g.drag.tool!=='marker'){const {start,end,tool,room}=g.drag,[x,y]=start,[X,Y]=end,r=rooms.find(r=>r.id===room);if(tool==='rect'||(r&&tool==='resize')){const box=tool==='rect'?{x:Math.min(x,X),y:Math.min(y,Y),w:Math.abs(X-x),h:Math.abs(Y-y)}:{...r,w:r.w+X-x,h:r.h+Y-y};poly(C.corners(box),'#65d4e837','#b3f5ff')}else if(r&&tool==='move')poly(C.corners({...r,x:r.x+X-x,y:r.y+Y-y}),'#65d4e837','#b3f5ff');else line(start,end,tool==='door'?'#ffdb8c':tool==='window'?'#7edfff':'#ff8b9a',3)}
  const status=this.q('.graph-status');if(status)status.textContent=g.notice||'Draft only · Save configuration to retain changes.';
 }
 layoutFields(d,disabled){
  const l=d.draft.layout,field=(kind,id,key,value,type='text')=>'<input aria-label="'+esc(key)+'" data-layout-kind="'+kind+'" data-layout-id="'+esc(id)+'" data-layout-key="'+key+'" type="'+type+'" value="'+esc(value)+'" '+(type==='number'?'min="'+(['w','h'].includes(key)?1:0)+'" max="1000" step="1"':'maxlength="64"')+' '+disabled+'>';
  return this.graphMarkup(d,disabled)+'<h3>Levels and room settings</h3><p class="notice">Grid units are not measured dimensions. Remove assigned lights, sensors and devices before deleting a room. Irregular rooms can be moved numerically or redrawn graphically.</p>'+l.levels.map(v=>'<section class="config-zone"><div class="layout-row"><label>Level name'+field('level',v.id,'name',v.name)+'</label><label>Type<select data-layout-kind="level" data-layout-id="'+esc(v.id)+'" data-layout-key="kind" '+disabled+'><option value="floor" '+(v.kind==='floor'?'selected':'')+'>Floor</option><option value="building" '+(v.kind==='building'?'selected':'')+'>Detached building</option></select></label></div>'+this.btn('layout-remove-level','Remove level','data-value="'+esc(v.id)+'" '+(disabled||l.levels.length===1||l.rooms.some(r=>r.level===v.id)?'disabled':''))+
    l.rooms.filter(r=>r.level===v.id).map(r=>'<div class="layout-room"><label>Room name'+field('room',r.id,'name',r.name)+'</label><label>Level<select data-layout-kind="room" data-layout-id="'+esc(r.id)+'" data-layout-key="level" '+disabled+'>'+l.levels.map(k=>'<option value="'+esc(k.id)+'" '+(k.id===r.level?'selected':'')+'>'+esc(k.name)+'</option>').join('')+'</select></label><div class="layout-coordinates">'+[['x','X'],['y','Y'],['w','Width'],['h','Depth']].map(([k,label])=>'<label>'+label+(r.points&&['w','h'].includes(k)?'<input type="number" value="'+r[k]+'" disabled>':field('room',r.id,k,r[k],'number'))+'</label>').join('')+'</div>'+this.btn('layout-remove-room','Remove room','data-value="'+esc(r.id)+'" '+(disabled||l.rooms.length===1||NexusLive.ids(d.draft,r.id).length||NexusLive.sensorIds(d.draft,r.id).length||NexusLive.deviceIds(d.draft,r.id).length||(l.hardware_markers??[]).some(m=>m.room===r.id)?'disabled':''))+'</div>').join('')+this.btn('layout-add-room','Add room','data-value="'+esc(v.id)+'" '+(disabled||l.rooms.length>=64?'disabled':''))+'</section>').join('');
 }
 layoutInput(e){const d=this.configDialog,t=e.target,k=t.dataset.layoutKey;if(!k)return false;if(!d||d.kind!=='layout'||this.configBusy)return true;
  const kind=t.dataset.layoutKind,items=kind==='level'?d.draft.layout.levels:d.draft.layout.rooms,v=items.find(x=>x.id===t.dataset.layoutId);
  if(k==='kind'&&d.graph?.stairFrom){this.graphRender();return true}
  if(v&&(kind==='level'?['name','kind']:['name','level','x','y','w','h']).includes(k)){v[k]=['x','y','w','h'].includes(k)?(t.value===''?null:Number(t.value)):t.value;}
  if(k==='name'&&v){const sel=this.q('[data-graph="'+(kind==='level'?'level':'room')+'"]');if(sel)for(const option of sel.options)if(option.value===v.id)option.textContent=v.name;}
  this.drawGraph();return true;
 }
 layoutAction(a,id){const d=this.configDialog;if(!d||d.kind!=='layout'||!d.snapshot||this.configBusy)return;const l=d.draft.layout;d.error='';
  if(d.confirmDelete){if(a==='layout-delete-confirm'||a==='layout-delete-cancel')this.confirmRoomDelete(d,a==='layout-delete-confirm');return}
  try{if(a.startsWith('layout-graph-')||a.startsWith('layout-marker-'))return this.graphAction(a,id);
  if(a==='layout-add-level'&&l.levels.length<16){const g=this.graphState(d);if(g.outline.length||g.stairFrom)throw Error('Finish or cancel the current drawing first.');const id=C.nextId(l.levels,'floor');l.levels.push({id,name:'New floor',kind:'floor'});g.level=id;g.room='';g.tool='move';g.drag=null;g.notice='New level created. Choose its type and draw a room.';return this.graphRender()}
  else if(a==='layout-add-room')C.addRoom(l,id);
  else if(a==='layout-remove-room')return this.requestRoomDelete(d,id);
  else if(a==='layout-remove-level'&&l.levels.length>1&&!l.rooms.some(r=>r.level===id))l.levels=l.levels.filter(v=>v.id!==id);
  }catch(err){d.error=String(err?.message??err)}this.render();
 }
 appearanceIds(settings=this.config){
  const ids=new Set([...Object.keys(settings.device_appearance??{}),...(settings.read_only_entities??[])]);
  for(const z of C.zones(settings)){for(const id of [...NexusLive.ids(settings,z),...NexusLive.sensorIds(settings,z),...NexusLive.deviceIds(settings,z)])ids.add(id)}
  for(const m of settings.layout.hardware_markers??[]){ids.add(m.device_id);for(const id of this.hardware(m.device_id)?.entities??[])ids.add(id)}
  return [...ids].filter(NexusConfig.appearanceId).sort((a,b)=>this.originalName(a).localeCompare(this.originalName(b))||a.localeCompare(b));
 }
 appearanceFields(d,disabled){
  const ids=this.appearanceIds(d.draft);if(!ids.length)return '<p class="notice">Assign a device or sensor to a room first.</p>';
  if(!ids.includes(d.appearanceId))d.appearanceId=ids[0];const id=d.appearanceId,a=this.appearanceFor(id,d.draft);
  const duplicate=v=>ids.some(other=>other!==v&&this.originalName(other)===this.originalName(v));
  const iconOptions=NexusConfig.appearanceIcons.map(key=>'<button type="button" class="appearance-icon-choice" data-act="appearance-icon" data-value="'+key+'" aria-label="'+esc(deviceIcons[key][0])+'" aria-pressed="'+(a.icon===key)+'" '+disabled+'><svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+deviceIcons[key][1]+'"/></svg><span>'+esc(deviceIcons[key][0])+'</span></button>').join('');
  return '<p class="notice">Shared NEXUS display settings. The original Home Assistant entity, device name, registry and controls are unchanged.</p><label class="config-label">Device or sensor<select aria-label="Device to customise" data-appearance-device '+disabled+'>'+ids.map(v=>'<option value="'+esc(v)+'" '+(v===id?'selected':'')+'>'+esc(this.deviceName(v,undefined,d.draft)+(this.deviceName(v,undefined,d.draft)!==this.originalName(v)?' · '+this.originalName(v):'')+(duplicate(v)?' · '+v:''))+'</option>').join('')+'</select></label><div class="appearance-preview">'+this.iconMarkup(id,'',d.draft)+'<div><strong data-appearance-preview>'+esc(this.deviceName(id,undefined,d.draft))+'</strong><span class="caption">Original: '+esc(this.originalName(id))+'</span></div></div><label class="config-label">Display name<input type="text" maxlength="80" data-appearance-name value="'+esc(a.name??'')+'" placeholder="'+esc(this.originalName(id))+'" '+disabled+'></label><h3>Icon</h3><div class="appearance-icons">'+this.btn('appearance-icon','Automatic','data-value="" aria-pressed="'+!a.icon+'" '+disabled)+iconOptions+'</div>'+this.btn('appearance-reset','Reset this device',disabled)+'<p class="caption">Blank name and Automatic icon restore Home Assistant defaults.</p>';
 }
 updateAppearance(d,key,value){
  if(!d?.snapshot||d.kind!=='appearance'||this.configBusy||!this.canEdit()||!this.appearanceIds(d.draft).includes(d.appearanceId))return;
  const id=d.appearanceId,next={...this.appearanceFor(id,d.draft),[key]:value};
  d.draft.device_appearance=NexusConfig.appearance({device_appearance:{...d.draft.device_appearance,[id]:next}});
 }
 configMarkup(){
  const d=this.configDialog;if(!d)return '';
  if(d.kind==='layout'&&d.confirmDelete){const r=d.draft.layout.rooms.find(r=>r.id===d.confirmDelete),n=(d.draft.layout.features??[]).filter(f=>f.room===d.confirmDelete).length,k=(d.draft.layout.stairs??[]).filter(s=>s.from.room===d.confirmDelete||s.to.room===d.confirmDelete).length;
    return '<dialog class="config-dialog delete-dialog" aria-labelledby="config-title"><div class="dialog-head"><h2 id="config-title">Delete room?</h2></div><div class="dialog-body"><p>Delete <strong>'+esc(r?.name??'this room')+'</strong> from the layout draft?</p><p class="notice">'+(n||k?'This also removes '+n+' attached doorway/divider/window marks and '+k+' stair connections. ':'')+'The saved layout will not change until you save configuration.</p></div><div class="dialog-actions">'+this.btn('layout-delete-cancel','Keep room')+this.btn('layout-delete-confirm','Confirm delete')+'</div></dialog>';
  }
  const disabled=(d.loading||!d.snapshot||this.configBusy)?'disabled':'';
  const title=d.kind==='hardware'?'Configure device sensors':d.kind==='power'?'Power protection':d.kind==='appearance'?'Device names & icons':d.kind==='power-link'?'Link power sensor':d.kind==='room'?this.roomName(d.zone,true)+' configuration':d.kind==='lighting'?'Lighting configuration':d.kind==='layout'?'Layout configuration':'Entity monitor configuration';
  let fields='';
  if(d.kind==='power-link'){
    const id=d.zone,selected=d.draft.power_sensor_links[id]??'',room=this.zones().find(z=>this.controlIds(z).includes(id)),legacy=d.draft.device_power?.[room]?.[id],current=NexusLive.powerInfo(this._hass,d.draft,room,id,this.hardwareRegistry);
    const candidates=[...new Set([...Object.keys(this._hass?.states??{}).filter(v=>NexusLive.isPowerSensor(this._hass,v)),selected].filter(Boolean))].sort((a,b)=>this.deviceName(a).localeCompare(this.deviceName(b)));
    fields='<h3>'+esc(this.deviceName(id))+'</h3><p class="notice">Choose the entity that measures this plug’s actual power in watts. This link is read-only; it does not assign the sensor to the room or change any device controls.</p><label class="config-label">Power sensor<select data-direct-power '+disabled+'><option value="">Automatic'+(legacy?' (existing room link)':'')+'</option>'+candidates.map(v=>'<option value="'+esc(v)+'" '+(v===selected?'selected':'')+'>'+esc(this.deviceName(v)+' · '+NexusLive.sensorInfo(this._hass,v)?.value)+'</option>').join('')+'</select></label><p class="caption">'+esc(current?'Currently reporting: '+current.value:'No power sensor linked. Check that the integration exposes a power entity.')+'</p>';
  }else if(d.kind==='appearance'){fields=this.appearanceFields(d,disabled)}else if(d.kind==='power'){fields=this.powerFields(d,disabled)}else if(d.kind==='hardware'){fields=this.sensorVisibilityFields(d,disabled)}else if(d.kind==='layout'){fields=this.layoutFields(d,disabled)}else if(d.kind==='monitor'){
    const ids=d.draft.read_only_entities,available=Object.keys(this._hass?.states??{}).filter(NexusConfig.entityId).filter(id=>!ids.includes(id)).sort();
    fields='<p class="notice">Choose up to 12 entities to display read-only. No device actions are enabled.</p><div class="monitor-list">'+ids.map(id=>'<div class="row"><span>'+esc(id)+'</span>'+this.btn('config-remove','Remove','data-value="'+esc(id)+'" '+disabled)+'</div>').join('')+'</div><label class="config-label">Add an entity<select id="config-monitor-picker" '+(disabled||ids.length>=12?'disabled':'')+'><option value="">Choose entity</option>'+available.map(id=>'<option value="'+esc(id)+'">'+esc(this.deviceName(id))+'</option>').join('')+'</select></label>'+this.btn('config-add','Add entity',disabled||ids.length>=12?'disabled':'');
  }else fields='<p class="notice">Add any number of Home Assistant lights to each room. Avoid assigning a light group alongside its own members. Saving will not send a device command.</p>'+(d.kind==='room'?[d.zone]:this.zones()).map(z=>this.lightSelect(z,d.draft.lights[z]??'',disabled)+(d.kind==='room'?this.sensorSelect(z,d,disabled)+this.deviceSelect(z,d,disabled):'')).join('');
  return '<dialog class="config-dialog '+(d.kind==='layout'?'layout-dialog':'')+'" aria-labelledby="config-title"><div class="dialog-head"><h2 id="config-title">'+esc(title)+'</h2>'+this.btn('config-cancel','×','aria-label="Close configuration" '+(this.configBusy?'disabled':''))+'</div><div class="dialog-body">'+(d.loading?'<p role="status">Loading dashboard settings…</p>':fields)+(d.error?'<p class="config-error" role="alert">'+esc(d.error)+'</p>':'')+'</div><div class="dialog-actions">'+this.btn('config-cancel','Cancel',this.configBusy?'disabled':'')+this.btn('config-save',this.configBusy?'Saving…':'Save configuration',disabled)+'</div></dialog>';
 }
 configInput(e){
  const d=this.configDialog;
  if(e.target.hasAttribute?.('data-direct-power')){if(d?.kind==='power-link'&&d.snapshot&&!this.configBusy&&this.canEdit()){const value=e.target.value;if(!value||NexusLive.isPowerSensor(this._hass,value)){const links={...d.draft.power_sensor_links};if(value)links[d.zone]=value;else delete links[d.zone];d.draft.power_sensor_links=NexusLive.powerLinks({power_sensor_links:links});this.render()}}return true}
  const sz=e.target.dataset.configSensor,dz=e.target.dataset.configDevice,power=e.target.dataset.configPower;
  if(dz){if(d?.kind==='room'&&d.zone===dz&&!this.configBusy&&NexusLive.deviceChoices(this._hass).some(o=>o.id===e.target.value)){d.draft.devices=NexusLive.deviceMappings({...d.draft,devices:{...d.draft.devices,[dz]:[...NexusLive.deviceIds(d.draft,dz),e.target.value]}});this.render()}return true}
  if(power){if(d?.kind==='room'&&!this.configBusy&&power.startsWith('switch.')&&NexusLive.deviceIds(d.draft,d.zone).includes(power)){const v=e.target.value;if(!v||NexusLive.sensorIds(d.draft,d.zone).includes(v)&&NexusLive.sensorInfo(this._hass,v)?.kind==='power'){d.draft.device_power=NexusLive.powerMappings({...d.draft,device_power:{...d.draft.device_power,[d.zone]:{...d.draft.device_power[d.zone],[power]:v}}});this.render()}}return true}
  if(sz){if(d?.kind==='room'&&d.zone===sz&&!this.configBusy&&NexusLive.sensorChoices(this._hass).some(o=>o.id===e.target.value)){d.draft.sensors=NexusLive.sensorMappings({...d.draft,sensors:{...d.draft.sensors,[sz]:[...NexusLive.sensorIds(d.draft,sz),e.target.value]}});this.render()}return true}
  const z=e.target.dataset.configZone;if(!z||!d||this.configBusy||!this.zones().includes(z))return false;
  const id=e.target.value;
  if(id&&NexusLive.choices(this._hass).some(o=>o.id===id)){const next=[...NexusLive.ids(d.draft,z),id];d.draft.lights=NexusLive.mappings({...d.draft,lights:{...d.draft.lights,[z]:next}});this.render()}
  return true;
 }
 async saveConfigItem(){
  const d=this.configDialog;if(!d?.snapshot||d.confirmDelete||this.configBusy||(!this.editing&&d.kind!=='hardware'&&!d.returnInspection)||!this.canEdit())return;
  if(d.kind==='layout'&&(d.graph?.outline.length||d.graph?.stairFrom||d.graph?.markerMove||d.graph?.confirmMarker)){d.graph.notice='Finish or cancel the current edit before saving.';this.drawGraph();return}
  this.configBusy=true;d.error='';this.render();
  const h=this._hass,path=this.pagePath();
  try{
    const result=await NexusConfig.save(h,path,d.snapshot,d.draft,d.kind,d.zone,()=>this._connected&&(this.editing||(d.kind==='hardware'||d.returnInspection)&&this._hass?.user?.id===d.userId)&&this.configDialog===d&&this._hass?.user?.id===d.userId&&this.pagePath()===path&&this.canEdit());
    this.config={...this.config,...result};this.syncLayout();this.clearAdjustments();this.configDialog=null;if(d.returnInspection&&this._hass?.user?.id===d.userId)this.inspection=d.returnInspection;this.configStatus='Configuration saved to Home Assistant.';
  }catch(err){d.error=String(err?.message??err)}
  finally{this.configBusy=false;this.render()}
 }

 liveReadings(page){
  const levels=this.config.layout.levels,security=page==='security',climate=page==='climate',energy=page==='energy';
  const filter=(id,e)=>security?Boolean(e?.contact||e?.motion||['smoke','gas','safety','tamper','moisture','problem'].includes(e?.kind)):climate?['temperature','humidity'].includes(e?.kind):energy?['power','energy','current','voltage','apparent_power','power_factor'].includes(e?.kind):true;
  const readingTitle=security?'Security sensors':climate?'Temperature & humidity':energy?'Power readings':'Assigned sensor readings';
  let body=levels.map(l=>{const rows=this.sensorLegend(l,filter,readingTitle)+(!security&&!climate&&!energy?this.hardwareLegend(l):'');return rows?'<div class="map-level"><h3>'+esc(l.name)+'</h3>'+rows+'</div>':''}).join('');
  if(!body)body='<p class="notice">No matching devices assigned. Configure rooms or place devices in the layout editor.</p>';
  return this.panel(this.head(readingTitle,'HOME ASSISTANT · READ ONLY')+body+this.btn('page','View rooms','data-value="habitat"'),'live-readings');
 }
 livePage(){
  switch(this.s.page){
   case 'habitat':return this.model();
   case 'lighting':return this.liveLighting();
   case 'climate':case 'energy':return this.devicePanel()+this.liveReadings(this.s.page);
   case 'security':case 'systems':return this.liveReadings(this.s.page);
   case 'assistant':return this.panel(this.head('NEXUS assistant','NOT CONFIGURED')+'<p class="notice">No Home Assistant conversation integration has been connected to NEXUS yet. No simulated commands are available on the installed dashboard.</p>');
   default:{const d=this.mobileOrder??this.defaultPreferences(),vars=mobilePanels.flatMap(([id])=>['--mobile-'+id+':'+this.mobileOrderIndex('panels',id),'--desktop-'+id+':'+this.mobileOrderIndex('desktopPanels',id)]).concat(Object.entries(this.bridgeGeometry(d)).map(([k,v])=>k+':'+v)).join(';');return '<div class="bridge-panels" data-layout-profile="'+this.layoutProfile()+'" data-grid-columns="'+this.bridgeColumns(d)+'" style="'+vars+'"><div class="grid live-map-grid">'+(this.panelVisible('map')?this.bridgePanel('map',this.model()):'')+(this.panelVisible('lighting')?this.bridgePanel('lighting',this.liveLighting()):'')+'</div>'+(this.panelVisible('devices')?this.bridgePanel('devices',this.devicePanel()):'')+(this.panelVisible('monitor')?this.bridgePanel('monitor',this.liveSection()):'')+(!mobilePanels.some(([id])=>this.panelVisible(id))?this.panel('<p class="notice">All Bridge panels are hidden. Restore panels in Settings.</p>'):'')+'</div>'}
  }
 }
 // Bridge layout gestures are browser-local and never issue Home Assistant service or config writes.
 layoutProfile(){if(this.mobileArrange&&this.settingsProfile)return this.settingsProfile;const width=this.clientWidth;return this.editing&&Object.hasOwn(layoutProfileNames,this.layoutPreview)?this.layoutPreview:width>0&&width<=650?'phone':width>0&&width<1100?'tablet':'desktop'}
 layoutWidth(){const w=this.clientWidth||1440;return this.editing&&this.layoutPreview==='phone'?Math.min(w,390):this.editing&&this.layoutPreview==='tablet'?Math.min(w,820):w}
 bridgeLayoutKind(){return this.layoutProfile()==='phone'?'panels':'desktopPanels'}
 bridgeColumns(d=this.mobileOrder??this.defaultPreferences()){
  const profile=this.layoutProfile(),width=this.layoutWidth();return profile==='phone'||width<=650?1:profile==='tablet'?Math.min(2,d.desktopColumns):Math.min(d.desktopColumns,width>=1380?4:width>=1100?3:2);
 }
 profileColumns(){return this.layoutProfile()==='tablet'?[1,2]:this.layoutProfile()==='desktop'?[2,3,4]:[1]}
 profileLabel(){return layoutProfileNames[this.layoutProfile()]}
 bridgeSpan(d,id,cols=this.bridgeColumns(d)){return Math.max(1,Math.min(cols,Math.round(d.spanFractions[id]*cols)))}
 bridgeMapHeight(d){return d.heights.map||({compact:200,standard:252,large:420}[d.mapHeight])}
 bridgeGeometry(d){
  const cols=this.bridgeColumns(d),vars={'--bridge-columns':cols,'--desktop-map-height':this.bridgeMapHeight(d)+'px'};
  for(const [id] of mobilePanels){vars['--span-'+id]=this.bridgeSpan(d,id,cols);vars['--height-'+id]=(id==='map'?0:d.heights[id]||0)+'px'}
  return vars;
 }
 applyBridgeGeometry(grid,d){
  if(!grid)return;for(const [k,v] of Object.entries(this.bridgeGeometry(d)))grid.style.setProperty(k,String(v));
  grid.dataset.gridColumns=String(this.bridgeColumns(d));
  for(const panel of this.all('[data-bridge-panel]')){panel.dataset.panelSpan=String(this.bridgeSpan(d,panel.dataset.bridgePanel));const b=panel.querySelector('.bridge-size-label');if(b)b.textContent=this.bridgeSizeLabel(d,panel.dataset.bridgePanel)}
  this.draw();
 }
 onBridgeResize(){
  const key=this.layoutProfile()+':'+this.bridgeColumns();
  if(this._connected&&this.isLive&&this.bridgeViewportKey!==key&&!this.configDialog&&!this.mobileArrange&&!this.inspection){this.render();return}
  this.draw();
 }
 bridgeSizeLabel(d,id){const n=this.bridgeSpan(d,id),c=this.bridgeColumns(d);return n===c?'Full width':n+' / '+c+' columns'}
 setBridgeColumns(d,cols){
  if(![1,2,3,4].includes(cols)||cols===d.desktopColumns)return false;
  for(const [id] of mobilePanels){d.spans[id]=Math.max(1,Math.min(cols,Math.round(d.spanFractions[id]*cols)));d.widths[id]=d.spans[id]===cols?'full':'half'}d.desktopColumns=cols;return true;
 }
 setBridgeSpan(d,id,span,cols=this.bridgeColumns(d)){
  if(!mobilePanels.some(p=>p[0]===id)||cols<2||!Number.isInteger(span)||span<1||span>cols)return false;
  const next=Math.max(1,Math.min(d.desktopColumns,Math.round(span*d.desktopColumns/cols)));if(next===d.spans[id])return false;
  d.spans[id]=next;d.spanFractions[id]=next/d.desktopColumns;d.widths[id]=next===d.desktopColumns?'full':'half';return true;
 }
 setBridgeHeight(d,id,height){
  if(!mobilePanels.some(p=>p[0]===id)||!Number.isFinite(height))return false;
  const next=height<=0?0:Math.max(id==='map'?160:240,Math.min(id==='map'?960:1600,Math.round(height/40)*40));
  if(next===(d.heights[id]||0))return false;d.heights[id]=next;return true;
 }
 commitBridgeGeometry(d,focusId=null){
  if(!this.canArrangeBridge()||this.bridgeLayoutKind()!=='desktopPanels')return false;
  const old=this.normalizePreferences(this.mobileOrder),next=this.normalizePreferences(d);
  if(JSON.stringify(old)===JSON.stringify(next))return false;
  this.savePreferences(next,true);this.render();
  if(focusId)this.q('[data-act="panel-resize"][data-value="'+focusId+'"]')?.focus({preventScroll:true});return true;
 }
 canArrangeBridge(){return !!(this._connected&&this.isLive&&this.editing&&this.canEdit()&&this.s.page==='overview'&&!this.pending&&!this.configBusy&&!this.configDialog&&!this.mobileArrange&&!this.inspection)}
 bridgeName(id){return mobilePanels.find(v=>v[0]===id)?.[1]??id}
 bridgePanel(id,markup){
  if(!markup&&this.canArrangeBridge()){const classes={map:'floor-plan-panel',lighting:'live-lights',devices:'device-panel',monitor:'entity-monitor'};markup=this.panel(this.head(this.bridgeName(id),'NOT CONFIGURED')+'<p class="notice">No entities assigned yet. This panel will appear in its chosen position when configured.</p>',classes[id])}
  if(!markup)return '';
  const name=this.bridgeName(id),kind=this.bridgeLayoutKind(),d=this.mobileOrder??this.defaultPreferences(),order=d[kind],i=order.indexOf(id);
  const toolbar=this.canArrangeBridge()?'<div class="bridge-edit-tools"><button type="button" class="bridge-drag-handle" data-act="panel-handle" data-value="'+id+'" aria-label="Drag '+esc(name)+'" title="Drag '+esc(name)+'; arrow keys move it"><span aria-hidden="true">⠿</span><span>Move '+esc(name)+'</span></button><div class="bridge-edit-actions">'+this.btn('panel-step','↑','data-value="'+id+'" data-direction="-1" aria-label="Move '+esc(name)+' earlier" '+(!i?'disabled':''))+this.btn('panel-step','↓','data-value="'+id+'" data-direction="1" aria-label="Move '+esc(name)+' later" '+(i===order.length-1?'disabled':''))+'<button type="button" class="action bridge-width" data-act="panel-width" data-value="'+id+'" aria-label="Toggle '+esc(name)+' width">'+'<span class="bridge-size-label">'+esc(this.bridgeSizeLabel(d,id))+'</span></button><button type="button" class="bridge-resize-handle" data-act="panel-resize" data-value="'+id+'" aria-label="Resize '+esc(name)+'" title="Drag right/left for width, down/up for height; arrow keys resize, Home resets height"><span aria-hidden="true">↘</span> Resize</button></div></div>':'';
  return markup.replace(/^<section class="[^"]*">/,opening=>opening.slice(0,-1)+' data-bridge-panel="'+id+'" data-panel-span="'+this.bridgeSpan(d,id)+'">').replace(/<div class="head">[^]*?<\/div>/,head=>head+toolbar);
 }
 commitBridgeOrder(id,target,side,kind=this.bridgeLayoutKind()){
  if(!this.canArrangeBridge()||!['desktopPanels','panels'].includes(kind)||kind!==this.bridgeLayoutKind()||id===target||!['before','after'].includes(side))return false;
  const d=this.normalizePreferences(this.mobileOrder),old=[...d[kind]];
  if(!old.includes(id)||!old.includes(target))return false;
  const list=old.filter(v=>v!==id),at=list.indexOf(target)+(side==='after'?1:0);list.splice(at,0,id);
  if(list.every((v,i)=>v===old[i]))return false;
  const origins=this.bridgePanelOrigins();
  d[kind]=list;this.savePreferences(d,true);this.render();this.animateBridgePanels(origins);this.q('[data-act="panel-handle"][data-value="'+id+'"]')?.focus({preventScroll:true});return true;
 }
 bridgePanelOrigins(){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return new Map();
  const origins=new Map();for(const panel of this.all('[data-bridge-panel]')){const r=panel.getBoundingClientRect();origins.set(panel.dataset.bridgePanel,{left:r.left,top:r.top})}return origins;
 }
 animateBridgePanels(origins){
  if(!origins.size)return;
  // FLIP: animate only transforms; the final grid is already laid out and saved.
  for(const panel of this.all('[data-bridge-panel]')){
   const before=origins.get(panel.dataset.bridgePanel);if(!before||!panel.animate)continue;
   const after=panel.getBoundingClientRect(),x=before.left-after.left,y=before.top-after.top;
   if(Math.abs(x)+Math.abs(y)<2)continue;
   panel.animate([{transform:'translate3d('+x+'px,'+y+'px,0)'},{transform:'translate3d(0,0,0)'}],{duration:220,easing:'cubic-bezier(.2,.75,.25,1)'});
  }
 }
 startPanelLift(d){
  // A compact inert preview avoids cloning live controls or expensive floor-plan canvases.
  const ghost=document.createElement('div');ghost.className='bridge-drag-ghost';ghost.setAttribute('aria-hidden','true');ghost.innerHTML='<span class="bridge-ghost-grip">⠿</span><span><strong>'+esc(this.bridgeName(d.id))+'</strong><small data-ghost-status>Moving panel</small></span>';this.shadowRoot.appendChild(ghost);d.ghost=ghost;
  const r=ghost.getBoundingClientRect();d.ghostWidth=r.width;d.ghostHeight=r.height;d.ghostX=0;d.ghostY=0;this.movePanelLift(d);
 }
 movePanelLift(d){
  if(!d.ghost)return;
  const w=window.innerWidth,h=window.innerHeight,x=Math.max(6,Math.min(w-d.ghostWidth-6,d.x+14)),y=Math.max(6,Math.min(h-d.ghostHeight-6,d.y+18));
  // Nested HA containers may establish the fixed-position containing block.
  const r=d.ghost.getBoundingClientRect(),dx=x-r.left,dy=y-r.top;
  if(Math.abs(dx)+Math.abs(dy)<.5)return;
  d.ghostX+=dx;d.ghostY+=dy;d.ghost.style.transform='translate3d('+d.ghostX+'px,'+d.ghostY+'px,0)';
 }
 stepBridgePanel(id,direction){
  this.activateLayoutProfile();
  if(!this.canArrangeBridge()||![-1,1].includes(direction))return false;
  const kind=this.bridgeLayoutKind(),order=(this.mobileOrder??this.defaultPreferences())[kind],at=order.indexOf(id),target=order[at+direction];
  return at>=0&&target?this.commitBridgeOrder(id,target,direction<0?'before':'after',kind):false;
 }
 historyFor(profile=this.layoutProfile()){return this.layoutHistory[profile]??(this.layoutHistory[profile]={undo:[],redo:[]})}
 undoBridgeMove(redo=false){
  if(!this.canArrangeBridge())return;
  const h=this.historyFor(),from=redo?h.redo:h.undo,to=redo?h.undo:h.redo;if(!from.length)return;
  const origins=this.bridgePanelOrigins();to.push(this.normalizePreferences(this.mobileOrder));this.savePreferences(from.pop(),false);this.render();this.animateBridgePanels(origins);
 }
 switchLayoutPreview(value){
  if(!this.canArrangeBridge()||!['auto',...Object.keys(layoutProfileNames)].includes(value))return;
  this.cancelPanelDrag();this.layoutPreview=value;this.resetLayoutConfirm=false;this.render();
  this.q('[data-act="panel-preview"][data-value="'+value+'"]')?.focus({preventScroll:true});
 }
 resetBridgeLayout(confirm=false){
  if(!this.canArrangeBridge())return;
  if(!confirm){this.resetLayoutConfirm=true;this.render();return}
  if(!this.resetLayoutConfirm)return;this.resetLayoutConfirm=false;this.savePreferences(this.profileDefaults(this.layoutProfile()),true);this.render();
 }
 panelPointerDown(e){
  const handle=e.target.closest?.('.bridge-drag-handle,.bridge-resize-handle'),resize=handle?.classList.contains('bridge-resize-handle');
  if(!handle||!this.canArrangeBridge()||this.panelDrag||e.button!==0||!e.isPrimary||resize&&this.bridgeLayoutKind()!=='desktopPanels')return;
  const panel=handle.closest('[data-bridge-panel]'),grid=this.q('.bridge-panels');if(!panel||!grid)return;
  e.preventDefault();handle.focus({preventScroll:true});
  for(const p of this.all('[data-bridge-panel]'))for(const animation of p.getAnimations?.()??[])animation.cancel();
  try{handle.setPointerCapture(e.pointerId)}catch{return}
  this.panelDrag={id:panel.dataset.bridgePanel,pointer:e.pointerId,kind:this.bridgeLayoutKind(),handle,panel,grid,x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,active:false,target:null,side:null,raf:null,resize};
  if(resize){const d=this.panelDrag,prefs=this.normalizePreferences(this.mobileOrder),cols=this.bridgeColumns(prefs),gap=parseFloat(getComputedStyle(grid).columnGap)||0;d.prefs=prefs;d.cols=cols;d.track=(grid.getBoundingClientRect().width+gap)/cols;d.span=this.bridgeSpan(prefs,d.id,cols);d.height=d.id==='map'?this.bridgeMapHeight(prefs):panel.getBoundingClientRect().height;d.preview=prefs}
 }
 panelPointerMove(e){
  const d=this.panelDrag;if(!d||e.pointerId!==d.pointer)return;
  if(!this.canArrangeBridge()||d.kind!==this.bridgeLayoutKind()){this.cancelPanelDrag();return}
  d.x=e.clientX;d.y=e.clientY;if(!d.active&&Math.hypot(d.x-d.startX,d.y-d.startY)<6)return;
  e.preventDefault();if(d.resize){d.active=true;d.panel.setAttribute('data-resizing','true');this.updatePanelResize(d);return}if(!d.active){d.active=true;d.panel.setAttribute('data-drag-source','true');d.grid.setAttribute('data-arranging','true');this.startPanelLift(d);this.panelDragFrame(d)}
 }
 updatePanelResize(d){
  if(this.panelDrag!==d||!d.resize||d.cols!==this.bridgeColumns()){this.cancelPanelDrag();return}
  const next=this.normalizePreferences(d.prefs),dx=d.x-d.startX,dy=d.y-d.startY,span=Math.max(1,Math.min(d.cols,d.span+Math.round(dx/d.track)));
  if(span!==d.span)this.setBridgeSpan(next,d.id,span,d.cols);
  if(Math.abs(dy)>=20)this.setBridgeHeight(next,d.id,d.height+Math.round(dy/40)*40);
  if(JSON.stringify(next.spans)===JSON.stringify(d.preview.spans)&&JSON.stringify(next.heights)===JSON.stringify(d.preview.heights))return;
  d.preview=next;this.applyBridgeGeometry(d.grid,next);
  const status=this.q('[data-panel-drag-status]');if(status)status.textContent=this.bridgeName(d.id)+' · '+this.bridgeSizeLabel(next,d.id)+(next.heights[d.id]?' · '+next.heights[d.id]+' px'+(d.id==='map'?' canvas':' minimum height'):' · Auto height');
 }
 panelDragFrame(d){
  if(this.panelDrag!==d||!d.active)return;
  if(!this.canArrangeBridge()||d.kind!==this.bridgeLayoutKind()){this.cancelPanelDrag();return}
  // Find the scroll container in HA's nested shadow DOM; fall back to the window.
  let el=d.grid,scrolled=false;const vh=window.innerHeight;
  while(el){
   if(el.nodeType===1&&el.scrollHeight>el.clientHeight+1&&/auto|scroll|overlay/.test(getComputedStyle(el).overflowY)){
    const r=el.getBoundingClientRect(),top=Math.max(0,r.top),bottom=Math.min(vh,r.bottom),delta=d.y<top+48?-Math.ceil((top+48-d.y)/4):d.y>bottom-48?Math.ceil((d.y-bottom+48)/4):0;
    if(d.y>=top-16&&d.y<=bottom+16&&((delta<0&&el.scrollTop>0)||(delta>0&&el.scrollTop+el.clientHeight<el.scrollHeight-1))){el.scrollTop+=Math.max(-22,Math.min(22,delta));scrolled=true;break}
   }
   el=el.parentElement??el.getRootNode?.().host??null;
  }
  if(!scrolled&&d.y>=0&&d.y<=vh){const delta=d.y<48?-Math.ceil((48-d.y)/4):d.y>vh-48?Math.ceil((d.y-vh+48)/4):0;if(delta)window.scrollBy(0,Math.max(-22,Math.min(22,delta)))}
  this.movePanelLift(d);this.updatePanelDrop(d);d.raf=requestAnimationFrame(()=>this.panelDragFrame(d));
 }
 updatePanelDrop(d){
  if(this.panelDrag!==d||!d.active)return;
  const g=d.grid.getBoundingClientRect(),x=d.x,y=d.y;
  let best=null,distance=Infinity,side=null,axis=null;
  if(x>=g.left-12&&x<=g.right+12&&y>=g.top-12&&y<=g.bottom+12){
   for(const el of this.all('[data-bridge-panel]')){
    const r=el.getBoundingClientRect();if(r.width<1||r.height<1)continue;
    const dx=Math.max(r.left-x,0,x-r.right),dy=Math.max(r.top-y,0,y-r.bottom),dist=dx*dx+dy*dy;
    if(dist<distance){distance=dist;best=el;axis=d.kind==='desktopPanels'&&this.bridgeSpan(this.mobileOrder??this.defaultPreferences(),el.dataset.bridgePanel)<this.bridgeColumns()?'horizontal':'vertical';side=axis==='horizontal'?(x<r.left+r.width/2?'before':'after'):(y<r.top+r.height/2?'before':'after')}
   }
  }
  if(best===d.panel){best=null;side=null}
  if(best&&best===d.target&&side!==d.side){
   const r=best.getBoundingClientRect(),offset=axis==='horizontal'?x-r.left-r.width/2:y-r.top-r.height/2;
   if(Math.abs(offset)<8)side=d.side;
  }
  if(d.target!==best||d.side!==side){
   d.target?.removeAttribute('data-drop-side');d.target?.removeAttribute('data-drop-axis');
   d.target=best;d.side=side;if(best){best.setAttribute('data-drop-side',side);best.setAttribute('data-drop-axis',axis)}
   const label=best?'Drop '+side+' '+this.bridgeName(best.dataset.bridgePanel):'Drag to another panel, then release.';
   const status=this.q('[data-panel-drag-status]');if(status)status.textContent=label;
   const ghostStatus=d.ghost?.querySelector('[data-ghost-status]');if(ghostStatus)ghostStatus.textContent=best?'Drop '+side+' '+this.bridgeName(best.dataset.bridgePanel):'Moving panel';
  }
 }
 cancelPanelDrag(){
  const d=this.panelDrag;if(!d)return;this.panelDrag=null;
  if(d.raf!==null)cancelAnimationFrame(d.raf);d.ghost?.remove();
  d.panel.removeAttribute('data-drag-source');d.panel.removeAttribute('data-resizing');if(d.resize)this.applyBridgeGeometry(d.grid,d.prefs);d.grid.removeAttribute('data-arranging');d.target?.removeAttribute('data-drop-side');d.target?.removeAttribute('data-drop-axis');
  try{if(d.handle.hasPointerCapture(d.pointer))d.handle.releasePointerCapture(d.pointer)}catch{}
  const status=this.q('[data-panel-drag-status]');if(status)status.textContent='Drag a panel handle to move it.';
 }
 panelPointerEnd(e){
  const d=this.panelDrag;if(!d||e.pointerId!==d.pointer)return;
  if(d.resize){if(e.type==='pointerup'&&d.active){d.x=e.clientX;d.y=e.clientY;this.updatePanelResize(d)}const next=d.preview,commit=e.type==='pointerup'&&d.active&&this.panelDrag===d;this.cancelPanelDrag();if(commit)this.commitBridgeGeometry(next,d.id);return}
  if(e.type==='pointerup'&&d.active){d.x=e.clientX;d.y=e.clientY;this.updatePanelDrop(d)}
  const target=d.target?.dataset.bridgePanel,side=d.side,commit=e.type==='pointerup'&&d.active;
  this.cancelPanelDrag();if(commit&&target)this.commitBridgeOrder(d.id,target,side,d.kind);
 }
 panelKey(e){
  if(e.key==='Escape'&&this.panelDrag){e.preventDefault();this.cancelPanelDrag();return}
  const resize=e.target.closest?.('.bridge-resize-handle');
  if(resize&&this.canArrangeBridge()&&this.bridgeLayoutKind()==='desktopPanels'){
   const id=resize.dataset.value,d=this.normalizePreferences(this.mobileOrder),cols=this.bridgeColumns(d),span=this.bridgeSpan(d,id,cols),key=e.key;
   if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(key)){e.preventDefault();if(key==='ArrowLeft'||key==='ArrowRight')this.setBridgeSpan(d,id,Math.max(1,Math.min(cols,span+(key==='ArrowRight'?1:-1))),cols);else if(key==='Home')this.setBridgeHeight(d,id,0);else{const h=d.heights[id]||(id==='map'?this.bridgeMapHeight(d):resize.closest('[data-bridge-panel]').getBoundingClientRect().height);this.setBridgeHeight(d,id,h+(key==='ArrowDown'?40:-40))}this.commitBridgeGeometry(d,id)}return
  }
  const handle=e.target.closest?.('.bridge-drag-handle');if(!handle||!this.canArrangeBridge())return;
  const direction=['ArrowUp','ArrowLeft'].includes(e.key)?-1:['ArrowDown','ArrowRight'].includes(e.key)?1:0;
  if(direction){e.preventDefault();this.stepBridgePanel(handle.dataset.value,direction)}
 }
 mobileOrderKey(){return 'nexus-mobile-order:'+this.pagePath()}
 defaultPreferences(){return {tabs:nav.map(n=>n[0]),panels:mobilePanels.map(n=>n[0]),desktopPanels:['map','lighting','devices','monitor'],position:'auto',hiddenTabs:[],hiddenPanels:[],widths:{map:'half',lighting:'half',devices:'full',monitor:'full'},desktopColumns:2,spans:{map:1,lighting:1,devices:2,monitor:2},spanFractions:{map:.5,lighting:.5,devices:1,monitor:1},heights:{map:0,lighting:0,devices:0,monitor:0},mapHeight:'standard',navDensity:'labels',controlDensity:'standard',mapMode:'3d',mapLevel:'auto',mapStack:false,sticky:false}}
 normalizePreferences(stored){
  const d=this.defaultPreferences();for(const k of ['tabs','panels','desktopPanels'])if(Array.isArray(stored?.[k]))d[k]=[...new Set([...stored[k].filter(v=>d[k].includes(v)),...d[k]])];
  if(navPositions.includes(stored?.position))d.position=stored.position;
  if(Array.isArray(stored?.hiddenTabs))d.hiddenTabs=[...new Set(stored.hiddenTabs.filter(v=>v!=='overview'&&d.tabs.includes(v)))];
  if(Array.isArray(stored?.hiddenPanels))d.hiddenPanels=[...new Set(stored.hiddenPanels.filter(v=>d.panels.includes(v)))];
  if([1,2,3,4].includes(stored?.desktopColumns))d.desktopColumns=stored.desktopColumns;
  for(const id of d.panels){
   if(['half','full'].includes(stored?.widths?.[id]))d.widths[id]=stored.widths[id];
   const span=stored?.spans?.[id];d.spans[id]=Number.isInteger(span)&&span>=1&&span<=d.desktopColumns?span:d.widths[id]==='full'?d.desktopColumns:Math.ceil(d.desktopColumns/2);
   const fraction=stored?.spanFractions?.[id];d.spanFractions[id]=Number.isFinite(fraction)&&fraction>0&&fraction<=1&&Math.max(1,Math.round(fraction*d.desktopColumns))===d.spans[id]?fraction:Number.isInteger(span)&&span>=1&&span<=d.desktopColumns?d.spans[id]/d.desktopColumns:d.widths[id]==='full'?1:.5;
   d.widths[id]=d.spans[id]===d.desktopColumns?'full':'half';
   const height=stored?.heights?.[id];if(Number.isFinite(height)&&height>0)this.setBridgeHeight(d,id,height);
  }
  if(['compact','standard','large'].includes(stored?.mapHeight))d.mapHeight=stored.mapHeight;
  if(['labels','icons'].includes(stored?.navDensity))d.navDensity=stored.navDensity;
  if(['standard','compact'].includes(stored?.controlDensity))d.controlDensity=stored.controlDensity;
  if(['2d','3d'].includes(stored?.mapMode))d.mapMode=stored.mapMode;
  if(typeof stored?.mapLevel==='string'&&stored.mapLevel.length<=128)d.mapLevel=stored.mapLevel;
  d.mapStack=stored?.mapStack===true;
  d.sticky=stored?.sticky===true;return d;
 }
 profileDefaults(profile){
  const d=this.defaultPreferences();
  if(profile==='tablet'){d.desktopColumns=2;d.spanFractions.map=1;d.spans.map=2;d.widths.map='full'}
  if(profile==='phone'){d.desktopColumns=1;for(const id of d.panels){d.spans[id]=1;d.spanFractions[id]=1;d.widths[id]='full'}}
  return this.normalizePreferences(d);
 }
 migrateLayoutProfiles(stored){
  const profiles={};for(const profile of Object.keys(layoutProfileNames)){
   const input=stored?.profiles?.[profile];let d=input?this.normalizePreferences(input):stored&&!stored.profiles?this.normalizePreferences(stored):this.profileDefaults(profile);
   if(profile==='tablet'&&d.desktopColumns>2)this.setBridgeColumns(d,2);
   if(profile==='phone'&&d.desktopColumns!==1)this.setBridgeColumns(d,1);
   if(profile==='desktop'&&d.desktopColumns<2)this.setBridgeColumns(d,2);
   profiles[profile]=d;
  }return profiles;
 }
 applyProfileMap(d){
  this.mapMode=d.mapMode;this.mapStack=d.mapStack;
  this.mapLevel=d.mapLevel==='auto'?(this.layoutProfile()==='phone'?this.config.layout.levels[0].id:'all'):d.mapLevel==='all'||this.config.layout.levels.some(l=>l.id===d.mapLevel)?d.mapLevel:'all';
 }
 activateLayoutProfile(){
  const profile=this.layoutProfile();if(!this.layoutProfiles)this.layoutProfiles=this.migrateLayoutProfiles(null);
  if(this.activeLayoutProfile===profile)return;
  if(this.activeLayoutProfile&&this.mobileOrder)this.layoutProfiles[this.activeLayoutProfile]=this.normalizePreferences(this.mobileOrder);
  this.activeLayoutProfile=profile;this.resetLayoutConfirm=false;const d=this.normalizePreferences(this.layoutProfiles[profile]);
  // Preserve legacy aliases for existing callers; profiles are independently stored.
  if(profile!=='phone')d.panels=[...this.layoutProfiles.phone.panels];else d.desktopPanels=[...this.layoutProfiles.desktop.desktopPanels];
  this.mobileOrder=d;this.applyProfileMap(d);if(!this.tabVisible(this.s.page))this.s.page='overview';
 }
 loadMobileOrder(){
  let stored;try{stored=JSON.parse(localStorage.getItem(this.mobileOrderKey())??'null')}catch{}
  if(stored||!this.layoutProfiles)this.layoutProfiles=this.migrateLayoutProfiles(stored);
  this.activeLayoutProfile=null;this.activateLayoutProfile();
 }
 persistMapView(){
  if(!this.isLive)return;
  this.savePreferences({...this.mobileOrder,mapMode:this.mapMode,mapLevel:this.mapLevel,mapStack:this.mapStack},this.editing);
 }
 mobileOrderIndex(kind,id){return this.mobileOrder?.[kind]?.indexOf(id)??0}
 panelVisible(id){return this.editing||!this.mobileOrder?.hiddenPanels?.includes(id)}
 tabVisible(id){return !this.mobileOrder?.hiddenTabs?.includes(id)}
 openMobileArrange(){
  if(this.pending||this.configDialog||this.inspection||this.mobileArrange)return;
  this.clearAdjustments();this.settingsProfile=this.layoutProfile();this.mobileArrange=this.normalizePreferences(this.mobileOrder);this.render();
 }
 mobileArrangeMarkup(){
  const d=this.mobileArrange;if(!d)return '';
  const profile=this.settingsProfile??this.layoutProfile(),name=layoutProfileNames[profile],phone=profile==='phone',columns=profile==='tablet'?[1,2]:[2,3,4];
  const rows=(kind,items,visibility=false)=>d[kind].map((id,i)=>{const label=items.find(v=>v[0]===id)?.at(-1)??id,hidden=kind==='tabs'?d.hiddenTabs:d.hiddenPanels;
    return '<div class="mobile-order-row settings-order-row"><span>'+esc(label)+'</span>'+(visibility?this.btn('mobile-visibility',hidden.includes(id)?'Hidden':'Visible','data-kind="'+kind+'" data-value="'+id+'" aria-label="'+(hidden.includes(id)?'Show ':'Hide ')+esc(label)+'" aria-pressed="'+!hidden.includes(id)+'" '+(id==='overview'?'disabled':'')):'')+this.btn('mobile-order','↑','aria-label="Move '+esc(label)+' up" data-kind="'+kind+'" data-value="'+id+'" data-direction="-1" '+(!i?'disabled':''))+this.btn('mobile-order','↓','aria-label="Move '+esc(label)+' down" data-kind="'+kind+'" data-value="'+id+'" data-direction="1" '+(i===d[kind].length-1?'disabled':''))+'</div>';
  }).join('');
  const desktop=d.desktopPanels.map((id,i)=>{const name=mobilePanels.find(v=>v[0]===id)[1];return '<div class="desktop-panel-row"><span>'+esc(name)+'</span>'+this.btn('mobile-visibility',d.hiddenPanels.includes(id)?'Hidden':'Visible','data-kind="panels" data-value="'+id+'" aria-label="'+(d.hiddenPanels.includes(id)?'Show ':'Hide ')+esc(name)+' on '+profile+'" aria-pressed="'+!d.hiddenPanels.includes(id)+'"')+'<div class="controlrow">'+['half','full'].map(w=>this.btn('mobile-width',w==='half'?'½ width':'Full width','data-kind="'+id+'" data-value="'+w+'" aria-label="'+esc(name+' '+w+' width')+'" aria-pressed="'+(d.widths[id]===w)+'"')).join('')+'</div><div class="controlrow">'+this.btn('mobile-order','↑','aria-label="Move '+esc(name)+' up on '+profile+'" data-kind="desktopPanels" data-value="'+id+'" data-direction="-1" '+(!i?'disabled':''))+this.btn('mobile-order','↓','aria-label="Move '+esc(name)+' down on '+profile+'" data-kind="desktopPanels" data-value="'+id+'" data-direction="1" '+(i===d.desktopPanels.length-1?'disabled':''))+'</div></div>'}).join('');
  return '<dialog class="config-dialog mobile-arrange-dialog settings-dialog" aria-labelledby="mobile-arrange-title"><div class="dialog-head"><h2 id="mobile-arrange-title">Dashboard settings</h2>'+this.btn('mobile-cancel','Close')+'</div><div class="dialog-body"><p class="notice">Editing the '+name+' layout. Preferences are saved in this browser. Device names and icons are shared with dashboard users.</p><details class="settings-section" open><summary>Shared dashboard configuration</summary>'+(this.canEdit()?'<p class="caption">Opening shared settings saves this browser’s layout preferences first.</p>'+this.btn('mobile-shared','Device names & icons','data-value="appearance"')+this.btn('mobile-shared','Power protection','data-value="power"')+this.btn('mobile-shared','Floor plan editor','data-value="layout"'):'<p class="caption">Shared settings require an administrator on a dedicated dashboard.</p>')+'</details><details class="settings-section" open><summary>Navigation</summary><h3>Bar position</h3><div class="nav-position-picker">'+navPositions.map(p=>this.btn('mobile-position',p==='auto'?'Automatic':p[0].toUpperCase()+p.slice(1),'data-value="'+p+'" aria-pressed="'+(d.position===p)+'"')).join('')+'</div><h3>Compact navigation</h3><div class="controlrow">'+['labels','icons'].map(v=>this.btn('mobile-density',v==='labels'?'Icons and labels':'Icons only','data-value="'+v+'" aria-pressed="'+(d.navDensity===v)+'"')).join('')+'</div><label class="sensor-visibility-row"><input type="checkbox" data-sticky-nav '+(d.sticky?'checked':'')+'> Keep navigation within reach on phones</label><h3>Navigation tabs</h3>'+rows('tabs',nav,true)+'<p class="caption">Bridge stays available. Hidden tabs do not change permissions.</p></details><details class="settings-section" open><summary>Bridge panels · '+name+'</summary><p class="caption">Visibility and sizing apply only to this layout. Edit mode reveals hidden panels.</p>'+(phone?rows('panels',mobilePanels,true):'<h3>Grid columns</h3><div class="controlrow">'+columns.map(n=>this.btn('mobile-columns',n+(n===1?' column':' columns'),'data-value="'+n+'" aria-pressed="'+(d.desktopColumns===n)+'"')).join('')+'</div>'+desktop)+'<h3>Control spacing</h3><div class="controlrow">'+['standard','compact'].map(v=>this.btn('mobile-controls',v==='standard'?'Standard':'Compact','data-value="'+v+'" aria-pressed="'+(d.controlDensity===v)+'"')).join('')+'</div><h3>Floor plan height</h3><div class="controlrow">'+['compact','standard','large'].map(v=>this.btn('mobile-height',v[0].toUpperCase()+v.slice(1),'data-value="'+v+'" aria-pressed="'+(d.mapHeight===v)+'"')).join('')+'</div><h3>Floor plan view</h3><div class="controlrow">'+['2d','3d'].map(v=>this.btn('mobile-map-mode',v.toUpperCase(),'data-value="'+v+'" aria-pressed="'+(d.mapMode===v)+'"')).join('')+'</div><label class="config-label">Floor or building<select data-profile-map-level><option value="auto" '+(d.mapLevel==='auto'?'selected':'')+'>Automatic</option><option value="all" '+(d.mapLevel==='all'?'selected':'')+'>All levels</option>'+this.config.layout.levels.map(l=>'<option value="'+esc(l.id)+'" '+(d.mapLevel===l.id?'selected':'')+'>'+esc(l.name)+'</option>').join('')+'</select></label><h3>Panel minimum height</h3>'+mobilePanels.filter(([id])=>id!=='map').map(([id,label])=>'<label class="config-label">'+esc(label)+'<select data-profile-panel-height="'+id+'"><option value="0" '+(!d.heights[id]?'selected':'')+'>Automatic</option>'+[240,320,480,640,800,1200,1600,...(d.heights[id]?[d.heights[id]]:[])].filter((n,i,a)=>a.indexOf(n)===i).sort((a,b)=>a-b).map(n=>'<option value="'+n+'" '+(d.heights[id]===n?'selected':'')+'>'+n+' px</option>').join('')+'</select></label>').join('')+'</details></div><div class="dialog-actions">'+this.btn('mobile-reset','Reset layout','aria-label="Reset order and preferences"')+this.btn('mobile-save','Save settings','aria-label="Save order and settings"')+'</div></dialog>';
 }
 savePreferences(d,record=false){
  if(!this.mobileArrange)this.activateLayoutProfile();const profile=this.activeLayoutProfile,old=this.normalizePreferences(this.mobileOrder),next=this.normalizePreferences(d);
  if(record&&JSON.stringify(old)!==JSON.stringify(next)){const h=this.historyFor(profile);h.undo.push(old);if(h.undo.length>20)h.undo.shift();h.redo=[]}
  this.mobileOrder=next;this.layoutProfiles[profile]=this.normalizePreferences(next);
  try{localStorage.setItem(this.mobileOrderKey(),JSON.stringify({version:2,...this.layoutProfiles.desktop,panels:this.layoutProfiles.phone.panels,profiles:this.layoutProfiles}));this.preferenceNotice=''}catch{this.preferenceNotice='Layout saved for this session only; browser storage is unavailable.'}
  this.applyProfileMap(next);if(!this.tabVisible(this.s.page))this.s.page='overview';this.mobileArrange=null;
 }
 mobileArrangeAction(a,b){
  const d=this.mobileArrange;if(a==='mobile-arrange')return this.openMobileArrange();if(!d)return;const v=b.dataset.value,k=b.dataset.kind;
  if(a==='mobile-order'){const i=Array.isArray(d[k])?d[k].indexOf(v):-1,j=i+Number(b.dataset.direction);if(['panels','tabs','desktopPanels'].includes(k)&&Number.isInteger(i)&&Number.isInteger(j)&&i>=0&&j>=0&&i<d[k].length&&j<d[k].length)[d[k][i],d[k][j]]=[d[k][j],d[k][i]]}
  else if(a==='mobile-position'&&navPositions.includes(v))d.position=v;
  else if(a==='mobile-density'&&['labels','icons'].includes(v))d.navDensity=v;
  else if(a==='mobile-height'&&['compact','standard','large'].includes(v)){d.mapHeight=v;d.heights.map=0;}
  else if(a==='mobile-width'&&d.panels.includes(k)&&['half','full'].includes(v)){d.widths[k]=v;d.spanFractions[k]=v==='full'?1:.5;d.spans[k]=v==='full'?d.desktopColumns:Math.ceil(d.desktopColumns/2)}
  else if(a==='mobile-columns'&&this.profileColumns().includes(Number(v)))this.setBridgeColumns(d,Number(v));
  else if(a==='mobile-controls'&&['standard','compact'].includes(v))d.controlDensity=v;
  else if(a==='mobile-map-mode'&&['2d','3d'].includes(v))d.mapMode=v;
  else if(a==='mobile-visibility'&&['tabs','panels'].includes(k)&&d[k].includes(v)&&v!=='overview'){const field=k==='tabs'?'hiddenTabs':'hiddenPanels';d[field]=d[field].includes(v)?d[field].filter(id=>id!==v):[...d[field],v]}
  else if(a==='mobile-reset')this.mobileArrange=this.profileDefaults(this.settingsProfile??this.layoutProfile());
  else if(a==='mobile-save')this.savePreferences(d,this.editing);
  else if(a==='mobile-shared'&&['appearance','power','layout'].includes(v)&&this.canEdit()){this.savePreferences(d,this.editing);return this.openConfig(v,'')}
  else if(a==='mobile-cancel')this.mobileArrange=null;
  const top=this.q('.mobile-arrange-dialog')?.scrollTop??0,open=this.all('.settings-section').map(el=>el.open);this.render();const dialog=this.q('.mobile-arrange-dialog');if(dialog){this.all('.settings-section').forEach((el,i)=>{if(open[i]!==undefined)el.open=open[i]});dialog.scrollTop=top;}
 }
 navigate(page){
  if(!Object.hasOwn(titles,page)||this.configDialog||this.inspection)return;
  // Never replay a queued adjustment on another page.
  this.clearAdjustments();this.s.page=page;this.render();this.q('.nav button[aria-current=page]')?.focus({preventScroll:true});
 }
 render(){
 if(!this._connected)return;
 this.cancelPanelDrag();if(!this.mobileArrange)this.activateLayoutProfile();this.bridgeViewportKey=this.layoutProfile()+':'+this.bridgeColumns();
 const s=this.s,m=C.metrics(s);let content='';
 if(this.isLive)content=this.livePage();
 else if(s.page==='overview')content='<div class="kpis">'+this.kpi('Internal climate','21.4','°C','Target '+s.target.toFixed(1)+'°C','climate')+this.kpi('Outside','6','°C','Partly cloudy','habitat')+this.kpi('Power draw',m.load,' W','Demo household','energy')+this.kpi('Lights',m.active,' / '+this.zones().length,'Lighting zones','lighting')+'</div><div class="grid"><div class="desktop-only">'+this.model()+'</div><div class="mobile-only">'+this.panel(this.head('Room controls','DEMO')+this.rooms()+this.scenes())+'</div><div class="desktop-only">'+this.light()+'</div></div><div class="triples desktop-only">'+this.energy()+this.security()+this.systems()+'</div><div class="desktop-only">'+this.assistant()+'</div><div class="mobile-only"><div class="panel">'+this.head('NEXUS assistant','DEMO')+this.btn('page','Open command centre','data-value="assistant" style="width:100%"')+'</div></div>';
 else if(s.page==='habitat')content='<div class="grid">'+this.model()+this.light()+'</div>';
 else if(s.page==='lighting')content=this.light();
 else if(s.page==='climate')content=this.climate();
 else if(s.page==='energy')content=this.energy();
 else if(s.page==='security')content=this.security();
 else if(s.page==='systems')content=this.systems();
 else if(s.page==='assistant')content=this.assistant();
 if(!this.isLive)content+=this.devicePanel();this.deviceMarkupLast=this.deviceControls();
 this.shadowRoot.innerHTML='<style>'+NEXUS_STYLE+'</style><div class="app" data-layout-profile="'+this.layoutProfile()+'" data-preview="'+(this.editing?this.layoutPreview:'auto')+'" data-control-density="'+(this.mobileOrder?.controlDensity??'standard')+'" data-nav-sticky="'+(this.mobileOrder?.sticky===true)+'"><header class="header"><div class="brand"><div class="logo"><b>✧</b></div><div><div class="wordmark">NEXUS</div><div class="caps">Orbital home systems</div></div></div><div><div id="clock" class="clock"></div><div class="status '+(this.isLive?(this.ready()?'ha-online':'live-mode'):'')+'">'+(this.editing?'Edit mode':this.isLive?(this.ready()?'Home Assistant connected':'Home Assistant offline'):'Demo mode')+'</div></div></header><div class="frame '+(this.isLive?'live-frame':'')+'" data-nav-position="'+esc(this.mobileOrder?.position??'auto')+'" data-nav-density="'+esc(this.mobileOrder?.navDensity??'labels')+'"><nav class="nav" aria-label="Dashboard">'+nav.filter(([n])=>this.tabVisible(n)).map(([n,i,l])=>'<button aria-label="'+esc(l)+'" title="'+esc(l)+'" data-act="page" data-value="'+n+'" '+(n===s.page?'aria-current="page"':'')+' style="--mobile-order:'+this.mobileOrderIndex('tabs',n)+'"><span class="symbol" aria-hidden="true">'+i+'</span><span class="nav-label">'+l+'</span></button>').join('')+'</nav><main><div class="top"><div><div class="caps">Residential command centre</div><h1>'+titles[s.page]+'</h1></div><div class="top-tools"><span class="caption">v0.2.0-alpha.24</span>'+this.btn('mobile-arrange','⚙ Settings','aria-label="Settings / Arrange mobile"')+((this.canEdit()||this.editing)?this.btn('edit-mode',this.editing?'Done':'⚙ Edit dashboard','aria-pressed="'+this.editing+'" '+(this.pending||this.configBusy?'disabled':'')):'')+'</div></div>'+this.modePanel()+(this.preferenceNotice?'<p class="notice" role="status">'+esc(this.preferenceNotice)+'</p>':'')+content+(!this.isLive||s.page==='systems'?this.liveSection():'')+'</main></div><footer class="footer"><span>'+(this.isLive?'Home Assistant · reported states · assigned devices only':'All device controls simulated · no service calls')+'</span><span>HA test release</span></footer>'+this.configMarkup()+this.inspectionMarkup()+this.mobileArrangeMarkup()+'</div>';
 const dialog=this.q('.config-dialog:not(.inspect-dialog):not(.mobile-arrange-dialog)');if(dialog){dialog.addEventListener('cancel',e=>{e.preventDefault();if(this.configDialog?.confirmDelete)this.confirmRoomDelete(this.configDialog,false);else{const open=this.q('.placement-options:not([hidden])');if(open)this.closePlacement(open.closest('.placement-combo'));else this.closeConfig()}});dialog.showModal?.();this.setupGraph()}const inspection=this.q('.inspect-dialog');if(inspection){inspection.addEventListener('cancel',e=>{e.preventDefault();this.closeInspection()});inspection.showModal?.()}const arrange=this.q('.mobile-arrange-dialog');if(arrange){arrange.addEventListener('cancel',e=>{e.preventDefault();this.mobileArrange=null;this.render()});arrange.showModal?.()}if(this.isLive)this.liveStructureLast=this.liveStructure();this.clock();this.live();this.paintStrip();requestAnimationFrame(()=>this.draw());
 }
 live(){const d=this.q('#live');if(!d)return;d.replaceChildren();for(const id of this.config.read_only_entities??[]){const e=C.readEntity(this._hass,id),row=document.createElement('div'),label=document.createElement('span'),val=document.createElement('b');row.className='row';val.className='liveval';label.textContent=this.deviceName(id);val.textContent=e?e.value+(e.unit?' '+e.unit:''):'Unavailable';row.append(label,val);d.append(row)}}
 clock(){const d=this.q('#clock');if(d)d.textContent=new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}
 modePanel(){
  if(this.editing)return '<div class="mode-banner editing"><span>Edit mode · select a cog to configure. Real device controls are disabled.</span></div>'+(this.canArrangeBridge()?'<div class="bridge-edit-banner"><div><strong>'+this.profileLabel()+' layout</strong><span data-panel-drag-status role="status">Drag a panel handle to move it.</span><span class="caption">Changes save to this browser only.</span></div><div class="layout-preview-tools"><span class="caption">Preview layout</span><div class="controlrow">'+[['auto','Auto'],['desktop','Desktop'],['tablet','Tablet'],['phone','Phone']].map(([v,label])=>this.btn('panel-preview',label,'data-value="'+v+'" aria-pressed="'+(this.layoutPreview===v)+'"')).join('')+'</div></div>'+(this.layoutProfile()!=='phone'?'<div class="bridge-grid-choices"><span class="caption">Grid columns</span><div class="controlrow">'+this.profileColumns().map(n=>this.btn('panel-columns',n+(n===1?' column':' columns'),'data-value="'+n+'" aria-pressed="'+((this.mobileOrder??this.defaultPreferences()).desktopColumns===n)+'"')).join('')+'</div></div>':'')+'<div class="layout-history-tools">'+this.btn('panel-undo','Undo last move',this.historyFor().undo.length?'':'disabled')+this.btn('panel-redo','Redo',this.historyFor().redo.length?'':'disabled')+this.btn('panel-reset','Reset '+this.profileLabel().toLowerCase()+' layout')+'</div>'+(this.resetLayoutConfirm?'<div class="layout-reset-confirm" role="alert"><span>Reset this '+this.profileLabel().toLowerCase()+' layout? Room and device configuration will not change.</span>'+this.btn('panel-reset-confirm','Confirm reset')+this.btn('panel-reset-cancel','Cancel reset')+'</div>':'')+'</div>':this.isLive&&this.s.page!=='overview'?'<div class="bridge-edit-banner"><span>Rearrange panels on the Command Bridge.</span>'+this.btn('page','Open Bridge','data-value="overview"')+'</div>':'')+(this.configStatus?'<p class="config-saved" role="status">'+esc(this.configStatus)+'</p>':'');

  if(!this.isLive)return '<div class="mode-banner"><span>Standalone simulation · no real device commands.</span></div>';
  if(!this.ready())return '<div class="mode-banner active" role="status"><span>Home Assistant connection unavailable · readings and commands unavailable.</span></div>';
  if(typeof this._hass?.callService!=='function')return '<div class="mode-banner active"><span>Home Assistant connected · device commands unavailable.</span></div>';
  return '';
 }
 blurLive(e){const f=e.target.dataset.liveField;if(f&&this.isLive){queueMicrotask(()=>{if(this.isLive&&!this.pending&&!this.adjustQueue.has(f)){delete this.liveDraft[f];this.patchLive()}})}}
 change(e){if(e.target.hasAttribute?.('data-profile-map-level')){if(this.mobileArrange)this.mobileArrange.mapLevel=e.target.value;return}if(e.target.hasAttribute?.('data-profile-panel-height')){if(this.mobileArrange)this.setBridgeHeight(this.mobileArrange,e.target.dataset.profilePanelHeight,Number(e.target.value));return}if(e.target.hasAttribute?.('data-sticky-nav')){if(this.mobileArrange)this.mobileArrange.sticky=e.target.checked;return}if(e.target.hasAttribute?.('data-appearance-device')){const d=this.configDialog;if(d?.kind==='appearance'&&this.appearanceIds(d.draft).includes(e.target.value)){d.appearanceId=e.target.value;this.render()}return}if(e.target.dataset.deviceSlider){void this.sendDevice(e.target.dataset.deviceSlider+'-set',e.target.value,e.target.closest('[data-inspect-device]')?.dataset.inspectDevice);return}if(this.sensorVisibilityChange(e))return;if(e.target.matches?.('[data-device-room]')){const z=e.target.value;this.selectDevice(z,this.pageDeviceIds(z)[0]);return}if(e.target.matches?.('[data-device-id]')){this.selectDevice(this.deviceZone,e.target.value);return}if(e.target.dataset.deviceOption){void this.sendDevice(e.target.dataset.deviceOption,e.target.value,e.target.closest('[data-inspect-device]')?.dataset.inspectDevice);return}if(e.target.matches?.('[data-device-hvac]')){void this.sendDevice('hvac',e.target.value,e.target.closest('[data-inspect-device]')?.dataset.inspectDevice);return}if(e.target.dataset.graph){void this.graphInput(e);return}if(e.target.matches?.('[data-map-level]')){this.mapLevel=e.target.value;this.persistMapView();this.render();return}if(this.layoutInput(e)){if((e.target.dataset.layoutKey==='level'&&e.target.dataset.layoutKind==='room')||e.target.dataset.layoutKey==='kind')this.graphRender();return}if(this.configInput(e))return;const f=e.target.dataset.liveField;if(f&&this.isLive&&!this.editing){const value=f==='brightness'?Number(e.target.value):e.target.value;if(f==='color')this.commitColor(value);else this.queueAdjustment(f,value)}}
 selectMapLight(room,id){
  if(!this.isLive||this.editing||this.configDialog||this.pending||!this._connected||!NexusLive.ids(this.config,room).includes(id))return;
  this.clearAdjustments();if(this.s.page!=='overview'&&this.s.page!=='lighting'||this.s.page==='overview'&&!this.panelVisible('lighting'))this.s.page='lighting';this.liveAll=false;this.liveZone=room;this.liveId=id;this.liveMessage='';this.render();
  const controls=this.q('.live-controls');controls?.focus({preventScroll:true});controls?.scrollIntoView({block:'nearest'});
 }
 mapClick(e,canvas){
  if(this.editing||this.configDialog||this.pending)return;
  const b=canvas.getBoundingClientRect(),x=e.clientX-b.left,y=e.clientY-b.top;
  // CSS pixel hit radius stays independent of device pixel ratio and zoom.
  const nearest=(canvas._mapHits??[]).map(m=>({...m,d:Math.hypot(m.x-x,m.y-y)})).filter(m=>m.d<=22).sort((a,b)=>a.d-b.d)[0];
  if(nearest){if(nearest.kind==='light'&&this.isLive)this.selectMapLight(nearest.room,nearest.id);else this.openInspection(nearest.room,nearest.id,nearest.kind)}
 }
 click(e){const combo=e.target.closest?.('.placement-combo');for(const w of this.all('.placement-combo'))if(w!==combo)this.closePlacement(w);if(e.target.dataset?.placementSearch){this.openPlacement(e.target,true);return}const b=e.target.closest('button[data-act]');if(!b){const canvas=e.target.closest('canvas[data-map-canvas],canvas[data-map-stack]');if(canvas)this.mapClick(e,canvas);return;}let a=b.dataset.act,v=b.dataset.value,s=this.s,r=s.rooms[s.selected];if(b.disabled)return;
 if(a==='placement-open'){const input=combo?.querySelector('[data-placement-search]');if(input?.getAttribute('aria-expanded')==='true')this.closePlacement(combo);else this.openPlacement(input,true);return}
 if(a==='placement-choice'){const d=this.configDialog;if(d?.kind!=='layout'||this.graphState(d).tool!==b.dataset.kind||b.hidden)return;return this.graphInput({target:{dataset:{graph:b.dataset.kind},value:v}})}
 if(a.startsWith('mobile-'))return this.mobileArrangeAction(a,b);
 if(this.mobileArrange)return;
 if(a==='edit-mode')return this.toggleEdit();
 if(a==='panel-handle'||a==='panel-resize')return;
 if(a==='panel-step')return this.stepBridgePanel(v,Number(b.dataset.direction));
 if(a==='panel-undo')return this.undoBridgeMove();
 if(a==='panel-redo')return this.undoBridgeMove(true);
 if(a==='panel-preview')return this.switchLayoutPreview(v);
 if(a==='panel-reset')return this.resetBridgeLayout();
 if(a==='panel-reset-confirm')return this.resetBridgeLayout(true);
 if(a==='panel-reset-cancel'){this.resetLayoutConfirm=false;this.render();return}
 if(a==='panel-width'){if(this.canArrangeBridge()&&this.bridgeLayoutKind()==='desktopPanels'&&mobilePanels.some(p=>p[0]===v)){const d=this.normalizePreferences(this.mobileOrder),cols=this.bridgeColumns(d),span=this.bridgeSpan(d,v,cols);this.setBridgeSpan(d,v,span===cols?Math.ceil(cols/2):cols,cols);this.commitBridgeGeometry(d,v)}return;}
 if(a==='panel-columns'){if(this.canArrangeBridge()&&this.bridgeLayoutKind()==='desktopPanels'){const d=this.normalizePreferences(this.mobileOrder);if(this.profileColumns().includes(Number(v))&&this.setBridgeColumns(d,Number(v)))this.commitBridgeGeometry(d)}return;}
 if(a==='config-open')return this.openConfig(b.dataset.kind,v);
 if(a==='config-cancel')return this.closeConfig();
 if(a==='config-save')return this.saveConfigItem();
 if(a==='appearance-icon'||a==='appearance-reset'){const d=this.configDialog;if(d?.kind!=='appearance'||!d.snapshot||this.configBusy||!this.canEdit())return;if(a==='appearance-reset'){this.updateAppearance(d,'name','');this.updateAppearance(d,'icon','')}else if(!v||NexusConfig.appearanceIcons.includes(v))this.updateAppearance(d,'icon',v);this.render();return}
 if(a.startsWith('layout-'))return this.layoutAction(a,v);
 if(a==='config-device-remove'){
  const d=this.configDialog,z=b.dataset.zone;if(d?.kind!=='room'||d.zone!==z||this.configBusy)return;
  d.draft.devices=NexusLive.deviceMappings({...d.draft,devices:{...d.draft.devices,[z]:NexusLive.deviceIds(d.draft,z).filter(id=>id!==v)}});d.draft.device_power=NexusLive.powerMappings(d.draft);this.render();return;
 }
 if(a==='config-sensor-remove'){
  const d=this.configDialog,z=b.dataset.zone;if(d?.kind!=='room'||d.zone!==z||this.configBusy)return;
  d.draft.sensors=NexusLive.sensorMappings({...d.draft,sensors:{...d.draft.sensors,[z]:NexusLive.sensorIds(d.draft,z).filter(id=>id!==v)}});d.draft.device_power=NexusLive.powerMappings(d.draft);this.render();return;
 }
 if(a==='config-light-remove'){
  const d=this.configDialog,z=b.dataset.zone;if(!d||this.configBusy||!this.zones().includes(z))return;
  d.draft.lights=NexusLive.mappings({...d.draft,lights:{...d.draft.lights,[z]:NexusLive.ids(d.draft,z).filter(id=>id!==v)}});this.render();return;
 }
 if(a==='config-add'||a==='config-remove'){
  const d=this.configDialog;if(!d||d.kind!=='monitor'||this.configBusy)return;
  if(a==='config-remove')d.draft.read_only_entities=d.draft.read_only_entities.filter(id=>id!==v);
  else{const id=this.q('#config-monitor-picker')?.value;if(NexusConfig.entityId(id)&&Object.hasOwn(this._hass?.states??{},id)&&!d.draft.read_only_entities.includes(id)&&d.draft.read_only_entities.length<12)d.draft.read_only_entities.push(id)}
  this.render();return;
 }
 if(this.configDialog)return;
 if(a==='inspect-close')return this.closeInspection();
 if(a==='inspect-switch')return this.inspectSwitch(v,b.dataset.power);
 if(a==='inspect-sensors')return this.openSensorConfig();
 if(a==='inspect-controls'&&this.inspection){const room=this.inspection.room;this.inspection=null;if(this.isLive&&NexusLive.ids(this.config,room).includes(v))return this.selectMapLight(room,v);if(this.controlIds(room).includes(v))return this.selectDevice(room,v);return this.render()}
 if(a==='map-inspect')return this.openInspection(b.dataset.room,v,b.dataset.kind);
 if(a==='map-control')return v.startsWith('switch.')?this.selectDevice(b.dataset.room,v):this.openInspection(b.dataset.room,v,'device');
 if(a==='device-choice')return this.sendDevice(b.dataset.option,v,b.closest('[data-inspect-device]')?.dataset.inspectDevice);
 if(a==='device-power'||['device-target','device-low','device-high','device-humidity'].includes(a))return this.sendDevice(a.slice(7)==='power'?v:a.slice(7),v,b.closest('[data-inspect-device]')?.dataset.inspectDevice);
 if(a==='map-light')return this.selectMapLight(b.dataset.room,v);
 if(a==='page'&&this.isLive)return this.navigate(v);
 if(a==='map-jump'&&this.isLive){if(this.s.page!=='overview'||!this.panelVisible('map')){this.navigate('habitat')}const map=this.q('.floor-plan-panel')??this.q('main > .panel');map?.scrollIntoView({block:'start'});this.q('[data-act="map-mode"]')?.focus({preventScroll:true});return}
 if(['map-mode','map-stair','map-stack','rotate','walls'].includes(a)){
  if(a==='map-mode'&&['2d','3d'].includes(v))this.mapMode=v;
  if(a==='map-stair'&&this.config.layout.levels.some(l=>l.id===v&&l.kind==='floor'))this.mapLevel=v;
  if(a==='map-stack')this.mapStack=!this.mapStack;
  if(['map-mode','map-stair','map-stack'].includes(a))this.persistMapView();
  if(a==='rotate')s.angle=(s.angle+1)%4;
  if(a==='walls')s.walls=!s.walls;
  this.render();this.all('button[data-act]').find(x=>x.dataset.act===a&&x.dataset.value===v)?.focus({preventScroll:true});return;
 }
 if(this.isLive){if(a==='live-all'&&!this.pending){this.clearAdjustments();this.liveAll=!this.liveAll;this.render()}else if(a==='live-zone'&&!this.pending&&this.zones().includes(v)){this.clearAdjustments();this.liveAll=false;this.liveZone=v;this.liveId=NexusLive.ids(this.config,v)[0];this.liveMessage='';this.render()}else if(a==='live-device'&&!this.pending&&NexusLive.ids(this.config,this.liveZone).includes(v)){this.clearAdjustments();this.liveAll=false;this.liveId=v;this.liveMessage='';this.render()}else if(a==='live-color-preset')return this.commitColor(v);else if(a==='live-temperature')return this.queueAdjustment('temperature',Number(v));else if(['room-on','room-off'].includes(a))return this.sendLight(a.slice(5),true);else if(['live-on','live-off'].includes(a))return this.sendLight(a.slice(5));return}
 if(a.startsWith('live-'))return;
 switch(a){case 'page':if(Object.hasOwn(titles,v))s.page=v;break;case 'room':if(this.zones().includes(v)){s.selected=v;s.page='lighting'}break;case 'toggle':C.editRoom(s,s.selected,{on:!r.on});break;case 'colour':C.editRoom(s,s.selected,{colour:v,on:true});break;case 'scene':C.scene(s,v);break;case 'tempdown':C.setTarget(s,s.target-.5);break;case 'tempup':C.setTarget(s,s.target+.5);break;case 'camera':s.camera=v==='Driveway'?'Driveway':'Front door';break;case 'alarm':s.alarm=!s.alarm;break;default:return}this.render();const newB=this.all('button[data-act]').find(x=>x.dataset.act===a&&x.dataset.value===v);newB?.focus({preventScroll:true});}
 input(e){if(e.target.hasAttribute?.('data-appearance-name')){const d=this.configDialog;this.updateAppearance(d,'name',e.target.value);const preview=this.q('[data-appearance-preview]');if(preview&&d)preview.textContent=this.deviceName(d.appearanceId,undefined,d.draft);return}if(e.target.dataset.deviceSlider){const v=e.target.value,u=e.target.dataset.unit;e.target.closest('[data-target-deck]').querySelector('[data-target-preview]').textContent=v+(u==='%'?'%':u?' '+u:'');return}if(e.target.dataset.placementSearch){this.filterPlacement(e.target);return}if(e.target.dataset.rgbChannel){if(this.canControl()){const v=['red','green','blue'].map(k=>Number(this.q('[data-rgb-channel="'+k+'"]')?.value??0).toString(16).padStart(2,'0')).join('');this.commitColor('#'+v)}return}if(this.configDialog){this.layoutInput(e);return;}const lf=e.target.dataset.liveField;if(lf){if(!this.canControl())return;if(lf==='color'){this.commitColor(e.target.value);return}this.liveDraft[lf]=lf==='brightness'?Number(e.target.value):e.target.value;if(lf==='brightness'&&this.q('#live-brightness-val'))this.q('#live-brightness-val').textContent=e.target.value+'%';return}if(this.isLive)return;let f=e.target.dataset.field,s=this.s;if(f==='selected'){if(this.zones().includes(e.target.value))s.selected=e.target.value;this.render();return}if(f==='effect'){C.editRoom(s,s.selected,{effect:e.target.value,on:true});this.render();return}if(f==='brightness'||f==='speed'){const val=Number(e.target.value);C.editRoom(s,s.selected,f==='brightness'?{brightness:val,on:true}:{speed:val});const r=s.rooms[s.selected];const text=this.q(f==='brightness'?'#brightval':'#speedval');if(text)text.textContent=r[f]+'%';const st=this.q('#lightstate');if(st)st.textContent=r.on?'On · '+r.brightness+'% brightness':'Off';this.q('.switch')?.setAttribute('aria-checked',String(r.on));this.all('.scene').forEach(b=>b.setAttribute('aria-pressed','false'));const m=C.metrics(s);if(this.q('#gridload'))this.q('#gridload').textContent=m.grid+' W';if(this.q('#homeload'))this.q('#homeload').textContent=m.load+' W';const ks=this.all('.kpi strong');if(ks.length===4){ks[2].innerHTML=m.load+'<em> W</em>';ks[3].innerHTML=m.active+'<em> / '+this.zones().length+'</em>'}this.paintStrip();this.draw()}}
 submit(e){e.preventDefault();if(this.isLive||this.configDialog)return;const v=this.q('#command')?.value;if(v){this.s.reply=C.command(this.s,v);this.render();this.q('#command')?.focus({preventScroll:true})}}
 paintStrip(){const r=this.s.rooms[this.s.selected],t=this.phase*r.speed*.015;this.all('.strip i').forEach((x,i)=>{let c=C.palette[r.colour],o=r.on?Math.max(.1,r.brightness/100):.06;if(r.effect==='Aurora')c='hsl('+(175+45*Math.sin(i*.36+t*.08))+' 85% 65%)';if(r.effect==='Rainbow chase')c='hsl('+((i*15+t*6)%360)+' 90% 65%)';if(r.effect==='Pulse')o*=.4+.6*(1+Math.sin(t*.12))/2;x.style.setProperty('--led',c);x.style.opacity=o})}
 canvas(c){if(!c)return null;let b=c.getBoundingClientRect();if(!b.width||!b.height)return null;let d=Math.min(devicePixelRatio||1,2,4096/Math.max(b.width,b.height));c.width=Math.round(b.width*d);c.height=Math.round(b.height*d);let ctx=c.getContext('2d');if(!ctx)return null;ctx.scale(d,d);return [ctx,b.width,b.height];}
 draw(){this.drawGraph();this.drawModel();for(const c of this.all('[data-map-canvas]'))this.drawLayout(c);this.drawStack();this.drawCamera()}
 drawModel(){const a=this.canvas(this.q('#model'));if(!a)return;const [g,w,h]=a,s=this.s,sc=Math.min(w/19,h/11)*.87,ang=s.angle*Math.PI*.5,cos=Math.cos(ang),sin=Math.sin(ang);function p(x,y,z=0){let a=x-5,b=y-4,X=a*cos-b*sin,Y=a*sin+b*cos;return [w/2+(X-Y)*sc,h*.54+(X+Y)*sc*.48-z*sc*.85]}function poly(v,fill,stroke){g.beginPath();v.forEach((a,i)=>i?g.lineTo(...p(...a)):g.moveTo(...p(...a)));g.closePath();g.fillStyle=fill;g.fill();g.strokeStyle=stroke;g.lineWidth=.85;g.stroke()}function box(x,y,w,d,z,height,top){let v=[[x,y,z],[x+w,y,z],[x+w,y+d,z],[x,y+d,z]],u=v.map(a=>[a[0],a[1],z+height]);let faces=[[0,1],[1,2],[2,3],[3,0]].sort((a,b)=>(p(...v[a[0]])[1]+p(...v[a[1]])[1])-(p(...v[b[0]])[1]+p(...v[b[1]])[1]));faces.slice(-2).forEach(([i,j])=>poly([v[i],v[j],u[j],u[i]],'#163140','#527e8d'));poly(u,top,'#6396a5')}g.fillStyle='#091723';g.fillRect(0,0,w,h);for(let n=-3;n<=13;n++){for(let k=0;k<2;k++){g.beginPath();g.moveTo(...(k?p(-3,n,-.4):p(n,-3,-.4)));g.lineTo(...(k?p(13,n,-.4):p(n,11,-.4)));g.strokeStyle='#203b48';g.stroke()}}box(-.2,-.2,10.4,8.4,-.4,.4,'#173341');let z=this.config.layout.rooms.map(r=>[r.x,r.y,r.w,r.h]);z.forEach(([x,y,w,d],i)=>{let r=s.rooms[C.roomNames[i]],c=C.palette[r.colour];poly([[x,y,0],[x+w,y,0],[x+w,y+d,0],[x,y+d,0]],r.on?c+'35':'#132938',C.roomNames[i]===s.selected?c:'#486b7b')});let f=[[.4,.4,3.2,.8,0,.65,'#345769'],[.4,1.2,.8,2.1,0,.65,'#345769'],[2,1.9,1.5,.8,0,.3,'#315664'],[6.15,.35,3.4,.7,0,.9,'#4b6771'],[8.95,1.1,.7,2.7,0,.9,'#4b6771'],[7,1.9,1.4,.8,0,.85,'#486475'],[.5,4.75,3,.75,0,.8,'#345569'],[1,4.8,1.8,.15,.8,.48,'#78a4b4'],[2.1,5.8,.8,.8,0,.5,'#375667'],[6.25,4.6,2.5,2.1,0,.52,'#58778b'],[6.25,4.6,1.1,.55,.52,.15,'#a0b5be'],[7.6,4.6,1.1,.55,.52,.15,'#a0b5be']];f.sort((a,b)=>p(a[0]+a[2]/2,a[1]+a[3]/2)[1]-p(b[0]+b[2]/2,b[1]+b[3]/2)[1]).forEach(v=>box(...v));if(s.walls){let a=[[0,0,10,.12],[0,0,.12,8],[9.88,0,.12,8],[0,7.88,10,.12],[5.94,0,.12,3.6],[5.94,5,.12,3],[0,3.94,4.6,.12],[6.8,3.94,3.2,.12]];a.sort((a,b)=>p(a[0]+a[2]/2,a[1]+a[3]/2)[1]-p(b[0]+b[2]/2,b[1]+b[3]/2)[1]);a.forEach((v,i)=>box(...v,0,i<4?.7:.25,'#3b6575'))}z.forEach(([x,y,w,d],i)=>{let n=C.roomNames[i],r=s.rooms[n],pos=p(x+w/2,y+d/2,1.25);g.font='600 11px system-ui';let tw=g.measureText(n).width;g.fillStyle='#091824';g.fillRect(pos[0]-tw/2-6,pos[1]-10,tw+12,20);g.strokeStyle=n===s.selected?C.palette[r.colour]:'#496c7b';g.strokeRect(pos[0]-tw/2-6,pos[1]-10,tw+12,20);g.fillStyle=n===s.selected?C.palette[r.colour]:'#c1d9e3';g.textAlign='center';g.textBaseline='middle';g.fillText(n,pos[0],pos[1])})}
 mapProjection(rooms,three){
  const angle=three?this.s.angle*Math.PI/2:0,cos=Math.cos(angle),sin=Math.sin(angle);
  const world=(x,y)=>{if(!three)return [x,y];const X=x*cos-y*sin,Y=x*sin+y*cos;return [X-Y,(X+Y)*.5]};
  const vertices=rooms.flatMap(r=>C.corners(r).map(q=>world(...q))),xs=vertices.map(p=>p[0]),ys=vertices.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  return {world,cx:(minX+maxX)/2,cy:(minY+maxY)/2,w:Math.max(1,maxX-minX),h:Math.max(1,maxY-minY)};
 }
 paintFloor(g,rooms,proj,floorH,sc,three){
  const s=this.s,l=this.config.layout;
  function poly(points,fill,stroke){g.beginPath();points.forEach((p,i)=>i?g.lineTo(...p):g.moveTo(...p));g.closePath();g.fillStyle=fill;g.fill();g.strokeStyle=stroke;g.lineWidth=1;g.stroke()}
  const rgba=(rgb,a)=>'rgba('+rgb.join(',')+','+a+')';
  for(const r of rooms){
    const state=s.rooms[r.id],c=C.palette[state.colour],points=C.corners(r).map(p=>proj(...p));
    if(!this.isLive){poly(points,state.on?c+'35':'#132938',r.id===s.selected?c:'#7596a4');continue}
    const glow=NexusLive.roomGlow(this._hass,this.config,r.id);
    poly(points,'#132938',r.id===this.liveZone?'#97f3ff':'#7596a4');
    if(glow){
      g.save();g.beginPath();points.forEach((p,i)=>i?g.lineTo(...p):g.moveTo(...p));g.closePath();g.clip();
      g.fillStyle=rgba(glow.rgb,.09+.30*glow.strength);g.fillRect(0,0,g.canvas.width,g.canvas.height);
      for(const marker of l.markers??[]){if(marker.room!==r.id)continue;const light=NexusLive.glow(NexusLive.info(this._hass,marker.entity_id));if(!light||!light.strength)continue;
        const [x,y]=proj(r.x+marker.x,r.y+marker.y),radius=Math.max(12,Math.min(100,sc*Math.max(r.w,r.h)*.65)),gradient=g.createRadialGradient(x,y,0,x,y,radius);
        gradient.addColorStop(0,rgba(light.rgb,.7*light.strength));gradient.addColorStop(1,rgba(light.rgb,0));g.fillStyle=gradient;g.fillRect(x-radius,y-radius,radius*2,radius*2);
      }g.restore();
    }
  }
  const segments=C.wallSegments(rooms,l.features??[]).sort((a,b)=>proj(...a.a)[1]+proj(...a.b)[1]-proj(...b.a)[1]-proj(...b.b)[1]);
  for(const {a:p,b:q,kind,sensor} of segments){if(kind==='wall'&&floorH){poly([proj(...p),proj(...q),proj(...q,floorH),proj(...p,floorH)],'#3b657580','#6b9aab');continue}if(kind==='wall'&&three)continue;
    if(kind==='window'&&floorH){
      const tint=sensor?NexusLive.contactInfo(this._hass,sensor).color:'#7edfff';
      poly([proj(...p),proj(...q),proj(...q,floorH*.28),proj(...p,floorH*.28)],'#3b657580','#6b9aab');
      poly([proj(...p,floorH*.28),proj(...q,floorH*.28),proj(...q,floorH),proj(...p,floorH)],tint+'35',tint);
    }
    g.beginPath();g.moveTo(...proj(...p));g.lineTo(...proj(...q));const contact=sensor?NexusLive.contactInfo(this._hass,sensor):null;g.strokeStyle=contact?.color??(kind==='window'?'#7edfff':kind==='door'?'#ffdb8c':kind==='divider'?'#ff8b9a':'#7596a4');g.lineWidth=kind==='wall'?1.3:kind==='window'?5:3;g.setLineDash(kind==='divider'||contact?.value==='Unavailable'?[5,4]:[]);g.stroke();g.setLineDash([]);
    if(kind==='window'){g.lineWidth=1;g.strokeStyle='#132938';g.stroke();}
    if(contact){const [x,y]=proj((p[0]+q[0])/2,(p[1]+q[1])/2);g.fillStyle='#091824';g.fillRect(x-6,y-6,12,12);g.strokeStyle=contact.color;g.strokeRect(x-6,y-6,12,12);g.fillStyle=contact.color;g.font='700 10px system-ui';g.textAlign='center';g.textBaseline='middle';g.fillText(contact.value==='Open'?'O':contact.value==='Closed'?'C':'?',x,y);const f=(l.features??[]).find(f=>f.sensor===sensor&&rooms.some(r=>r.id===f.room));if(f)g.canvas._mapHits.push({kind:'sensor',room:f.room,id:sensor,x,y})}}
  g.font='600 11px system-ui';g.textAlign='center';g.textBaseline='middle';
  for(const r of rooms){const part=C.parts(r).sort((a,b)=>b.w*b.h-a.w*a.h)[0]??r,p=proj(part.x+part.w/2,part.y+part.h/2),max=Math.max(24,Math.min(150,Math.min(part.w,part.h)*sc*.85));let n=r.name;while(n.length>1&&g.measureText(n).width>max)n=n.slice(0,-1);if(n!==r.name)n=n.slice(0,-1)+'…';g.fillStyle='#091824';const tw=g.measureText(n).width;g.fillRect(p[0]-tw/2-4,p[1]-8,tw+8,16);g.fillStyle=r.id===(this.isLive?this.liveZone:s.selected)?'#97f3ff':'#d4e5ed';g.fillText(n,...p)}
  for(const link of l.stairs??[]){for(const [here,other] of [[link.from,link.to],[link.to,link.from]]){if(!rooms.some(r=>r.id===here.room))continue;const point=C.stairPoint(l.rooms,here),target=C.stairPoint(l.rooms,other);if(!point||!target)continue;const floors=C.floorLevels(l),up=floors.findIndex(v=>v.id===target.level)>floors.findIndex(v=>v.id===point.level),p=proj(point.x,point.y,three?floorH/2:0);this.paintStair(g,p,up?'↑':'↓')}}
  for(const [i,m] of (l.markers??[]).entries()){const r=rooms.find(r=>r.id===m.room);if(!r)continue;const point=proj(r.x+m.x,r.y+m.y),selected=this.isLive&&m.room===this.liveZone&&m.entity_id===this.targetId();this.paintLightMarker(g,point,i+1,this.isLive?NexusLive.info(this._hass,m.entity_id)??{id:m.entity_id}:{id:m.entity_id},!this.isLive,selected);g.canvas._mapHits.push({kind:'light',room:m.room,id:m.entity_id,x:point[0],y:point[1]})}
  for(const [i,m] of (l.sensor_markers??[]).entries()){const r=rooms.find(r=>r.id===m.room);if(!r)continue;const p=proj(r.x+m.x,r.y+m.y);this.paintSensorMarker(g,p,i+1,NexusLive.sensorInfo(this._hass,m.entity_id)??{id:m.entity_id});g.canvas._mapHits.push({kind:'sensor',room:m.room,id:m.entity_id,x:p[0],y:p[1]})}
  for(const [i,m] of (l.device_markers??[]).entries()){const r=rooms.find(r=>r.id===m.room);if(!r)continue;const p=proj(r.x+m.x,r.y+m.y);this.paintDeviceMarker(g,p,i+1,NexusLive.deviceInfo(this._hass,m.entity_id)??{id:m.entity_id},false,m.room===this.deviceZone&&m.entity_id===this.deviceId);g.canvas._mapHits.push({kind:'device',room:m.room,id:m.entity_id,x:p[0],y:p[1]})}
  for(const [i,m] of (l.hardware_markers??[]).entries()){const r=rooms.find(r=>r.id===m.room);if(!r)continue;const p=proj(r.x+m.x,r.y+m.y);this.paintHardwareMarker(g,p,i+1,NexusLive.hardwareReadings(this._hass,this.hardware(m.device_id)).some(e=>e.available),m.device_id);g.canvas._mapHits.push({kind:'hardware',room:m.room,id:m.device_id,x:p[0],y:p[1]})}
 }
 paintIconMarker(g,p,id,index,color,selected=false,unavailable=false,type=null){
  const [x,y]=p,icon=this.appearanceFor(id).icon?this.icon(id):type?deviceIcons[type]:this.icon(id);g.save();g.beginPath();g.arc(x,y,14,0,2*Math.PI);g.fillStyle='#091923';g.fill();g.lineWidth=selected?2.8:1.6;g.strokeStyle=selected?'#b5efff':color;if(unavailable)g.setLineDash([2,2]);g.stroke();g.setLineDash([]);
  g.save();g.translate(x-9,y-12);g.scale(.75,.75);g.strokeStyle=color;g.lineWidth=1.8;g.lineCap='round';g.lineJoin='round';g.stroke(new Path2D(icon[1]));g.restore();
  g.font='700 8px system-ui';g.textAlign='center';g.textBaseline='middle';g.fillStyle=color;g.fillText(String(index),x,y+9);g.restore();
 }
 paintHardwareMarker(g,p,n,available,id){this.paintIconMarker(g,p,id,'H'+n,available?'#e3b6fa':'#879bab',false,!available)}
 paintDeviceMarker(g,p,n,e,draft=false,selected=false){this.paintIconMarker(g,p,e?.id,'D'+n,draft?'#cbe8ad':!e?.available?'#879bab':e.active?'#90edb2':'#b9c9a2',selected,!draft&&!e?.available)}
 paintSensorMarker(g,p,n,e,draft=false){this.paintIconMarker(g,p,e?.id,'S'+n,draft?'#b0c8ff':!e?.available?'#879bab':e.active?'#ffb36e':'#a6d6ff',false,!draft&&!e?.available)}
 paintLightMarker(g,p,n,e,demo=false,selected=false){const glow=NexusLive.glow(e),color=glow?'rgb('+glow.rgb.join(',')+')':demo?'#b5efff':e?.available?'#a0adbd':'#ffb88c';this.paintIconMarker(g,p,e?.id,n,color,selected,!demo&&!e?.available,'light')}
 paintStair(g,p,arrow){
  const [x,y]=p;g.save();g.fillStyle='#092c36';g.strokeStyle='#a0f4c7';g.lineWidth=1.5;g.fillRect(x-10,y-10,20,20);g.strokeRect(x-10,y-10,20,20);g.fillStyle='#a0f4c7';g.font='700 15px system-ui';g.textAlign='center';g.textBaseline='middle';g.fillText(arrow,x,y);g.restore()
 }
 drawLayout(canvas){
  const a=this.canvas(canvas);if(!a)return;canvas._mapHits=[];const [g,w,h]=a,rooms=this.config.layout.rooms.filter(r=>r.level===canvas.dataset.mapCanvas),three=this.mapMode==='3d';g.fillStyle='#091723';g.fillRect(0,0,w,h);
  if(!rooms.length){g.fillStyle='#a9bac8';g.textAlign='center';g.font='14px system-ui';g.fillText('No rooms on this level',w/2,h/2);return}
  const p=this.mapProjection(rooms,three),sc=Math.min((w-32)/p.w,(h-45)/p.h),floorH=three&&this.s.walls?Math.min(22,sc*.45):0;
  const proj=(x,y,z=0)=>{const [X,Y]=p.world(x,y);return [w/2+(X-p.cx)*sc,h/2+(Y-p.cy)*sc+floorH/2-z]};this.paintFloor(g,rooms,proj,floorH,sc,three)
 }
 drawStack(){
  const canvas=this.q('[data-map-stack]'),a=this.canvas(canvas);if(!a)return;canvas._mapHits=[];const [g,w,h]=a,l=this.config.layout,floors=C.floorLevels(l),rooms=l.rooms.filter(r=>floors.some(v=>v.id===r.level));g.fillStyle='#091723';g.fillRect(0,0,w,h);if(!rooms.length||floors.length<2)return;
  const p=this.mapProjection(rooms,true),slot=h/floors.length,sc=Math.min((w-48)/p.w,(slot-62)/p.h),wall=this.s.walls?Math.min(22,sc*.45):0;
  const projFor=id=>{const index=floors.findIndex(v=>v.id===id),center=(floors.length-index-.5)*slot;return (x,y,z=0)=>{const [X,Y]=p.world(x,y);return [w/2+(X-p.cx)*sc,center+(Y-p.cy)*sc+wall/2-z]}};
  // All levels share the same world origin, scale and rotation. Detached buildings are separate.
  g.strokeStyle='#427486';g.lineWidth=1;g.setLineDash([4,6]);for(const [x,y] of [C.corners(rooms[0])[0],C.corners(rooms[0])[2]]){const lower=projFor(floors[0].id)(x,y),upper=projFor(floors.at(-1).id)(x,y);if(lower[0]>=10&&lower[0]<=w-10){g.beginPath();g.moveTo(...lower);g.lineTo(...upper);g.stroke()}}
  g.strokeStyle='#a0f4c7';g.lineWidth=2;g.setLineDash([5,4]);for(const link of l.stairs??[]){const a=C.stairPoint(l.rooms,link.from),b=C.stairPoint(l.rooms,link.to);if(!a||!b)continue;g.beginPath();g.moveTo(...projFor(a.level)(a.x,a.y,wall/2));g.lineTo(...projFor(b.level)(b.x,b.y,wall/2));g.stroke()}g.setLineDash([]);
  for(const v of floors){const rs=rooms.filter(r=>r.level===v.id),proj=projFor(v.id);this.paintFloor(g,rs,proj,wall,sc,true);g.fillStyle='#a6e7f3';g.font='600 12px system-ui';g.textAlign='left';g.textBaseline='top';g.fillText(v.name,12,(floors.length-1-floors.indexOf(v))*slot+10,w-24);if(!rs.length){g.textAlign='center';g.fillStyle='#a9bac8';g.fillText('No rooms on this level',w/2,(floors.length-floors.indexOf(v)-.5)*slot)}}
 }
 drawCamera(){const a=this.canvas(this.q('#camera'));if(!a)return;const [g,w,h]=a;g.fillStyle='#243a3f';g.fillRect(0,0,w,h);function p(v,c){g.beginPath();v.forEach((x,i)=>i?g.lineTo(x[0]*w,x[1]*h):g.moveTo(x[0]*w,x[1]*h));g.closePath();g.fillStyle=c;g.fill()}if(this.s.camera==='Front door'){p([[0,0],[.35,0],[.35,.75],[0,1]],'#4c5651');p([[.35,0],[.57,0],[.57,.85],[.35,.75]],'#283636');p([[.5,1],[.69,.35],[.88,.35],[1,1]],'#65716c');p([[.79,0],[1,0],[1,.5],[.85,.43]],'#2b4037')}else{p([[0,1],[.35,.35],[.68,.35],[1,1]],'#5e6664');p([[0,0],[.28,0],[.35,.35],[0,.85]],'#3a4743');p([[.84,0],[1,0],[1,.8],[.68,.35]],'#263d34');p([[.46,.45],[.7,.45],[.75,.76],[.41,.76]],'#99a4a6');p([[.5,.5],[.66,.5],[.68,.6],[.47,.6]],'#293e46')}g.fillStyle='#b8d4c70d';for(let i=0;i<h;i+=4)g.fillRect(0,i,w,1);g.strokeStyle='#b4ccbf88';g.strokeRect(7,7,w-14,h-14)}
}
class NexusEditor extends HTMLElement{
 constructor(){super();this.attachShadow({mode:'open'});this.config={};this.signature='';this.shadowRoot.addEventListener('change',e=>this.changed(e));this.shadowRoot.addEventListener('click',e=>{const b=e.target.closest('button[data-zone]');if(b)this.remove(b.dataset.zone,b.dataset.id)});}
 setConfig(c){this.config={...c,lights:NexusLive.mappings(c)};this.render();}
 set hass(h){this._hass=h;const sig=JSON.stringify(NexusLive.choices(h));if(sig!==this.signature){this.signature=sig;this.render()}}
 connectedCallback(){this.render()}
 update(zone,ids){this.config={...this.config,lights:NexusLive.mappings({...this.config,lights:{...this.config.lights,[zone]:ids}})};if(this.config.layout?.markers)this.config.layout=NexusConfig.normalize(this.config).layout;this.render();this.dispatchEvent(new CustomEvent('config-changed',{detail:{config:this.config},bubbles:true,composed:true}));}
 changed(e){const z=e.target.dataset.zone,id=e.target.value;if(C.zones(this.config).includes(z)&&NexusLive.choices(this._hass).some(x=>x.id===id))this.update(z,[...NexusLive.ids(this.config,z),id]);}
 remove(z,id){if(C.zones(this.config).includes(z))this.update(z,NexusLive.ids(this.config,z).filter(x=>x!==id))}
 render(){const options=NexusLive.choices(this._hass);this.shadowRoot.innerHTML='<style>:host{display:block}label{display:block;font-weight:500;margin:14px 0 5px}select{width:100%;box-sizing:border-box;font:inherit;padding:10px;color:var(--primary-text-color,#eee);background:var(--card-background-color,#17232a);border:1px solid var(--divider-color,#647480);border-radius:6px}p{color:var(--secondary-text-color,#aaa);font-size:13px}.assigned{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 0}button{font:inherit;padding:6px}</style><h3>Assign live lights</h3><p>Add one or more lights per room. Saving only changes configuration; live control is opt-in.</p>'+C.zones(this.config).map(z=>{const ids=NexusLive.ids(this.config,z);const name=C.layout(this.config).rooms.find(r=>r.id===z).name;return '<div><label>'+esc(name)+'</label>'+ids.map(id=>'<div class="assigned"><span>'+esc(id)+'</span><button data-zone="'+esc(z)+'" data-id="'+esc(id)+'">Remove</button></div>').join('')+'<select aria-label="Add light to '+esc(name)+'" data-zone="'+esc(z)+'"><option value="">Choose a light</option>'+options.filter(o=>!ids.includes(o.id)).map(o=>'<option value="'+esc(o.id)+'">'+esc(NexusConfig.appearance(this.config)[o.id]?.name??o.name)+'</option>').join('')+'</select></div>'}).join('');}
}
if(!customElements.get('nexus-dashboard-editor'))customElements.define('nexus-dashboard-editor',NexusEditor);
if(!customElements.get('nexus-dashboard'))customElements.define('nexus-dashboard',NexusDashboard);
})();
