const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const vm=require('node:vm');
const bundle=fs.readFileSync(require('node:path').join(__dirname,'../dist/nexus-dashboard.js'),'utf8');
function setup(){
 const reg=new Map(),root={innerHTML:'',querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},removeEventListener(){}};
 const context={HTMLElement:class{attachShadow(){this.shadowRoot=root}},customElements:{get:n=>reg.get(n),define:(n,k)=>reg.set(n,k)},requestAnimationFrame:()=>{},setInterval:()=>1,clearInterval(){},ResizeObserver:class{observe(){} disconnect(){}},matchMedia:()=>({matches:true})};
 vm.createContext(context);vm.runInContext(bundle,context);const Class=reg.get('nexus-dashboard'),card=new Class();card.setConfig({});card.connectedCallback();return {card,root};
}
test('bundle registers and renders every page in a mocked component environment',()=>{const {card,root}=setup();for(const page of ['overview','habitat','lighting','climate','energy','security','systems','assistant']){card.s.page=page;card.render();assert.match(root.innerHTML,/NEXUS/);assert.match(root.innerHTML,/All device controls simulated/);assert.match(root.innerHTML,new RegExp('data-value="'+page+'" aria-current="page"')); const ids=[...root.innerHTML.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);assert.equal(ids.length,new Set(ids).size,'duplicate element IDs on '+page)}card.disconnectedCallback()});
test('read-only monitor is opt-in and no command or service API is invoked',()=>{const {card,root}=setup();assert.ok(!root.innerHTML.includes('id="live"'));card.setConfig({read_only_entities:['sensor.test']});assert.match(root.innerHTML,/READ ONLY/);let calls=0;card.hass={states:{'sensor.test':{state:'22'}},callService(){calls++}};card.click({target:{closest(){return {dataset:{act:'toggle'}}}}});assert.equal(calls,0);assert.equal(card.s.rooms['Living room'].on,true);assert.match(root.innerHTML,/Home Assistant connected/);assert.doesNotMatch(root.innerHTML,/Simulation ·|Enable live lighting|Return to simulation/);card.disconnectedCallback()});

test('map selection never invokes service and rejects invalid or pending selections',()=>{
 const {card}=setup();let calls=0;card.setConfig({lights:{Kitchen:['light.a','light.b']}});card.hass={connected:true,states:{'light.a':{state:'on'},'light.b':{state:'off'}},callService(){calls++}};
 assert.equal(card.isLive,true);assert.equal(card.canControl(),true);
 card.selectMapLight('Kitchen','light.b');assert.equal(card.targetId(),'light.b');assert.equal(calls,0);
 card.selectMapLight('Kitchen','light.other');assert.equal(card.targetId(),'light.b');
 card.pending=true;card.selectMapLight('Kitchen','light.a');assert.equal(card.targetId(),'light.b');assert.equal(calls,0);
 card.disconnectedCallback();
});

test('HA is automatically live, offline and edit periods never call services or show simulation',async()=>{
 const {card,root}=setup();let calls=0;
 card.setConfig({type:'custom:nexus-dashboard',lights:{Kitchen:'light.a'},devices:{Kitchen:['switch.a']}});
 assert.match(root.innerHTML,/Home Assistant offline/);assert.doesNotMatch(root.innerHTML,/All device controls simulated/);
 const h={connected:true,states:{'light.a':{state:'on',attributes:{brightness:128}},'switch.a':{state:'off'}},callService(){calls++}};
 card.hass=h;assert.equal(card.targetId(),'light.a');assert.equal(card.canControl(),true);assert.equal(calls,0);
 card.editing=true;assert.equal(card.canControl(),false);await card.sendLight('off');await card.sendDevice('on');assert.equal(calls,0);
 card.editing=false;card.hass={...h,connected:false};assert.equal(card.isLive,true);assert.equal(card.canControl(),false);await card.sendLight('off');assert.equal(calls,0);assert.match(root.innerHTML,/Home Assistant offline/);
 card.hass=h;assert.equal(card.canControl(),true);assert.equal(calls,0);
 await card.sendLight('off');assert.equal(calls,1);
 card.hass=null;assert.equal(card.isLive,true);assert.equal(card.canControl(),false);assert.match(root.innerHTML,/Home Assistant offline/);
 card.disconnectedCallback();
});
test('selected marker inspector buttons dispatch through layout actions',()=>{
 const {card}=setup();
 card.setConfig({lights:{Kitchen:'light.kitchen'}});
 const settings=JSON.parse(JSON.stringify(card.config));
 settings.layout.markers=[{room:'Kitchen',entity_id:'light.kitchen',x:1,y:1}];
 card.configDialog={kind:'layout',snapshot:{},draft:settings};
 const d=card.configDialog;card.selectMarker(d,{kind:'light',room:'Kitchen',id:'light.kitchen'});
 card.layoutAction('layout-marker-reposition');assert.equal(d.graph.markerMove,true);
 card.layoutAction('layout-marker-cancel-move');assert.equal(d.graph.markerMove,false);
 card.layoutAction('layout-marker-unassign');assert.equal(d.graph.confirmMarker,true);
 card.layoutAction('layout-marker-cancel-remove');assert.equal(d.graph.confirmMarker,false);
 card.layoutAction('layout-marker-remove');assert.equal(d.draft.layout.markers.length,0);assert.equal(d.draft.lights.Kitchen,'light.kitchen');
 card.disconnectedCallback();
});

