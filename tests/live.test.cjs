const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const ctx=vm.createContext({});
vm.runInContext(fs.readFileSync(__dirname+'/../src/core.js','utf8')+'\n'+fs.readFileSync(__dirname+'/../src/live.js','utf8')+'\nthis.L=NexusLive;this.C=NexusCore;',ctx);
const L=ctx.L,C=ctx.C;
const normal={state:'on',attributes:{friendly_name:'Desk',supported_color_modes:['rgbw'],brightness:128,rgb_color:[20,30,40],effect_list:['Static','Aurora'],effect:'Static'}};
const hass={connected:true,states:{'light.desk':normal,'light.simple':{state:'off',attributes:{supported_color_modes:['onoff']}},'light.dead':{state:'unavailable'},'switch.test':{state:'on'}},callService(){}};
const config={lights:{'Living room':'light.desk','Kitchen':'light.simple','Office':'light.dead','Bedroom':'switch.test'}};
const req=(zone,action,value,armed=true,h=hass)=>L.request(h,config,zone,action,value,armed);
const json=x=>JSON.parse(JSON.stringify(x));
test('enumerates lights only and rejects unsupported domain and extra mappings',()=>{
 assert.deepEqual(json(L.choices(hass)).map(x=>x.id).sort(),['light.dead','light.desk','light.simple']);
 assert.deepEqual(json(L.mappings({...config,lights:{...config.lights,Unknown:'light.desk'}})),{'Living room':'light.desk','Kitchen':'light.simple','Office':'light.dead'});
});
test('live actions require explicit opt-in, one available mapped light and connection',()=>{
 assert.equal(req('Living room','on',null,false),null);
 assert.equal(req('Office','on'),null);
 assert.equal(req('Bedroom','on'),null);
 assert.equal(req('Unknown','off'),null);
 assert.equal(req('Living room','on',null,true,{...hass,connected:false}),null);
 assert.equal(req('Living room','on',null,true,{...hass,callService:undefined}),null);
 assert.deepEqual(json(req('Living room','off')),{domain:'light',service:'turn_off',data:{},target:{entity_id:'light.desk'}});
});
test('brightness bounds and capability checks',()=>{
 assert.deepEqual(json(req('Living room','brightness',42)).data,{brightness_pct:42});
 for(const v of [0,-1,101,NaN,42.5,'50'])assert.equal(req('Living room','brightness',v),null);
 assert.equal(req('Kitchen','brightness',50),null);
});
test('only supported RGB colours and advertised effects are sent',()=>{
 assert.deepEqual(json(req('Living room','color','#1122ff')).data,{rgb_color:[17,34,255]});
 assert.equal(req('Kitchen','color','#1122ff'),null);
 assert.equal(req('Living room','color','red'),null);
 assert.equal(req('Living room','effect','not advertised'),null);
 assert.deepEqual(json(req('Living room','effect','Aurora')).data,{effect:'Aurora'});
 assert.equal(req('Living room','toggle'),null);
 assert.equal(req('Living room','scene'),null);
});
test('live state reads actual brightness/effect and does not assume unavailable is off',()=>{
 assert.equal(L.info(hass,'light.desk').brightness,50);
 assert.equal(L.info(hass,'light.desk').effect,'Static');
 assert.equal(L.info(hass,'light.dead').available,false);
 assert.equal(L.info(hass,'switch.test'),null);
});
test('multiple light mappings preserve old single strings, deduplicate and reject other domains',()=>{
 const multi={lights:{Bedroom:['light.desk','light.simple','light.desk','switch.test'],Kitchen:'light.simple'}};
 assert.deepEqual(json(L.mappings(multi)),{Kitchen:'light.simple',Bedroom:['light.desk','light.simple']});
 assert.deepEqual(json(L.ids(multi,'Bedroom')),['light.desk','light.simple']);
 assert.equal(L.request(hass,multi,'Bedroom','off',null,true,'light.dead'),null);
 assert.deepEqual(json(L.request(hass,multi,'Bedroom','off',null,true,'light.simple')).target,{entity_id:'light.simple'});
});
test('room power only targets available explicitly assigned lights',()=>{
 const multi={lights:{Bedroom:['light.desk','light.simple','light.dead','light.desk','switch.test'],Kitchen:'light.simple'}};
 assert.deepEqual(json(L.roomRequest(hass,multi,'Bedroom','off',true)),{domain:'light',service:'turn_off',data:{},target:{entity_id:['light.desk','light.simple']},skipped:1});
 assert.equal(L.roomRequest(hass,multi,'Bedroom','brightness',true),null);
 assert.equal(L.roomRequest(hass,multi,'Bedroom','off',false),null);
 assert.equal(L.roomRequest(hass,{lights:{Bedroom:'light.dead'}},'Bedroom','off',true),null);
});
test('white temperature requires tunable white and checks actual Kelvin bounds',()=>{
 const h={...hass,states:{...hass.states,'light.ct':{state:'on',attributes:{supported_color_modes:['color_temp'],min_color_temp_kelvin:2700,max_color_temp_kelvin:5000,color_temp_kelvin:3000}}}};
 const c={lights:{Bedroom:['light.ct','light.desk']}};
 assert.equal(L.info(h,'light.ct').kelvin,3000);
 assert.equal(L.info(h,'light.ct').temperature,true);
 assert.deepEqual(json(L.request(h,c,'Bedroom','temperature',4000,true,'light.ct')).data,{color_temp_kelvin:4000});
 assert.equal(L.request(h,c,'Bedroom','temperature',6500,true,'light.ct'),null);
 assert.equal(L.request(h,c,'Bedroom','temperature',2200,true,'light.ct'),null);
 assert.equal(L.request(h,c,'Bedroom','temperature',4000,true,'light.desk'),null);
});

