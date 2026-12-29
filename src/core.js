/* NEXUS simulation core: deliberately never calls Home Assistant services. */
const NexusCore = (() => {
  const palette = {'Cyan':'#5ee8ef','Warm white':'#ffdb9c','Cool white':'#eaf4ff','Violet':'#c3a3ff','Amber':'#ffad72','Mint':'#6ee6b6'};
  const roomNames = ['Living room','Kitchen','Office','Bedroom'];
  // Room IDs are immutable; legacy names remain IDs so existing light mappings survive.
  const defaultLayout=()=>({version:1,levels:[{id:'floor-1',name:'Floor 1',kind:'floor'}],
    rooms:roomNames.map((id,i)=>({id,name:id,level:'floor-1',x:[0,6,0,6][i],y:i<2?0:4,w:i%2?4:6,h:4}))});
  const validId=(id,legacy=false)=>typeof id==='string'&&((legacy&&roomNames.includes(id))||/^(room|floor)-[1-9][0-9]{0,5}$/.test(id));
  const validName=n=>typeof n==='string'&&n.trim().length>0&&n.length<=64;
  function layout(config){
    const l=config?.layout;if(l===undefined)return defaultLayout();
    if(!l||l.version!==1||!Array.isArray(l.levels)||!Array.isArray(l.rooms)||l.levels.length<1||l.levels.length>16||l.rooms.length<1||l.rooms.length>64)throw Error('Invalid layout: use 1–16 levels and 1–64 rooms.');
    const levels=l.levels.map(v=>{if(!v||!validId(v.id)||!validName(v.name)||!['floor','building'].includes(v.kind))throw Error('Invalid level.');return {id:v.id,name:v.name.trim(),kind:v.kind};});
    const levelIds=new Set(levels.map(v=>v.id));if(levelIds.size!==levels.length)throw Error('Duplicate level ID.');
    const rooms=l.rooms.map(r=>{if(!r||!validId(r.id,true)||!validName(r.name)||!levelIds.has(r.level)||![r.x,r.y,r.w,r.h].every(Number.isInteger)||r.x<0||r.y<0||r.w<1||r.h<1||r.x+r.w>1000||r.y+r.h>1000)throw Error('Invalid room name, level or grid coordinates.');return {id:r.id,name:r.name.trim(),level:r.level,x:r.x,y:r.y,w:r.w,h:r.h};});
    if(new Set(rooms.map(r=>r.id)).size!==rooms.length)throw Error('Duplicate room ID.');
    for(let i=0;i<rooms.length;i++)for(let j=i+1;j<rooms.length;j++){const a=rooms[i],b=rooms[j];if(a.level===b.level&&a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h)throw Error('Rooms overlap: '+a.name+' and '+b.name+'.');}
    return {version:1,levels,rooms};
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
    if(typeof id!=='string'||!hass?.states||!Object.hasOwn(hass.states,id)) return null;
    const v=hass.states[id];
    if(!v||['unavailable','unknown'].includes(v.state)) return null;
    return {value:String(v.state), unit:String(v.attributes?.unit_of_measurement??''),name:String(v.attributes?.friendly_name??id)};
  }
  return {layout,defaultLayout,zones,nextId,addRoom,syncRooms,initialState,metrics,editRoom,setTarget,scene,command,readEntity,palette,roomNames,effects,clamp};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=NexusCore;