test('live navigation isolates actual controls and restores page selection',()=>{
 const {card,root}=setup();let calls=0;
 card.setConfig({type:'custom:nexus-dashboard',lights:{Kitchen:['light.a']},devices:{Kitchen:['switch.p','climate.h']},sensors:{Kitchen:['sensor.power','binary_sensor.motion']}});
 card.hass={connected:true,states:{'light.a':{state:'on'},'switch.p':{state:'on'},'climate.h':{state:'heat'},'sensor.power':{state:'42',attributes:{device_class:'power',unit_of_measurement:'W'}},'binary_sensor.motion':{state:'on',attributes:{device_class:'motion'}}},callService(){calls++}};
 const go=page=>{card.click({target:{closest(){return {dataset:{act:'page',value:page}}}}});assert.match(root.innerHTML,new RegExp('data-value="'+page+'" aria-current="page"'));assert.doesNotMatch(root.innerHTML,/data-act="(?:toggle|scene|alarm)"|id="command"/)};
 go('climate');assert.equal(card.deviceId,'climate.h');assert.match(root.innerHTML,/Heating &amp; cooling/);assert.doesNotMatch(root.innerHTML,/data-act="device-power"/);
 go('energy');assert.equal(card.deviceId,'switch.p');assert.match(root.innerHTML,/42 W/);assert.match(root.innerHTML,/Switch on/);
 go('security');assert.match(root.innerHTML,/Detected/);assert.doesNotMatch(root.innerHTML,/42 W/);
 go('systems');assert.match(root.innerHTML,/42 W/);
 go('assistant');assert.match(root.innerHTML,/NOT CONFIGURED/);
 go('habitat');card.selectMapLight('Kitchen','light.a');assert.equal(card.s.page,'lighting');
 go('overview');assert.match(root.innerHTML,/Habitat digital twin/);assert.equal(calls,0);
 card.disconnectedCallback();
});

test('hidden device sensors affect grouped popup readings, not direct inspection or controls',()=>{
 const {card,root}=setup(),config=JSON.parse(JSON.stringify(card.config));
 config.type='custom:nexus-dashboard';config.layout.hardware_markers=[{room:'Living room',device_id:'hub',x:2,y:2,hidden_sensors:['sensor.battery','binary_sensor.motion']}];config.sensors={'Living room':['binary_sensor.motion']};config.devices={'Living room':['switch.plug']};
 card.setConfig(config);card.hass={states:{'sensor.battery':{state:'89',attributes:{unit_of_measurement:'%'}},'binary_sensor.motion':{state:'on',attributes:{device_class:'motion'}},'switch.plug':{state:'on'}},callService(){throw Error('No command should be sent')}};
 card.hardwareRegistry=[{id:'hub',name:'Hub',entities:['sensor.battery','binary_sensor.motion','switch.plug']}];
 card.openInspection('Living room','hub','hardware');
 assert.doesNotMatch(card.inspectionContent(),/89 %|binary_sensor.motion/);assert.match(card.inspectionContent(),/switch.plug/);assert.match(card.inspectionContent(),/Switch off/);
 card.closeInspection();card.openInspection('Living room','binary_sensor.motion','sensor');assert.match(card.inspectionContent(),/Detected/);
 assert.doesNotMatch(card.inspectionContent(),/89 %/);card.closeInspection();card.disconnectedCallback();
});