test('new stable room IDs support live actions; renaming does not change targets',()=>{
 const c={layout:{version:1,levels:[{id:'floor-1',name:'Upper level',kind:'floor'}],rooms:[{id:'room-1',name:'Studio',level:'floor-1',x:0,y:0,w:4,h:4}]},lights:{'room-1':['light.desk','light.simple'],Kitchen:'light.dead'}};
 assert.deepEqual(json(L.mappings(c)),{'room-1':['light.desk','light.simple']});
 c.layout.rooms[0].name='Renamed studio';
 assert.deepEqual(json(L.request(hass,c,'room-1','off',null,true,'light.simple')).target,{entity_id:'light.simple'});
 assert.equal(L.request(hass,c,'Studio','on',null,true),null);
});

test('visual glow follows reported colour, intensity, white temperature and availability',()=>{
 assert.deepEqual(json(L.glow(L.info(hass,'light.desk'))),{rgb:[20,30,40],strength:.5});
 assert.equal(L.glow(L.info(hass,'light.simple')),null);
 assert.equal(L.glow(L.info(hass,'light.dead')),null);
 assert.equal(L.glow(L.info({...hass,connected:false},'light.desk')),null);
 const states={...hass.states,'light.warm':{state:'on',attributes:{color_mode:'color_temp',color_temp_kelvin:2700,brightness:255,rgb_color:[200,200,200]}}};
 const h={...hass,states},e=L.glow(L.info(h,'light.warm'));
 assert.equal(e.strength,1);assert.ok(e.rgb[0]>e.rgb[1]&&e.rgb[1]>e.rgb[2]);
 const c={lights:{Kitchen:['light.desk','light.warm','light.dead']}},g=L.roomGlow(h,c,'Kitchen');
 assert.equal(g.strength,1);assert.ok(g.rgb[0]>20&&g.rgb[0]<e.rgb[0]);
 assert.equal(L.roomGlow(h,c,'Office'),null);
});

test('sensor adapter reads classes, units and availability without treating unknown as closed',()=>{
 const h={connected:true,states:{'binary_sensor.window':{state:'on',attributes:{device_class:'window'}},'binary_sensor.motion':{state:'off',attributes:{device_class:'motion'}},'sensor.temp':{state:'21.4',attributes:{device_class:'temperature',unit_of_measurement:'°C'}},'binary_sensor.dead':{state:'unknown',attributes:{device_class:'door'}},'switch.no':{state:'on'}}};
 assert.equal(L.sensorInfo(h,'sensor.temp').value,'21.4 °C');assert.equal(L.sensorInfo(h,'binary_sensor.motion').value,'Clear');
 assert.equal(L.contactInfo(h,'binary_sensor.window').value,'Open');assert.equal(L.contactInfo(h,'binary_sensor.dead').value,'Unavailable');
 assert.equal(L.contactInfo(h,'binary_sensor.motion').value,'Unavailable');assert.equal(L.contactInfo({...h,connected:false},'binary_sensor.window').value,'Unavailable');
 assert.equal(L.sensorInfo(h,'switch.no'),null);assert.equal(L.sensorChoices(h).length,4);
 assert.equal(L.request(h,{sensors:{Kitchen:['binary_sensor.window']}},'Kitchen','on',null,true,'binary_sensor.window'),null);
});

