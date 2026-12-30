/* Explicit, capability-aware lighting actions. No discovery or state update sends commands. */
const NexusLive = (() => {
  const zones = NexusCore.roomNames;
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
      .map(([id,e])=>({id,name:String(e?.attributes?.friendly_name ?? id)}))
      .sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
  }
  function info(hass,id) {
    if (!lightId(id) || !Object.hasOwn(hass?.states ?? {},id)) return null;
    const e = hass.states[id], a = e?.attributes ?? {};
    const modes = Array.isArray(a.supported_color_modes) ? a.supported_color_modes : [];
    const available = hass.connected !== false && ['on','off'].includes(e?.state);
    return {id, name:String(a.friendly_name??id), state:available?e.state:'unavailable',
      available, mode:typeof a.color_mode==='string'?a.color_mode:null, dim:modes.some(m=>dimModes.includes(m)), color:modes.some(m=>colorModes.includes(m)),
      temperature:modes.includes('color_temp'),
      minKelvin:Number.isInteger(a.min_color_temp_kelvin)&&a.min_color_temp_kelvin>0?a.min_color_temp_kelvin:2000,
      maxKelvin:Number.isInteger(a.max_color_temp_kelvin)&&a.max_color_temp_kelvin>0?a.max_color_temp_kelvin:6535,
      kelvin:Number.isInteger(a.color_temp_kelvin)?a.color_temp_kelvin:null,
      brightness:Number.isFinite(a.brightness)?Math.round(Math.min(255,Math.max(0,a.brightness))*100/255):null,
      rgb:Array.isArray(a.rgb_color)&&a.rgb_color.length===3&&a.rgb_color.every(v=>Number.isInteger(v)&&v>=0&&v<=255)?a.rgb_color:null,
      effects:Array.isArray(a.effect_list)?a.effect_list.filter(e=>typeof e==='string'):[],
      effect:typeof a.effect==='string'?a.effect:null};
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
    return {id,name:String(a.friendly_name??id),kind,available,raw:available?raw:null,value,contact,motion,active:available&&binary&&raw==='on',lastChanged:available?String(e.last_changed??''):''};
  }
  const sensorChoices=hass=>Object.keys(hass?.states??{}).filter(NexusCore.sensorId).map(id=>sensorInfo(hass,id)).sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
  const contactInfo=(hass,id)=>{const e=sensorInfo(hass,id);if(!e?.available||!e.contact)return {value:'Unavailable',color:'#879bab'};return {value:e.raw==='on'?'Open':'Closed',color:e.raw==='on'?'#ffb36e':'#70e4cf'};};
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
  function roomRequest(hass,config,zone,action,armed){
    if(!armed||!['on','off'].includes(action)||typeof hass?.callService!=='function'||hass.connected===false)return null;
    const all=ids(config,zone),available=all.filter(id=>info(hass,id)?.available);
    if(!available.length)return null;
    return {domain:'light',service:action==='on'?'turn_on':'turn_off',data:{},target:{entity_id:available},skipped:all.length-available.length};
  }
  return {zones,lightId,ids,mappings,choices,info,request,roomRequest,presets,glow,roomGlow,sensorIds,sensorMappings,sensorInfo,sensorChoices,contactInfo};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=NexusLive;