test('popup controls target inspected device and global power protection guards every command path',async()=>{
 const {card}=setup(),calls=[];
 card.setConfig({type:'custom:nexus-dashboard',devices:{Kitchen:['switch.p','climate.ac','humidifier.dry']},power_hidden:['switch.p','climate.ac']});
 card.hass={connected:true,states:{'switch.p':{state:'on'},'climate.ac':{state:'cool',attributes:{supported_features:9,hvac_modes:['off','cool'],min_temp:16,max_temp:30,target_temp_step:1,temperature:22,fan_modes:['low','high'],fan_mode:'low'}},'humidifier.dry':{state:'on',attributes:{humidity:55,min_humidity:30,max_humidity:80,target_humidity_step:5}}},callService(...args){calls.push(args)}};
 card.openInspection('Kitchen','switch.p','device');assert.match(card.inspectionContent(),/Power protected/);assert.doesNotMatch(card.inspectionContent(),/data-act="inspect-switch"/);await card.inspectSwitch('switch.p','off');assert.equal(calls.length,0);
 card.closeInspection();card.openInspection('Kitchen','climate.ac','device');assert.match(card.inspectionContent(),/Fan speed/);assert.doesNotMatch(card.inspectionContent(),/Open controls|value="off"/);await card.sendDevice('hvac','off','climate.ac');assert.equal(calls.length,0);await card.sendDevice('fan','high','climate.ac');assert.equal(calls[0][3].entity_id,'climate.ac');
 card.closeInspection();card.openInspection('Kitchen','humidifier.dry','device');await card.sendDevice('humidity',-1,'humidifier.dry');assert.equal(calls[1][2].humidity,50);assert.equal(calls[1][3].entity_id,'humidifier.dry');card.closeInspection();
 card.deviceZone='Kitchen';card.deviceId='switch.p';await card.sendDevice('off');assert.equal(calls.length,2);card.disconnectedCallback();
});

test('absolute climate setpoints are validated and scoped to inspected entity',async()=>{
 const {card}=setup(),calls=[];card.setConfig({type:'custom:nexus-dashboard',devices:{Kitchen:['climate.ac','humidifier.dry']}});
 card.hass={connected:true,states:{'climate.ac':{state:'cool',attributes:{supported_features:1,hvac_modes:['cool','off'],temperature:22,min_temp:16,max_temp:30,target_temp_step:1}},'humidifier.dry':{state:'on',attributes:{humidity:55,min_humidity:30,max_humidity:80,target_humidity_step:5}}},callService(...args){calls.push(args)}};
 card.openInspection('Kitchen','climate.ac','device');assert.match(card.inspectionContent(),/Target temperature slider/);await card.sendDevice('target-set',25,'climate.ac');assert.equal(calls[0][2].temperature,25);await card.sendDevice('target-set',31,'climate.ac');assert.equal(calls.length,1);await card.sendDevice('humidity-set',50,'humidifier.dry');assert.equal(calls.length,1);
 card.closeInspection();card.openInspection('Kitchen','humidifier.dry','device');await card.sendDevice('humidity-set',45,'humidifier.dry');assert.equal(calls[1][2].humidity,45);await card.sendDevice('humidity-set',44,'humidifier.dry');assert.equal(calls.length,2);card.disconnectedCallback();
});

test('personalisation preferences migrate old data and make hidden panels recoverable',()=>{
 const {card,root}=setup();
 const prefs=card.normalizePreferences({tabs:['lighting','lighting','bad'],panels:['map'],position:'right',hiddenTabs:['overview','assistant','bad'],hiddenPanels:['map','unknown'],widths:{map:'full',lighting:'bad'},desktopPanels:['monitor','devices'],mapHeight:'large',navDensity:'icons',sticky:true});
 assert.equal(prefs.tabs[0],'lighting');assert.equal(prefs.tabs.length,8);assert.equal(prefs.panels[0],'map');assert.equal(prefs.desktopPanels[0],'monitor');assert.equal(prefs.widths.map,'full');assert.equal(prefs.widths.lighting,'half');assert.equal(prefs.hiddenTabs.includes('overview'),false);
 card.mobileOrder=prefs;card.setConfig({type:'custom:nexus-dashboard',lights:{Kitchen:'light.a'}});card.hass={states:{'light.a':{state:'on'}},callService(){throw Error('No action')}};
 assert.doesNotMatch(root.innerHTML,/<section class="panel floor-plan-panel"/);assert.doesNotMatch(root.innerHTML,/data-value="assistant" aria-current/);
 card.editing=true;card.render();assert.match(root.innerHTML,/<section class="panel floor-plan-panel"/);card.disconnectedCallback();
});
test('custom display name and icon never redirect commands',async()=>{
 const {card,root}=setup(),calls=[];
 card.setConfig({type:'custom:nexus-dashboard',devices:{Kitchen:['switch.p']},device_appearance:{'switch.p':{name:'Server <safe>',icon:'server'}}});
 card.hass={states:{'switch.p':{state:'on',attributes:{friendly_name:'Original'}}},callService(...args){calls.push(args)}};
 assert.match(root.innerHTML,/Server &lt;safe&gt;/);assert.equal(card.icon('switch.p')[0],'Server');
 card.openInspection('Kitchen','switch.p','device');assert.match(card.inspectionContent(),/Server &lt;safe&gt;/);await card.inspectSwitch('switch.p','off');assert.equal(calls[0][3].entity_id,'switch.p');card.disconnectedCallback();
});