test('switch and climate requests require explicit separate opt-in, mapping, availability and capability',()=>{
 const h={connected:true,config:{unit_system:{temperature:'°C'}},states:{'switch.plug':{state:'off'},'climate.heat':{state:'heat',attributes:{supported_features:1,min_temp:7,max_temp:28,target_temp_step:.5,temperature:20,current_temperature:19.5,hvac_modes:['off','heat'],hvac_action:'heating'}},'climate.range':{state:'heat_cool',attributes:{supported_features:2,min_temp:10,max_temp:30,target_temp_step:1,target_temp_low:18,target_temp_high:24,hvac_modes:['off','heat_cool']}},'switch.dead':{state:'unavailable'},'sensor.power':{state:'12',attributes:{device_class:'power',unit_of_measurement:'W'}}},callService(){}};
 const c={devices:{Kitchen:['switch.plug','climate.heat','climate.range','switch.dead','lock.no']},sensors:{Kitchen:['sensor.power']},device_power:{Kitchen:{'switch.plug':'sensor.power'}}};
 const r=(id,action,v,armed=true)=>L.deviceRequest(h,c,'Kitchen',id,action,v,armed);
 assert.equal(r('switch.plug','on',null,false),null);assert.equal(r('switch.dead','on'),null);assert.equal(r('lock.no','on'),null);assert.equal(r('switch.plug','hvac','heat'),null);
 assert.deepEqual(json(r('switch.plug','on')),{domain:'switch',service:'turn_on',data:{},target:{entity_id:'switch.plug'}});
 assert.deepEqual(json(r('climate.heat','target',20.5)).data,{temperature:20.5});
 for(const v of [29,6,20.2,NaN,'20.5'])assert.equal(r('climate.heat','target',v),null);
 assert.equal(r('climate.heat','hvac','cool'),null);assert.deepEqual(json(r('climate.heat','hvac','off')).data,{hvac_mode:'off'});
 assert.deepEqual(json(r('climate.range','range',[19,24])).data,{target_temp_low:19,target_temp_high:24});
 assert.equal(r('climate.range','range',[25,24]),null);assert.equal(r('climate.range','target',22),null);
 assert.equal(L.deviceRequest({...h,connected:false},c,'Kitchen','switch.plug','off',null,true),null);
 assert.equal(L.powerInfo(h,c,'Kitchen','switch.plug').value,'12 W');
 assert.equal(L.deviceInfo(h,'climate.heat').unit,'°C');
 assert.deepEqual(json(L.deviceMappings(c)),{Kitchen:['switch.plug','climate.heat','climate.range','switch.dead']});
});
test('whole-device registry links only actual visible enabled members and reports live states',async()=>{
 const calls=[],h={connected:true,states:{'sensor.battery':{state:'89',attributes:{unit_of_measurement:'%'}},'sensor.temp':{state:'21',attributes:{unit_of_measurement:'°C'}},'sensor.hidden':{state:'secret'}},async callWS(m){
  calls.push(m.type);
  return m.type==='config/device_registry/list'?[{id:'abc',name:'Sensor',name_by_user:'My sensor'},{id:'disabled',name:'Disabled',disabled_by:'user'}]:[{device_id:'abc',entity_id:'sensor.battery'},{device_id:'abc',entity_id:'sensor.temp'},{device_id:'abc',entity_id:'sensor.hidden',hidden_by:'user'},{device_id:'abc',entity_id:'sensor.disabled',disabled_by:'user'},{device_id:'abc',entity_id:'sensor.absent'},{device_id:'other',entity_id:'sensor.temp'}];
 }};
 const registry=await L.loadRegistry(h);assert.equal(registry.length,1);assert.equal(registry[0].name,'My sensor');
 assert.deepEqual(calls,['config/device_registry/list','config/entity_registry/list']);
 assert.deepEqual(json(L.hardwareReadings(h,registry[0]).map(e=>[e.id,e.value])),[['sensor.battery','89 %'],['sensor.temp','21 °C']]);
 assert.ok(L.hardwareReadings({...h,connected:false},registry[0]).every(e=>e.value==='Unavailable'));
 await assert.rejects(L.loadRegistry({...h,callWS:async()=>{throw Error('Forbidden')}}),/Forbidden/);
});

