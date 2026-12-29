/* Explicit, single-entity lighting actions. No discovery or state update sends commands. */
const NexusLive = (() => {
  const zones = NexusCore.roomNames;
  const lightId = id => typeof id === 'string' && /^light\.[a-z0-9_]+$/.test(id);
  const colorModes = ['hs','xy','rgb','rgbw','rgbww'];
  const dimModes = [...colorModes,'brightness','color_temp','white'];
  function mappings(config) {
    const result = {};
    for (const zone of zones) {
      const id = config?.lights?.[zone];
      if (lightId(id)) result[zone] = id;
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
      brightness:Number.isFinite(a.brightness)?Math.round(Math.min(255,Math.max(0,a.brightness))*100/255):null,
      rgb:Array.isArray(a.rgb_color)&&a.rgb_color.length===3&&a.rgb_color.every(v=>Number.isInteger(v)&&v>=0&&v<=255)?a.rgb_color:null,
      effects:Array.isArray(a.effect_list)?a.effect_list.filter(e=>typeof e==='string'):[],
      effect:typeof a.effect==='string'?a.effect:null};
  }
  function request(hass, config, zone, action, value, armed) {
    if (!armed || !zones.includes(zone) || hass?.connected===false || typeof hass?.callService!=='function') return null;
    const id=mappings(config)[zone], e=info(hass,id);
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
      case 'effect':
        if(typeof value!=='string'||!e.effects.includes(value))return null;
        data.effect=value;break;
      default:return null;
    }
    return {domain:'light',service,data,target:{entity_id:id}};
  }
  return {zones,lightId,mappings,choices,info,request};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=NexusLive;