test('direct Bridge panel arrangement preserves the other layout and rejects unsafe or invalid changes',()=>{
 const {card,root}=setup();card.clientWidth=1440;card.setConfig({type:'custom:nexus-dashboard',lights:{Kitchen:'light.a'}});
 card.hass={connected:true,user:{is_admin:true},states:{'light.a':{state:'on'}},callWS(){throw Error('No dashboard write')},callService(){throw Error('No service call')}};
 card.pagePath=()=>'/nexus-test/bridge';
 assert.equal(card.commitBridgeOrder('map','lighting','after'),false);
 card.pagePath=()=> '/nexus-test/bridge';card.editing=true;card.render();
 assert.match(root.innerHTML,/data-act="panel-handle"/);assert.match(root.innerHTML,/data-bridge-panel="devices"/);
 const mobile=JSON.stringify(card.mobileOrder.panels),old=JSON.stringify(card.mobileOrder.desktopPanels);
 assert.equal(card.commitBridgeOrder('map','lighting','after','desktopPanels'),true);
 assert.equal(card.mobileOrder.desktopPanels[0],'lighting');assert.equal(JSON.stringify(card.mobileOrder.panels),mobile);
 assert.equal(card.commitBridgeOrder('map','lighting','after','desktopPanels'),false);
 assert.equal(card.commitBridgeOrder('map','invalid','before','desktopPanels'),false);
 card.undoBridgeMove();assert.equal(JSON.stringify(card.mobileOrder.desktopPanels),old);
 card.clientWidth=390;assert.equal(card.stepBridgePanel('map',-1),true);assert.equal(card.mobileOrder.panels[0],'map');assert.equal(JSON.stringify(card.mobileOrder.desktopPanels),old);
 card.pending=true;assert.equal(card.stepBridgePanel('map',1),false);card.pending=false;
 card.editing=false;card.render();assert.doesNotMatch(root.innerHTML,/data-act="panel-handle"/);
 card.disconnectedCallback();
});


test('desktop geometry migrates half/full widths, validates spans and heights, and caps responsive columns',()=>{
 const {card}=setup();card.clientWidth=1440;
 const old=card.normalizePreferences({widths:{map:'full',lighting:'half'},panels:['monitor','map']});
 assert.equal(old.desktopColumns,2);assert.equal(old.spans.map,2);assert.equal(old.spans.lighting,1);
 assert.equal(card.setBridgeColumns(old,3),true);assert.equal(old.spans.lighting,2);
 assert.equal(card.setBridgeColumns(old,4),true);assert.equal(old.spans.map,4);assert.equal(old.spans.lighting,2);
 assert.equal(card.setBridgeColumns(old,2),true);assert.equal(old.spans.lighting,1);assert.equal(card.setBridgeColumns(old,4),true);
 assert.equal(card.setBridgeSpan(old,'map',3,4),true);assert.equal(old.spans.map,3);
 assert.equal(card.setBridgeSpan(old,'map',5,4),false);assert.equal(card.setBridgeSpan(old,'bad',1,4),false);
 assert.equal(card.setBridgeHeight(old,'map',487),true);assert.equal(old.heights.map,480);
 assert.equal(card.setBridgeHeight(old,'lighting',99999),true);assert.equal(old.heights.lighting,1600);
 assert.equal(card.setBridgeHeight(old,'map',0),true);assert.equal(card.bridgeMapHeight(old),252);
 card.clientWidth=1180;assert.equal(card.bridgeColumns(old),3);assert.equal(card.bridgeSpan(old,'map'),2);
 card.clientWidth=950;assert.equal(card.bridgeColumns(old),2);assert.equal(card.bridgeSpan(old,'map'),2);
 card.clientWidth=390;assert.equal(card.bridgeColumns(old),1);assert.equal(card.bridgeSpan(old,'map'),1);assert.equal(old.spans.map,3);
 const malformed=card.normalizePreferences({desktopColumns:99,spans:{map:-1,lighting:999},heights:{map:999999,devices:'bad'}});
 assert.equal(malformed.desktopColumns,2);assert.equal(malformed.spans.map,1);assert.equal(malformed.spans.lighting,1);assert.equal(malformed.heights.map,960);assert.equal(malformed.heights.devices,0);
 card.disconnectedCallback();
});

