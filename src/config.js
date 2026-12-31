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
