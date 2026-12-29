/* NEXUS simulation core: deliberately never calls Home Assistant services. */
const NexusCore = (() => {
  const palette = {'Cyan':'#5ee8ef','Warm white':'#ffdb9c','Cool white':'#eaf4ff','Violet':'#c3a3ff','Amber':'#ffad72','Mint':'#6ee6b6'};
  const roomNames = ['Living room','Kitchen','Office','Bedroom'];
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
    if(['cinema mode','night mode','focus mode'].includes(t)){const name=t.split(' ')[0];scene(s,name[0].toUpperCase()+name.slice(1));return name+' scene simulated.';}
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
  return {initialState,metrics,editRoom,setTarget,scene,command,readEntity,palette,roomNames,effects,clamp};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=NexusCore;