test('legacy layout profiles migrate independently, retaining existing navigation, visibility and orders',()=>{
 const {card}=setup();const old={panels:['monitor','map'],desktopPanels:['devices','map'],hiddenPanels:['lighting'],position:'right',navDensity:'icons',desktopColumns:4,spans:{map:3}};
 const p=card.migrateLayoutProfiles(old);
 assert.equal(p.desktop.desktopColumns,4);assert.equal(p.tablet.desktopColumns,2);assert.equal(p.phone.desktopColumns,1);
 assert.equal(p.phone.panels[0],'monitor');assert.equal(p.desktop.desktopPanels[0],'devices');
 for(const layout of Object.values(p)){assert.equal(layout.position,'right');assert.equal(layout.navDensity,'icons');assert.equal(layout.hiddenPanels[0],'lighting')}
 p.phone.hiddenPanels.push('map');assert.equal(p.desktop.hiddenPanels.length,1);assert.equal(p.tablet.hiddenPanels.length,1);
 const restored=card.migrateLayoutProfiles({profiles:p});assert.equal(restored.phone.hiddenPanels.length,2);assert.equal(restored.desktop.spans.map,3);
 card.disconnectedCallback();
});

test('edit history is bounded, profile-specific, supports redo and reset, and never writes HA config',()=>{
 const {card}=setup();card.clientWidth=1440;card.setConfig({type:'custom:nexus-dashboard',lights:{Kitchen:'light.a'}});
 card.hass={connected:true,user:{is_admin:true},states:{'light.a':{state:'on'}},callWS(){throw Error('No writes')},callService(){throw Error('No commands')}};
 card.pagePath=()=> '/nexus-test/bridge';card.editing=true;card.render();
 const original=JSON.stringify(card.config),desktopOrder=JSON.stringify(card.mobileOrder.desktopPanels);
 card.switchLayoutPreview('tablet');assert.equal(card.layoutProfile(),'tablet');assert.equal(card.bridgeColumns(),2);
 let d=card.normalizePreferences(card.mobileOrder);card.setBridgeColumns(d,1);card.commitBridgeGeometry(d);
 d=card.normalizePreferences(card.mobileOrder);card.setBridgeHeight(d,'map',480);card.commitBridgeGeometry(d);
 card.undoBridgeMove();assert.equal(card.mobileOrder.heights.map,0);card.undoBridgeMove();assert.equal(card.bridgeColumns(),2);
 card.undoBridgeMove(true);assert.equal(card.bridgeColumns(),1);card.undoBridgeMove(true);assert.equal(card.mobileOrder.heights.map,480);
 card.openMobileArrange();assert.equal(card.settingsProfile,'tablet');card.mobileArrangeAction('mobile-cancel',{dataset:{}});
 card.switchLayoutPreview('phone');assert.equal(card.bridgeColumns(),1);assert.equal(card.historyFor().undo.length,0);
 card.openMobileArrange();assert.equal(card.settingsProfile,'phone');assert.match(card.mobileArrangeMarkup(),/Bridge panels · Phone/);card.mobileArrangeAction('mobile-cancel',{dataset:{}});
 card.switchLayoutPreview('tablet');assert.equal(card.mobileOrder.heights.map,480);card.resetBridgeLayout();card.resetBridgeLayout(true);assert.equal(card.bridgeColumns(),2);
 card.undoBridgeMove();assert.equal(card.bridgeColumns(),1);assert.equal(card.mobileOrder.heights.map,480);
 card.switchLayoutPreview('desktop');assert.equal(JSON.stringify(card.mobileOrder.desktopPanels),desktopOrder);assert.equal(JSON.stringify(card.config),original);
 card.disconnectedCallback();
});
