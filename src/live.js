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
      available, dim:modes.some(m=>dimModes.includes(m)), color:modes.some(m=>colorModes.includes(m)),
      temperature:modes.includes('color_temp'),
      minKelvin:Number.isInteger(a.min_color_temp_kelvin)&&a.min_color_temp_kelvin>0?a.min_color_temp_kelvin:2000,
      maxKelvin:Number.isInteger(a.max_color_temp_kelvin)&&a.max_color_temp_kelvin>0?a.max_color_temp_kelvin:6535,
      kelvin:Number.isInteger(a.color_temp_kelvin)?a.color_temp_kelvin:null,
      brightness:Number.isFinite(a.brightness)?Math.round(Math.min(255,Math.max(0,a.brightness))*100/255):null,
      rgb:Array.isArray(a.rgb_color)&&a.rgb_color.length===3&&a.rgb_color.every(v=>Number.isInteger(v)&&v>=0&&v<=255)?a.rgb_color:null,
      effects:Array.isArray(a.effect_list)?a.effect_list.filter(e=>typeof e==='string'):[],
      effect:typeof a.effect==='string'?a.effect:null};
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
  function roomRequest(hass,config,zone,action,armed){
    if(!armed||!['on','off'].includes(action)||typeof hass?.callService!=='function'||hass.connected===false)return null;
    const all=ids(config,zone),available=all.filter(id=>info(hass,id)?.available);
    if(!available.length)return null;
    return {domain:'light',service:action==='on'?'turn_on':'turn_off',data:{},target:{entity_id:available},skipped:all.length-available.length};
  }
  return {zones,lightId,ids,mappings,choices,info,request,roomRequest,presets};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=NexusLive;
