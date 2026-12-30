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
