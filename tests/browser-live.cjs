/* Local/mock browser integration test — NEVER connects to Home Assistant. */
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
 try{
 for(const [width,height] of [[1440,1000],[390,844]]){
  const page=await browser.newPage({viewport:{width,height}});
  const errors=[];page.on('pageerror',err=>errors.push(err.message));
  await page.goto('file://'+path.resolve(__dirname,'../demo/index.html'));
  await page.evaluate(()=>{
    const card=document.querySelector('nexus-dashboard');window.calls=[];
    window.mock={connected:true,states:{'light.desk':{state:'on',attributes:{friendly_name:'Desk WLED',supported_color_modes:['rgbw'],brightness:128,rgb_color:[20,40,60],effect_list:['Static','Aurora'],effect:'Static'}},'light.simple':{state:'off',attributes:{friendly_name:'Kitchen light',supported_color_modes:['onoff']}},'light.dead':{state:'unavailable',attributes:{friendly_name:'Offline'}}},callService:async(...args)=>{window.calls.push(args);if(window.failCall)throw Error('Mock permission denied')}};
    card.setConfig({type:'custom:nexus-dashboard',lights:{'Living room':'light.desk',Kitchen:'light.simple',Office:'light.dead'}});
    card.hass=window.mock;
  });
  const c=page.locator('nexus-dashboard');
  assert.equal(await page.evaluate(()=>window.calls.length),0);
  assert.equal(await c.getByText('Home Assistant connected',{exact:true}).count(),1);
  assert.equal(await c.getByRole('button',{name:'Enable live lighting'}).count(),0);
  assert.equal(await c.getByText('Perimeter surveillance').count(),0);
  assert.equal(await c.getByRole('button',{name:'Apply',exact:true}).count(),0);
  // Navigation is usable and live on desktop and phone, without simulated controls.
  const tabs=c.locator('.nav button');
  assert.equal(await tabs.count(),8);
  for(const [value,title] of [['habitat','Habitat control'],['lighting','Lighting systems'],['climate','Climate control'],['energy','Power network'],['security','Perimeter surveillance'],['systems','System telemetry'],['assistant','NEXUS assistant'],['overview','Command bridge']]){
   const tab=c.locator('.nav button[data-value="'+value+'"]');
   assert.ok(await tab.isVisible(),value+' tab hidden');
   await tab.click();
   assert.equal(await tab.getAttribute('aria-current'),'page');
   assert.equal(await c.locator('h1').innerText(),title);
   assert.equal(await c.locator('[data-act=toggle],[data-act=scene],[data-act=alarm],#command').count(),0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }
  await c.locator('.nav button[data-value="lighting"]').click();
  await c.getByRole('button',{name:'View floor plan'}).click();
  assert.equal(await c.locator('.nav button[aria-current=page]').getAttribute('data-value'),'habitat');
  await c.locator('[data-act=map-light][data-value="light.desk"]').click();
  assert.equal(await c.locator('.nav button[aria-current=page]').getAttribute('data-value'),'lighting');
  await c.locator('.nav button[data-value="overview"]').click();
  assert.equal(await page.evaluate(()=>window.calls.length),0);
  assert.equal(await c.getByRole('button',{name:'Arrange mobile'}).isVisible(),true);
  if(width===390){
   await c.getByRole('button',{name:'Arrange mobile'}).click();
   const arrange=c.getByRole('dialog',{name:'Dashboard settings'});
   await arrange.getByRole('button',{name:'Move Floor plan up',exact:true}).click();
   assert.equal(await page.evaluate(()=>document.querySelector('nexus-dashboard').mobileArrange.panels[0]),'map','Mobile floor plan should move first in draft');
   await arrange.getByRole('button',{name:'Move Lights up',exact:true}).click();
   await arrange.getByRole('button',{name:'Save order'}).click();
   const order=await c.locator('nav button[data-value="lighting"]').evaluate(el=>getComputedStyle(el).order);
   assert.equal(order,'1');
   assert.equal(await page.evaluate(()=>document.querySelector('nexus-dashboard').mobileOrder.panels[0]),'map','Mobile floor plan should remain first after saving');
   assert.equal(await c.locator('.floor-plan-panel').evaluate(el=>getComputedStyle(el).order),'0');
   await c.getByRole('button',{name:'Arrange mobile'}).click();
   await arrange.getByRole('button',{name:'Reset order'}).click();
   await arrange.getByRole('button',{name:'Save order'}).click();
   assert.equal(await c.locator('.floor-plan-panel').evaluate(el=>getComputedStyle(el).order),'1');
  }
  for(const position of ['top','right','bottom','left','auto']){
   await c.getByRole('button',{name:'Arrange mobile'}).click();
   const arrange=c.getByRole('dialog',{name:'Dashboard settings'});
   await arrange.locator('[data-act=mobile-position][data-value='+position+']').click();
   await arrange.getByRole('button',{name:'Save order'}).click();
   assert.equal(await c.locator('.frame').getAttribute('data-nav-position'),position);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }
  // Independent desktop layout, visibility, compact navigation and persistence.
  await c.getByRole('button',{name:'Arrange mobile'}).click();
  const settings=c.getByRole('dialog',{name:'Dashboard settings'});
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/dashboard-settings-'+width+'.png'});
  await settings.getByRole('button',{name:'Hide AI',exact:true}).click();
  const suffix=width===1440?' on desktop':'';
  await settings.getByRole('button',{name:'Hide Floor plan'+suffix,exact:true}).click();
  assert.equal(await settings.getByRole('button',{name:'Show Floor plan'+suffix,exact:true}).count(),1);
  if(width===1440){await settings.getByRole('button',{name:'Lighting full width',exact:true}).click();await settings.getByRole('button',{name:'Move Lighting up on desktop',exact:true}).click()}
  await settings.getByRole('button',{name:'Icons only',exact:true}).click();
  await settings.locator('[data-sticky-nav]').check();
  await settings.getByRole('button',{name:'Save order'}).click();
  assert.equal(await c.locator('nav button[data-value=assistant]').count(),0);
  assert.equal(await c.locator('.bridge-panels .floor-plan-panel').count(),0);
  assert.equal(await c.locator('.frame').getAttribute('data-nav-density'),'icons');
  assert.equal(await c.locator('.app').getAttribute('data-nav-sticky'),'true');
  if(width===1440){assert.equal(await c.locator('.live-lights').evaluate(el=>getComputedStyle(el).gridColumn),'span 2');assert.equal(await c.locator('.live-lights').evaluate(el=>getComputedStyle(el).order),'0')}
  if(width===390)assert.equal(await c.locator('.nav-label').first().isVisible(),false);
  await page.evaluate(()=>{const card=document.querySelector('nexus-dashboard');card.loadMobileOrder();card.render()});
  assert.equal(await c.locator('nav button[data-value=assistant]').count(),0);
  await c.getByRole('button',{name:'View floor plan'}).click();
  assert.equal(await c.locator('h1').innerText(),'Habitat control');
  await c.locator('nav button[data-value=overview]').click();
  await c.getByRole('button',{name:'Arrange mobile'}).click();
  await settings.getByRole('button',{name:'Reset order'}).click();
  await settings.getByRole('button',{name:'Save order'}).click();
  assert.equal(await c.locator('.bridge-panels .floor-plan-panel').count(),1);
  assert.equal(await c.locator('nav button[data-value=assistant]').count(),1);
  assert.equal(await page.evaluate(()=>window.calls.length),0);
  // Drag preview does not send until committed; multiple committed changes coalesce.
  await c.locator('#live-brightness').evaluate(el=>{el.value='61';el.dispatchEvent(new Event('input',{bubbles:true,composed:true}))});
  await page.waitForTimeout(220);
  assert.equal(await page.evaluate(()=>window.calls.length),0);
  await c.locator('#live-brightness').evaluate(el=>{for(const value of ['64','65','67']){el.value=value;el.dispatchEvent(new Event('input',{bubbles:true,composed:true}));el.dispatchEvent(new Event('change',{bubbles:true,composed:true}))}});
  await page.waitForFunction(()=>window.calls.length===1&&!document.querySelector('nexus-dashboard').pending);
  assert.deepEqual(await page.evaluate(()=>window.calls[0]),['light','turn_on',{brightness_pct:67},{entity_id:'light.desk'}]);
  await c.locator('#live-color').evaluate(el=>{el.value='#123456';el.dispatchEvent(new Event('input',{bubbles:true,composed:true}));el.blur()});
  await page.waitForFunction(()=>window.calls.length===2&&!document.querySelector('nexus-dashboard').pending);
  assert.deepEqual(await page.evaluate(()=>window.calls[1]),['light','turn_on',{rgb_color:[18,52,86]},{entity_id:'light.desk'}]);
  await c.locator('#live-effect').selectOption('Aurora');
  await page.waitForFunction(()=>window.calls.length===3&&!document.querySelector('nexus-dashboard').pending);
  assert.deepEqual(await page.evaluate(()=>window.calls[2]),['light','turn_on',{effect:'Aurora'},{entity_id:'light.desk'}]);
  await page.evaluate(()=>{window.failCall=true});
  await c.getByRole('button',{name:'Turn off',exact:true}).click();
  await c.getByText('Command failed: Mock permission denied').waitFor();
  await page.evaluate(()=>{window.failCall=false});
  await c.locator('[data-act=live-zone][data-value=Kitchen]').click();
  assert.equal(await c.locator('#live-brightness').count(),0);
  await c.getByRole('button',{name:'Turn on',exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>window.calls[4]),['light','turn_on',{},{entity_id:'light.simple'}]);
  await c.locator('[data-act=live-zone][data-value=Office]').click();
  assert.equal(await c.getByRole('button',{name:'Turn on',exact:true}).isDisabled(),true);
  await c.locator('[data-act=live-zone][data-value=Bedroom]').click();
  assert.equal(await c.getByRole('button',{name:'Turn off',exact:true}).isDisabled(),true);
  await c.locator('[data-act=live-zone][data-value="Living room"]').click();
  await page.evaluate(()=>{window.mock={...window.mock,states:{...window.mock.states,'light.desk':{...window.mock.states['light.desk'],state:'off'}}};document.querySelector('nexus-dashboard').hass=window.mock;});
  assert.equal(await c.locator('.live-state').innerText(),'Off');
  assert.equal(await c.locator('[data-act=live-device][data-value="light.desk"] [data-light-tile-state]').textContent(),'off');
  assert.equal(await c.locator('[data-act=live-device][data-value="light.desk"] .map-icon svg').count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/live-'+width+'.png',fullPage:true});
  await page.evaluate(()=>{
    const card=document.querySelector('nexus-dashboard'),el=card.shadowRoot.querySelector('#live-brightness');
    el.value='79';el.dispatchEvent(new Event('change',{bubbles:true,composed:true}));
    card.hass={...window.mock,connected:false};
  });
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(()=>window.calls.length),5);
  await c.getByText('Home Assistant offline',{exact:true}).waitFor();
  assert.equal(await c.getByText('Demo mode',{exact:true}).count(),0);
  assert.equal(await c.getByRole('button',{name:'Turn on',exact:true}).isDisabled(),true);
  await page.evaluate(()=>{document.querySelector('nexus-dashboard').hass=window.mock});
  await c.getByText('Home Assistant connected',{exact:true}).waitFor();
  assert.equal(await c.getByRole('button',{name:'Turn on',exact:true}).isDisabled(),false);
  assert.equal(await page.evaluate(()=>window.calls.length),5);
  await page.evaluate(()=>{
    const card=document.querySelector('nexus-dashboard'),ed=card.constructor.getConfigElement();
    ed.setConfig({type:'custom:nexus-dashboard',read_only_entities:['sensor.test']});
    ed.hass=window.mock;document.body.append(ed);window.editorConfig=null;
    ed.addEventListener('config-changed',ev=>window.editorConfig=ev.detail.config);
  });
  const editor=page.locator('nexus-dashboard-editor');
  await editor.locator('select[data-zone="Living room"]').selectOption('light.desk');
  assert.deepEqual(await page.evaluate(()=>window.editorConfig),{type:'custom:nexus-dashboard',read_only_entities:['sensor.test'],lights:{'Living room':'light.desk'}});
  assert.equal(await page.evaluate(()=>window.calls.length),5);
  // Multi-light room and per-device temperature support.
  await page.evaluate(()=>{
    window.calls=[];
    const card=document.querySelector('nexus-dashboard');card.setConfig({type:'custom:nexus-dashboard',lights:{Bedroom:['light.desk','light.simple','light.ct','light.dead']}});
    window.mock={...window.mock,connected:true,states:{...window.mock.states,'light.ct':{state:'on',attributes:{friendly_name:'Bedside tunable white',supported_color_modes:['color_temp'],min_color_temp_kelvin:2700,max_color_temp_kelvin:5000,color_temp_kelvin:3000,brightness:150}}}};
    card.hass=window.mock;
  });
  assert.equal(await c.locator('[data-act=live-device]').count(),4);
  await c.locator('[data-act=live-device][data-value="light.ct"]').click();
  assert.equal(await c.locator('#live-color').count(),0);
  assert.equal(await c.locator('[data-act=live-temperature][data-value="2200"]').isDisabled(),true);
  assert.equal(await c.locator('[data-act=live-temperature][data-value="6500"]').isDisabled(),true);
  await c.locator('[data-act=live-temperature][data-value="4000"]').click();
  await page.waitForFunction(()=>window.calls.length===1&&!document.querySelector('nexus-dashboard').pending);
  assert.deepEqual(await page.evaluate(()=>window.calls[0]),['light','turn_on',{color_temp_kelvin:4000},{entity_id:'light.ct'}]);
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/multi-light-'+width+'.png',fullPage:true});
  await c.locator('[data-act=live-device][data-value="light.desk"]').click();
  assert.equal(await c.locator('[data-act=live-temperature]').count(),0);
  await c.getByRole('button',{name:'Room lights off',exact:true}).click();
  await page.waitForFunction(()=>window.calls.length===2&&!document.querySelector('nexus-dashboard').pending);
  assert.deepEqual(await page.evaluate(()=>window.calls[1]),['light','turn_off',{},{entity_id:['light.desk','light.simple','light.ct']}]);
  await c.getByText(/1 unavailable light/).waitFor();
  // Queue a change, switch target immediately, and make sure no old adjustment can escape.
  await page.evaluate(()=>{
   const card=document.querySelector('nexus-dashboard'),el=card.shadowRoot.querySelector('#live-brightness');
   el.value='80';el.dispatchEvent(new Event('change',{bubbles:true,composed:true}));
   card.shadowRoot.querySelector('[data-act="live-device"][data-value="light.ct"]').click();
  });
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(()=>window.calls.length),2);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await c.locator('[data-act=live-all]').click();
  assert.equal(await c.locator('#live-brightness').count(),0);
  await c.locator('.live-controls').getByRole('button',{name:'Turn on',exact:true}).click();
  await page.waitForFunction(()=>window.calls.length===3&&!document.querySelector('nexus-dashboard').pending);
  assert.deepEqual(await page.evaluate(()=>window.calls[2]),['light','turn_on',{},{entity_id:['light.desk','light.simple','light.ct']}]);
  // Whole devices expose verified registered controls without individually mapping each entity.
  await page.evaluate(()=>{
   const card=document.querySelector('nexus-dashboard'),layout=JSON.parse(JSON.stringify(card.config.layout));layout.hardware_markers=[{device_id:'hub',room:'Kitchen',x:1,y:1}];
   const states={'switch.plug':{state:'off',attributes:{friendly_name:'Workshop plug'}},'climate.ac':{state:'cool',attributes:{friendly_name:'AC',supported_features:57,hvac_modes:['off','cool','dry'],min_temp:16,max_temp:30,target_temp_step:1,temperature:22,current_temperature:24,fan_modes:['auto','low','high'],fan_mode:'auto',swing_modes:['off','vertical'],preset_modes:['eco','normal']}},'humidifier.dry':{state:'on',attributes:{friendly_name:'Dehumidifier',device_class:'dehumidifier',supported_features:1,humidity:55,current_humidity:66,min_humidity:30,max_humidity:80,target_humidity_step:5,available_modes:['normal','boost'],mode:'normal'}}};
   window.calls=[];card.setConfig({type:'custom:nexus-dashboard',layout});card.hass={connected:true,states,callService:async(...args)=>window.calls.push(args),callWS:async m=>m.type==='config/device_registry/list'?[{id:'hub',name:'Device hub'}]:Object.keys(states).map(entity_id=>({entity_id,device_id:'hub'}))};
  });
  await c.locator('[data-map-level]').selectOption('floor-1');
  await c.locator('[data-act=map-inspect][data-value="hub"]').click();
  const popup=c.getByRole('dialog',{name:'Device status'});
  await popup.getByRole('button',{name:'Switch on',exact:true}).click();
  await page.waitForFunction(()=>window.calls.length===1&&!document.querySelector('nexus-dashboard').pending);
  assert.deepEqual(await page.evaluate(()=>window.calls[0]),['switch','turn_on',{},{entity_id:'switch.plug'}]);
  assert.equal(await popup.getByRole('button',{name:/Open controls/}).count(),0);
  await popup.getByRole('group',{name:'Fan speed'}).getByRole('button',{name:'high',exact:true}).click();
  await page.waitForFunction(()=>window.calls.length===2&&!document.querySelector('nexus-dashboard').pending);
  assert.deepEqual(await page.evaluate(()=>window.calls[1]),['climate','set_fan_mode',{fan_mode:'high'},{entity_id:'climate.ac'}]);
  await popup.getByRole('slider',{name:'Target humidity slider'}).evaluate(el=>{el.value='50';el.dispatchEvent(new Event('input',{bubbles:true,composed:true}));});assert.equal(await page.evaluate(()=>window.calls.length),2);await popup.getByRole('slider',{name:'Target humidity slider'}).evaluate(el=>el.dispatchEvent(new Event('change',{bubbles:true,composed:true})));
  await page.waitForFunction(()=>window.calls.length===3&&!document.querySelector('nexus-dashboard').pending);
  assert.deepEqual(await page.evaluate(()=>window.calls[2]),['humidifier','set_humidity',{humidity:50},{entity_id:'humidifier.dry'}]);
  assert.equal(await c.locator('.device-controls').getByText('humidifier.dry',{exact:true}).count(),0);
  await popup.locator('[data-inspect-device="humidifier.dry"]').getByRole('button',{name:'Switch off',exact:true}).click();
  await page.waitForFunction(()=>window.calls.length===4&&!document.querySelector('nexus-dashboard').pending);
  assert.deepEqual(await page.evaluate(()=>window.calls[3]),['humidifier','turn_off',{},{entity_id:'humidifier.dry'}]);
  await popup.getByRole('button',{name:'Close',exact:true}).click();
  assert.equal(await c.locator('h1').innerText(),'Command bridge');
  await page.evaluate(()=>{const card=document.querySelector('nexus-dashboard');card.setConfig({type:'custom:nexus-dashboard',devices:{Kitchen:['switch.test']}});card.hass={connected:true,user:{id:'new'},states:{'switch.test':{state:'on',attributes:{friendly_name:'Test plug'}},'sensor.watts':{state:'14',attributes:{device_class:'power',unit_of_measurement:'W',friendly_name:'Plug watts'}}},callService:async(...args)=>window.calls.push(args),callWS:async m=>m.type==='config/device_registry/list'?[{id:'newplug',name:'Test plug'}]:[{entity_id:'switch.test',device_id:'newplug'},{entity_id:'sensor.watts',device_id:'newplug'}]};});
  await c.locator('.nav button[data-value=energy]').click();
  await c.getByText('14 W',{exact:true}).waitFor();
  await c.getByText('Automatically linked · Plug watts',{exact:true}).waitFor();
  await page.evaluate(()=>{const card=document.querySelector('nexus-dashboard');card.hass={...card._hass,states:{...card._hass.states,'sensor.watts':{...card._hass.states['sensor.watts'],state:'19'}}}});
  await c.getByText('19 W',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.calls.length),4);
  assert.deepEqual(errors,[]);
  console.log(width+'px: direct live adjustments, multiple lights, room power, Kelvin presets, coalescing, cancel, automatic reconnection, editor, offline and failure paths passed');
  await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