test('whole device control discovery is restricted to placed registered devices and explicit mappings take precedence',()=>{
 const c={devices:{Office:['switch.direct']},layout:JSON.parse(JSON.stringify(C.defaultLayout()))};
 c.layout.hardware_markers=[{room:'Kitchen',device_id:'plug',x:1,y:1}];
 const h={states:{'switch.direct':{state:'on'},'switch.plug':{state:'off'},'switch.other':{state:'on'},'humidifier.dry':{state:'on'}}};
 const r=[{id:'plug',entities:['switch.plug','switch.direct','humidifier.dry','switch.missing']},{id:'unplaced',entities:['switch.other']}];
 assert.deepEqual(json(L.controlConfig(c,r,h).devices),{Office:['switch.direct'],Kitchen:['switch.plug','humidifier.dry']});
 assert.deepEqual(c.devices,{Office:['switch.direct']});
});
test('AC fan, swing, preset and dehumidifier controls respect reported capabilities and ranges',()=>{
 const h={connected:true,states:{'climate.ac':{state:'cool',attributes:{supported_features:57,hvac_modes:['off','cool','dry'],min_temp:16,max_temp:30,target_temp_step:1,temperature:22,fan_modes:['auto','low','high'],fan_mode:'auto',swing_modes:['off','vertical'],preset_modes:['eco','normal']}},'humidifier.dry':{state:'on',attributes:{device_class:'dehumidifier',supported_features:1,humidity:55,current_humidity:66,min_humidity:30,max_humidity:80,target_humidity_step:5,available_modes:['normal','boost'],mode:'normal'}}},callService(){}};
 const c={devices:{Kitchen:['climate.ac','humidifier.dry']}};
 const r=(id,action,value)=>L.deviceRequest(h,c,'Kitchen',id,action,value,true);
 assert.deepEqual(json(r('climate.ac','fan','high')).data,{fan_mode:'high'});
 assert.equal(r('climate.ac','fan','bogus'),null);
 assert.deepEqual(json(r('climate.ac','swing','vertical')).data,{swing_mode:'vertical'});
 assert.deepEqual(json(r('climate.ac','preset','eco')).data,{preset_mode:'eco'});
 assert.equal(r('humidifier.dry','off').service,'turn_off');
 assert.deepEqual(json(r('humidifier.dry','humidity',50)).data,{humidity:50});
 assert.equal(r('humidifier.dry','humidity',52),null);
 assert.equal(r('humidifier.dry','humidity',85),null);
 assert.deepEqual(json(r('humidifier.dry','mode','boost')).data,{mode:'boost'});
 assert.equal(r('humidifier.dry','fan','high'),null);
});

test('hidden whole-device switches are not automatically discovered but remain independently assignable',()=>{
 const c={devices:{Kitchen:['switch.explicit']},layout:JSON.parse(JSON.stringify(C.defaultLayout()))};
 c.layout.hardware_markers=[{room:'Kitchen',device_id:'hub',x:1,y:1,hidden_switches:['switch.hidden','switch.explicit']}];
 const h={states:{'switch.hidden':{state:'on'},'switch.explicit':{state:'off'},'switch.visible':{state:'off'}}};
 const r=[{id:'hub',entities:['switch.hidden','switch.explicit','switch.visible']}];
 assert.deepEqual(json(L.controlConfig(c,r,h).devices),{Kitchen:['switch.explicit','switch.visible']});
 assert.equal(h.states['switch.hidden'].state,'on');
});

test('select all uses shared capabilities and skips unavailable lights without targeting another room',()=>{
 const h={...hass,states:{...hass.states,'light.second':{...normal,attributes:{...normal.attributes,rgb_color:[1,2,3]}}}};
 const c={lights:{Kitchen:['light.desk','light.second','light.dead'],Office:'light.simple'}};
 const g=L.groupInfo(h,c,'Kitchen');assert.equal(g.color,true);assert.equal(g.rgb,null);
 assert.deepEqual(json(L.groupRequest(h,c,'Kitchen','color','#123456',true)).target.entity_id,['light.desk','light.second']);
 assert.equal(L.groupRequest(h,c,'Kitchen','off',true,true).skipped,1);
 c.lights.Kitchen.push('light.simple');assert.equal(L.groupInfo(h,c,'Kitchen').dim,false);assert.equal(L.groupRequest(h,c,'Kitchen','brightness',50,true),null);
});
test('power protection denies switch, humidifier and HVAC off commands but permits climate adjustment',()=>{
 const h={...hass,states:{...hass.states,'climate.ac':{state:'cool',attributes:{hvac_modes:['off','cool'],supported_features:1,min_temp:16,max_temp:30,target_temp_step:1,temperature:22}},'humidifier.dry':{state:'on'}}};
 const c={devices:{Kitchen:['switch.test','climate.ac','humidifier.dry']},power_hidden:['switch.test','climate.ac','humidifier.dry','invalid']};
 assert.deepEqual(json(L.hiddenPower(c)),['climate.ac','humidifier.dry','switch.test']);
 for(const id of ['switch.test','humidifier.dry'])for(const action of ['on','off'])assert.equal(L.deviceRequest(h,c,'Kitchen',id,action,null,true),null);
 assert.equal(L.deviceRequest(h,c,'Kitchen','climate.ac','hvac','off',true),null);
 assert.equal(L.deviceRequest(h,c,'Kitchen','climate.ac','target',23,true).service,'set_temperature');
});

test('power discovery uses unique same-device sensor only, respects manual override and rejects ambiguous devices',()=>{
 const h={states:{'switch.p':{state:'on'},'switch.other':{state:'on'},'sensor.p':{state:'15',attributes:{device_class:'power',unit_of_measurement:'W'}},'sensor.other':{state:'99',attributes:{device_class:'power',unit_of_measurement:'W'}}}};
 const c={devices:{Kitchen:'switch.p'}},reg=[{id:'plug',entities:['switch.p','sensor.p']},{id:'other',entities:['sensor.other']}];
 assert.equal(L.powerInfo(h,c,'Kitchen','switch.p',reg).value,'15 W');
 assert.equal(L.powerInfo(h,c,'Kitchen','switch.p',reg).source,'registry');
 assert.equal(L.powerInfo(h,c,'Kitchen','switch.p',[{id:'amb',entities:['switch.p','switch.other','sensor.p']}]),null);
 assert.equal(L.powerInfo(h,c,'Kitchen','switch.p',[{id:'amb',entities:['switch.p','sensor.p','sensor.other']}]),null);
 assert.equal(L.powerInfo(h,c,'Kitchen','switch.p',[{id:'other',entities:['sensor.p']}]),null);
 assert.equal(L.powerInfo(h,{...c,sensors:{Kitchen:'sensor.other'},device_power:{Kitchen:{'switch.p':'sensor.other'}}},'Kitchen','switch.p',reg).value,'99 W');
});
test('icons distinguish device and sensor types using reported capabilities and registry',()=>{
 const h={states:{'switch.p':{state:'on'},'sensor.p':{state:'15',attributes:{device_class:'power'}},'climate.ac':{attributes:{hvac_modes:['cool','heat']}},'climate.heat':{attributes:{hvac_modes:['heat']}},'humidifier.dry':{attributes:{device_class:'dehumidifier'}},'binary_sensor.window':{attributes:{device_class:'window'}},'sensor.rh':{attributes:{device_class:'humidity'}}}},reg=[{id:'plug',entities:['switch.p','sensor.p']}];
 for(const [id,type] of [['plug','plug'],['switch.p','plug'],['climate.ac','ac'],['climate.heat','thermostat'],['humidifier.dry','dehumidifier'],['binary_sensor.window','contact'],['sensor.rh','humidity'],['light.strip','light']])assert.equal(L.iconType(h,id,reg),type);
});
test('power discovery supports watts without device class and excludes diagnostic switches, but never guesses ambiguous outlets',()=>{
 const h={states:{'switch.p':{state:'on'},'switch.led':{state:'on'},'sensor.watts':{state:'23',attributes:{unit_of_measurement:'W'}},'sensor.energy':{state:'8',attributes:{unit_of_measurement:'kWh'}},'sensor.manual':{state:'17',attributes:{unit_of_measurement:'kW'}}}};
 const c={devices:{Kitchen:'switch.p'}},reg=L.registry([{id:'plug',name:'Plug'}],[{device_id:'plug',entity_id:'switch.p'},{device_id:'plug',entity_id:'switch.led',entity_category:'config'},{device_id:'plug',entity_id:'sensor.watts'},{device_id:'plug',entity_id:'sensor.energy'}]);
 assert.equal(L.powerInfo(h,c,'Kitchen','switch.p',reg).value,'23 W');
 assert.equal(L.powerInfo(h,c,'Kitchen','switch.led',reg),null);
 assert.equal(L.isPowerSensor(h,'sensor.energy'),false);
 assert.equal(L.powerInfo(h,{...c,power_sensor_links:{'switch.p':'sensor.manual'}},'Kitchen','switch.p',null).value,'17 kW');
 assert.equal(L.powerInfo(h,{...c,power_sensor_links:{'switch.p':'sensor.energy'}},'Kitchen','switch.p',reg).value,'Unavailable');
 assert.equal(L.powerInfo(h,{...c,power_sensor_links:{'switch.p':'sensor.missing'}},'Kitchen','switch.p',reg).value,'Unavailable');
});
