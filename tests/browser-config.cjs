/* Browser integration tests with a mocked HA storage and actions API. Never contacts a real HA server. */
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 try{for(const [width,height] of [[1440,1000],[390,844]]){
  const page=await browser.newPage({viewport:{width,height},hasTouch:width===390});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://nexus.test/**',route=>route.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(__dirname,'../demo/index.html'),'utf8')}));
  await page.goto('https://nexus.test/nexus-test/bridge');
  await page.evaluate(()=>{
   window.raw={title:'NEXUS Test',views:[{title:'Command Bridge',path:'bridge',type:'panel',cards:[{type:'custom:nexus-dashboard',lights:{Kitchen:'light.kitchen'},other:'preserve'}]}]};
   window.writes=[];window.deviceCalls=[];window.mock={connected:true,config:{unit_system:{temperature:'°C'}},user:{is_admin:true},states:{'light.desk':{state:'on',attributes:{friendly_name:'Desk WLED',supported_color_modes:['rgbw'],brightness:128}},'light.kitchen':{state:'off',attributes:{friendly_name:'Kitchen lamp',supported_color_modes:['onoff']}},'light.bedside':{state:'off',attributes:{friendly_name:'Bedside',supported_color_modes:['color_temp']}},'sensor.temp':{state:'21',attributes:{friendly_name:'Temperature',device_class:'temperature',unit_of_measurement:'°C'}},'binary_sensor.window':{state:'off',attributes:{friendly_name:'Window contact',device_class:'window'}},'binary_sensor.motion':{state:'off',attributes:{friendly_name:'Motion sensor',device_class:'motion'}},'switch.plug':{state:'off',attributes:{friendly_name:'Smart plug'}},'sensor.power':{state:'12.3',attributes:{friendly_name:'Plug power',device_class:'power',unit_of_measurement:'W'}},'climate.heat':{state:'heat',attributes:{friendly_name:'Radiator thermostat',supported_features:1,min_temp:7,max_temp:28,target_temp_step:.5,temperature:20,current_temperature:19.5,hvac_modes:['off','heat'],hvac_action:'heating'}}},async callService(...a){window.deviceCalls.push(a)},async callWS(m){
    if(m.type==='config/device_registry/list')return [{id:'motion-hub',name:'Multi sensor',manufacturer:'Example',model:'MS1'},{id:'plug-hub',name:'Plug hardware'}];
    if(m.type==='config/entity_registry/list')return [{entity_id:'sensor.temp',device_id:'motion-hub'},{entity_id:'sensor.humidity',device_id:'motion-hub'},{entity_id:'binary_sensor.motion',device_id:'motion-hub'},{entity_id:'sensor.battery',device_id:'motion-hub'},{entity_id:'switch.status_led',device_id:'motion-hub'},{entity_id:'switch.plug',device_id:'plug-hub'},{entity_id:'sensor.power',device_id:'plug-hub'}];
    if(m.type==='lovelace/dashboards/list')return [{url_path:'nexus-test',mode:'storage'}];
    if(m.type==='lovelace/config')return structuredClone(window.raw);
    if(m.type==='lovelace/config/save'){window.writes.push(structuredClone(m));window.raw=structuredClone(m.config);return null}
    throw Error('Unexpected API call');
   }};
   Object.assign(window.mock.states,{'light.extra':{state:'off',attributes:{friendly_name:'Extra lamp',supported_color_modes:['onoff']}},'sensor.humidity':{state:'52',attributes:{friendly_name:'Humidity',unit_of_measurement:'%',device_class:'humidity'}},'sensor.battery':{state:'89',attributes:{friendly_name:'Battery',unit_of_measurement:'%',device_class:'battery'}},'switch.extra':{state:'off',attributes:{friendly_name:'Extra switch'}},'switch.status_led':{state:'on',attributes:{friendly_name:'Status LED'}}});
   const card=document.querySelector('nexus-dashboard');card.setConfig(window.raw.views[0].cards[0]);card.hass=window.mock;
  });
  const c=page.locator('nexus-dashboard');
  assert.equal(await c.locator('.cog').count(),1);
  await c.getByRole('button',{name:'Edit dashboard'}).click();
  assert.equal(await c.getByText('Edit mode',{exact:true}).count(),1);
  assert.equal(await c.getByRole('button',{name:'Turn on',exact:true}).isDisabled(),true);
  // Actual mouse/touch drag from dedicated handle, insertion preview and persisted responsive order.
  {
  assert.equal(await c.locator('[data-bridge-panel]').count(),4);
  const kind=width===390?'panels':'desktopPanels',other=width===390?'desktopPanels':'panels';
  const before=await page.evaluate(()=>JSON.parse(JSON.stringify(document.querySelector('nexus-dashboard').mobileOrder)));
  const source=width===390?'monitor':'map',target=width===390?'devices':'lighting',side=width===390?'before':'after';
  const handle=c.locator('[data-act=panel-handle][data-value="'+source+'"]'),drop=c.locator('[data-bridge-panel="'+target+'"]');
  await drop.scrollIntoViewIfNeeded();await handle.scrollIntoViewIfNeeded();
  const a=await handle.boundingBox(),b=await drop.boundingBox();
  const from={x:a.x+a.width/2,y:a.y+a.height/2},to=width===390?{x:b.x+b.width*.5,y:b.y+Math.min(25,b.height/4)}:{x:b.x+b.width*.75,y:b.y+Math.min(60,b.height/3)};
  assert.ok(from.y>0&&from.y<height&&to.y>0&&to.y<height,JSON.stringify({from,to,height}));
  if(width===390){
   const client=await page.context().newCDPSession(page);
   await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[from]});
   await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[to]});
   await page.waitForFunction(({target,side})=>document.querySelector('nexus-dashboard').shadowRoot.querySelector('[data-bridge-panel="'+target+'"]').dataset.dropSide===side,{target,side});
   const ghost=c.locator('.bridge-drag-ghost');assert.equal(await ghost.count(),1);assert.equal(await ghost.evaluate(el=>getComputedStyle(el).pointerEvents),'none');assert.match(await ghost.textContent(),/Drop before Devices/);
   assert.deepEqual(await page.evaluate(k=>document.querySelector('nexus-dashboard').mobileOrder[k],kind),before[kind]);
   await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await client.detach();
  }else{
   await page.mouse.move(from.x,from.y);await page.mouse.down();await page.mouse.move(to.x,to.y,{steps:8});
   await page.waitForFunction(({target,side})=>document.querySelector('nexus-dashboard').shadowRoot.querySelector('[data-bridge-panel="'+target+'"]').dataset.dropSide===side,{target,side});
   const ghost=c.locator('.bridge-drag-ghost');assert.equal(await ghost.count(),1);assert.match(await ghost.textContent(),/Drop after Lighting/);
   const pos=await ghost.boundingBox();assert.ok(Math.abs(pos.x-Math.min(width-pos.width-6,to.x+14))<3,JSON.stringify({pos,to}));
   assert.deepEqual(await page.evaluate(k=>document.querySelector('nexus-dashboard').mobileOrder[k],kind),before[kind]);
   await page.mouse.up();
  }
  assert.equal(await c.locator('.bridge-drag-ghost').count(),0);
  const expected=before[kind].filter(v=>v!==source);expected.splice(expected.indexOf(target)+(side==='after'?1:0),0,source);
  const after=await page.evaluate(()=>JSON.parse(JSON.stringify(document.querySelector('nexus-dashboard').mobileOrder)));
  assert.deepEqual(after[kind],expected);assert.deepEqual(after[other],before[other]);
  assert.equal(await c.locator('[data-bridge-panel="'+source+'"]').evaluate(el=>getComputedStyle(el).order),String(expected.indexOf(source)));
  await page.evaluate(()=>{const card=document.querySelector('nexus-dashboard');card.loadMobileOrder();card.render()});
  assert.deepEqual(await page.evaluate(k=>document.querySelector('nexus-dashboard').mobileOrder[k],kind),expected);
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/bridge-edit-'+width+'.png',fullPage:true});
  await c.getByRole('button',{name:'Undo last move'}).click();
  assert.deepEqual(await page.evaluate(k=>document.querySelector('nexus-dashboard').mobileOrder[k],kind),before[kind]);
  // Keyboard moves use the same persistence and undo path.
  await handle.focus();await handle.press(width===390?'ArrowUp':'ArrowRight');
  assert.deepEqual(await page.evaluate(k=>document.querySelector('nexus-dashboard').mobileOrder[k],kind),expected);
  await c.getByRole('button',{name:'Undo last move'}).click();
  assert.deepEqual(await page.evaluate(k=>document.querySelector('nexus-dashboard').mobileOrder[k],kind),before[kind]);
  await page.waitForFunction(()=>[...document.querySelector('nexus-dashboard').shadowRoot.querySelectorAll('[data-bridge-panel]')].every(p=>p.getAnimations().length===0));
  if(width===1440){
   await handle.scrollIntoViewIfNeeded();const r=await handle.boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
   await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+25,y+20,{steps:4});
   await c.locator('.bridge-drag-ghost').waitFor({state:'visible'});await page.keyboard.press('Escape');
   assert.equal(await c.locator('.bridge-drag-ghost').count(),0);await page.mouse.up();
   assert.deepEqual(await page.evaluate(k=>document.querySelector('nexus-dashboard').mobileOrder[k],kind),before[kind]);
   await page.emulateMedia({reducedMotion:'reduce'});await handle.focus();await handle.press('ArrowRight');
   assert.deepEqual(await page.evaluate(k=>document.querySelector('nexus-dashboard').mobileOrder[k],kind),expected);
   assert.equal(await page.evaluate(()=>[...document.querySelector('nexus-dashboard').shadowRoot.querySelectorAll('[data-bridge-panel]')].some(p=>p.getAnimations().length)),false);
   await c.getByRole('button',{name:'Undo last move'}).click();await page.emulateMedia({reducedMotion:'no-preference'});
  }
  assert.equal(await page.evaluate(()=>window.writes.length+window.deviceCalls.length),0);
  }

  // Desktop geometry: real resize with live snap preview, no writes until release, responsive column fallback, undo.
  {
   const grid=c.locator('.bridge-panels'),resize=c.getByRole('button',{name:'Resize Floor plan',exact:true}),mapPanel=c.locator('[data-bridge-panel=map]');
   if(width===1440){
    const before=await page.evaluate(()=>JSON.parse(JSON.stringify(document.querySelector('nexus-dashboard').mobileOrder)));
    await c.getByRole('button',{name:'3 columns',exact:true}).click();
    assert.equal(await grid.getAttribute('data-grid-columns'),'3');
    assert.equal(await mapPanel.getAttribute('data-panel-span'),'2');
    await resize.scrollIntoViewIfNeeded();const r=await resize.boundingBox(),g=await grid.boundingBox();
    const x=r.x+r.width/2,y=r.y+r.height/2,toX=x-g.width/3*.75,toY=y+80;
    assert.ok(toX>0&&toY<height,JSON.stringify({x,y,toX,toY,g}));
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(toX,toY,{steps:8});
    assert.equal(await mapPanel.getAttribute('data-panel-span'),'1');
    assert.equal(await mapPanel.getAttribute('data-resizing'),'true');
    assert.equal(await page.evaluate(()=>document.querySelector('nexus-dashboard').mobileOrder.spans.map),2);
    await page.mouse.up();
    const after=await page.evaluate(()=>JSON.parse(JSON.stringify(document.querySelector('nexus-dashboard').mobileOrder)));
    assert.equal(after.spans.map,1);assert.ok(after.heights.map>252);assert.deepEqual(after.panels,before.panels);
    assert.equal(await mapPanel.evaluate(el=>getComputedStyle(el).gridColumn),'span 1');
    assert.equal(await mapPanel.locator('canvas:not([data-map-stack])').first().evaluate(el=>getComputedStyle(el).height),after.heights.map+'px');
    await page.evaluate(()=>{const card=document.querySelector('nexus-dashboard');card.loadMobileOrder();card.render()});
    assert.equal(await grid.getAttribute('data-grid-columns'),'3');
    assert.equal(await mapPanel.getAttribute('data-panel-span'),'1');
    await c.getByRole('button',{name:'Undo last move'}).click();assert.equal(await mapPanel.getAttribute('data-panel-span'),'2');
    await resize.press('ArrowLeft');assert.equal(await mapPanel.getAttribute('data-panel-span'),'1');
    await c.getByRole('button',{name:'Undo last move'}).click();
    await c.getByRole('button',{name:'4 columns',exact:true}).click();assert.equal(await grid.getAttribute('data-grid-columns'),'4');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.setViewportSize({width:1050,height});await page.waitForFunction(()=>document.querySelector('nexus-dashboard').shadowRoot.querySelector('.bridge-panels').dataset.gridColumns==='2');
    await page.setViewportSize({width:390,height:844});await page.waitForFunction(()=>document.querySelector('nexus-dashboard').shadowRoot.querySelector('.bridge-panels').dataset.gridColumns==='1');assert.equal(await resize.isVisible(),false);
    await page.setViewportSize({width,height});await page.waitForFunction(()=>document.querySelector('nexus-dashboard').shadowRoot.querySelector('.bridge-panels').dataset.gridColumns==='4');
    if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/bridge-resize-'+width+'.png',fullPage:true});
    await c.getByRole('button',{name:'2 columns',exact:true}).click();
    assert.equal(await grid.getAttribute('data-grid-columns'),'2');
    assert.deepEqual(await page.evaluate(()=>document.querySelector('nexus-dashboard').mobileOrder.spans),before.spans);
   }else{
    assert.equal(await grid.getAttribute('data-grid-columns'),'1');assert.equal(await resize.isVisible(),false);
    assert.equal(await c.getByRole('button',{name:'3 columns',exact:true}).count(),0);
   }
   assert.equal(await page.evaluate(()=>window.writes.length+window.deviceCalls.length),0);
  }
  // Profile preview, per-profile history and settings, real viewport changes, reset isolation.
  if(width===1440){
   const profile=c.locator('.app'),grid=c.locator('.bridge-panels'),pick=v=>c.locator('[data-act=panel-preview][data-value="'+v+'"]'),settings=c.getByRole('dialog',{name:'Dashboard settings'});
   const desktop=await page.evaluate(()=>JSON.stringify(document.querySelector('nexus-dashboard').layoutProfiles.desktop));
   const choose=async(v)=>{await pick(v).click();await page.waitForFunction(v=>document.querySelector('nexus-dashboard').shadowRoot.querySelector('.app').dataset.layoutProfile===v,v)};
   await choose('tablet');assert.equal(await grid.getAttribute('data-grid-columns'),'2');
   assert.ok((await profile.boundingBox()).width<=821);
   await c.getByRole('button',{name:'1 column',exact:true}).click();assert.equal(await grid.getAttribute('data-grid-columns'),'1');
   await c.getByRole('button',{name:'2 columns',exact:true}).click();
   await c.getByRole('button',{name:'Undo last move'}).click();assert.equal(await grid.getAttribute('data-grid-columns'),'1');
   await c.getByRole('button',{name:'Undo last move'}).click();assert.equal(await grid.getAttribute('data-grid-columns'),'2');
   await c.getByRole('button',{name:'Redo',exact:true}).click();assert.equal(await grid.getAttribute('data-grid-columns'),'1');
   await c.getByRole('button',{name:'Settings / Arrange mobile'}).click();
   await settings.getByRole('button',{name:'Hide Devices on tablet',exact:true}).click();
   await settings.locator('[data-act=mobile-position][data-value=right]').click();
   await settings.locator('[data-act=mobile-controls][data-value=compact]').click();
   await settings.locator('[data-act=mobile-map-mode][data-value="2d"]').click();
   await settings.locator('[data-profile-panel-height=lighting]').selectOption('480');
   await settings.getByRole('button',{name:'Save order'}).click();
   assert.equal(await profile.getAttribute('data-control-density'),'compact');
   assert.equal(await c.locator('.frame').getAttribute('data-nav-position'),'right');
   assert.equal(await c.locator('[data-act=map-mode][data-value="2d"]').getAttribute('aria-pressed'),'true');
   assert.equal(await c.locator('[data-bridge-panel=lighting]').evaluate(el=>getComputedStyle(el).minHeight),'480px');
   await c.getByRole('button',{name:'Undo last move'}).click();assert.equal(await profile.getAttribute('data-control-density'),'standard');
   await c.getByRole('button',{name:'Redo',exact:true}).click();assert.equal(await profile.getAttribute('data-control-density'),'compact');
   if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/profile-tablet.png',fullPage:true});
   await choose('phone');assert.ok((await profile.boundingBox()).width<=391);assert.equal(await grid.getAttribute('data-grid-columns'),'1');
   assert.equal(await c.getByRole('button',{name:'Undo last move'}).isDisabled(),true);
   await c.getByRole('button',{name:'Settings / Arrange mobile'}).click();await settings.getByRole('button',{name:'Hide Floor plan',exact:true}).click();
   await settings.locator('[data-act=mobile-position][data-value=bottom]').click();await settings.getByRole('button',{name:'Save order'}).click();
   await c.getByRole('button',{name:'Reset phone layout',exact:true}).click();
   await c.getByRole('button',{name:'Cancel reset',exact:true}).click();assert.equal(await c.locator('.frame').getAttribute('data-nav-position'),'bottom');
   await c.getByRole('button',{name:'Reset phone layout',exact:true}).click();await c.getByRole('button',{name:'Confirm reset',exact:true}).click();
   assert.equal(await c.locator('.frame').getAttribute('data-nav-position'),'auto');
   await c.getByRole('button',{name:'Undo last move'}).click();assert.equal(await c.locator('.frame').getAttribute('data-nav-position'),'bottom');
   if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/profile-phone.png',fullPage:true});
   await pick('auto').click();assert.equal(await profile.getAttribute('data-layout-profile'),'desktop');
   assert.equal(await page.evaluate(()=>JSON.stringify(document.querySelector('nexus-dashboard').layoutProfiles.desktop)),desktop);
   // Desktop preview does not leak into live mode. Real tablet and phone sizes activate their stored profiles.
   await page.setViewportSize({width:820,height:1100});await page.waitForFunction(()=>document.querySelector('nexus-dashboard').layoutProfile()==='tablet'&&document.querySelector('nexus-dashboard').activeLayoutProfile==='tablet');
   await c.getByRole('button',{name:'Done',exact:true}).click();
   assert.equal(await c.locator('[data-bridge-panel=devices]').count(),0);
   assert.equal(await grid.getAttribute('data-grid-columns'),'1');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.setViewportSize({width:1000,height:700});await page.waitForFunction(()=>document.querySelector('nexus-dashboard').activeLayoutProfile==='tablet');assert.equal(await grid.getAttribute('data-grid-columns'),'1');
   await page.setViewportSize({width:390,height:844});await page.waitForFunction(()=>document.querySelector('nexus-dashboard').activeLayoutProfile==='phone');
   assert.equal(await c.locator('[data-bridge-panel=map]').count(),0);
   await page.evaluate(()=>{const card=document.querySelector('nexus-dashboard');card.loadMobileOrder();card.render()});
   assert.equal(await c.locator('[data-bridge-panel=map]').count(),0);
   // Reset each test profile before returning to the main regression suite.
   for(const w of [390,820]){
    await page.setViewportSize({width:w,height:1000});await page.waitForFunction(w=>document.querySelector('nexus-dashboard').activeLayoutProfile===(w===390?'phone':'tablet'),w);
    await c.getByRole('button',{name:'Settings / Arrange mobile'}).click();await settings.getByRole('button',{name:'Reset order'}).click();await settings.getByRole('button',{name:'Save order'}).click();
   }
   await page.setViewportSize({width,height});await page.waitForFunction(()=>document.querySelector('nexus-dashboard').activeLayoutProfile==='desktop');
   assert.equal(await c.locator('[data-bridge-panel=map]').count(),1);
   await c.getByRole('button',{name:'Edit dashboard'}).click();
   assert.equal(await page.evaluate(()=>window.writes.length+window.deviceCalls.length),0);
  }
  const visibleRoom=c.locator('.cog[data-value="Living room"]:visible');
  await visibleRoom.click();
  const dg=c.getByRole('dialog');
  await dg.getByRole('button',{name:'Save configuration'}).waitFor();
  await dg.locator('select[data-config-zone="Living room"]').selectOption('light.desk');
  assert.equal(await page.evaluate(()=>window.writes.length),0);
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/edit-'+width+'.png'});
  await dg.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.writes.length),0);
  await visibleRoom.click();
  await dg.locator('select[data-config-zone="Living room"]').selectOption('light.desk');
  await dg.locator('select[data-config-zone="Living room"]').selectOption('light.bedside');
  for(const id of ['sensor.temp','binary_sensor.window','binary_sensor.motion','sensor.power'])await dg.locator('select[data-config-sensor="Living room"]').selectOption(id);
  for(const id of ['switch.plug','climate.heat'])await dg.locator('select[data-config-device="Living room"]').selectOption(id);
  await dg.locator('select[data-config-power="switch.plug"]').selectOption('sensor.power');
  await dg.getByRole('button',{name:'Save configuration'}).click();
  await dg.waitFor({state:'hidden'});
  await c.getByText('Configuration saved to Home Assistant.').waitFor();
  assert.deepEqual(await page.evaluate(()=>window.raw.views[0].cards[0].lights),{'Living room':['light.desk','light.bedside'],Kitchen:'light.kitchen'});
  assert.equal(await page.evaluate(()=>window.raw.views[0].cards[0].other),'preserve');
  // monitor is separately configurable, even before an entity has been assigned.
  await c.getByRole('button',{name:'Configure entity monitor'}).click();
  await dg.locator('#config-monitor-picker').selectOption('sensor.temp');
  await dg.getByRole('button',{name:'Add entity'}).click();
  await dg.getByRole('button',{name:'Save configuration'}).click();
  await dg.waitFor({state:'hidden'});
  await c.getByText('Configuration saved to Home Assistant.').waitFor();
  assert.deepEqual(await page.evaluate(()=>window.raw.views[0].cards[0].read_only_entities),['sensor.temp']);
  // Stale config is refused rather than overwritten.
  await visibleRoom.click();
  await dg.locator('[data-act=config-light-remove][data-value="light.desk"]').click();
  await page.evaluate(()=>window.raw.title='Updated elsewhere');
  await dg.getByRole('button',{name:'Save configuration'}).click();
  await dg.getByText(/Dashboard changed elsewhere/).waitFor();
  assert.equal(await page.evaluate(()=>window.writes.length),2);
  await dg.getByRole('button',{name:'Cancel',exact:true}).click();
  // Layout editing uses stable IDs and the same guarded storage transaction.
  assert.equal(await c.locator('.mode-banner [data-kind=layout]').count(),0);
  const layoutCog=c.locator('.panel > .cog[data-kind=layout]');
  assert.equal(await layoutCog.count(),1);
  await layoutCog.click();
  assert.equal(await dg.locator('.graph-manage [data-act=layout-graph-delete-room]').isDisabled(),true);
  await dg.locator('[data-graph=room]').selectOption('Kitchen');
  assert.equal(await dg.getByRole('button',{name:'Delete room',exact:true}).isDisabled(),true);
  assert.match(await dg.getByRole('button',{name:'Delete room',exact:true}).getAttribute('title'),/Remove assigned lights/);
  await dg.locator('[data-layout-id="Kitchen"][data-layout-key="name"]').fill('Renamed kitchen');
  assert.equal(await dg.locator('[data-act=layout-remove-room][data-value=Kitchen]').isDisabled(),true);
  await dg.getByRole('button',{name:'New floor / building'}).click();
  assert.equal(await dg.locator('[data-graph=level]').inputValue(),'floor-2');
  await dg.locator('[data-layout-id="floor-2"][data-layout-key="name"]').fill('Upper floor');
  await dg.locator('[data-act=layout-add-room][data-value="floor-2"]').click();
  await dg.locator('[data-layout-id="room-1"][data-layout-key="name"]').fill('Studio');
  await dg.getByRole('button',{name:'New floor / building'}).click();
  assert.equal(await dg.locator('[data-graph=level]').inputValue(),'floor-3');
  await dg.locator('[data-layout-id="floor-3"][data-layout-key="name"]').fill('Detached annex');
  await dg.locator('[data-graph=kind]').selectOption('building');
  assert.equal(await dg.locator('[data-layout-id="floor-3"][data-layout-key="kind"]').inputValue(),'building');
  await dg.locator('[data-act=layout-add-room][data-value="floor-3"]').click();
  await dg.locator('[data-layout-id="room-2"][data-layout-key="name"]').fill('Hobby room');
  // Graphical editor: actual pointer interactions on the responsive canvas.
  await dg.locator('[data-graph=level]').selectOption('floor-2');
  const canvas=dg.locator('.graph-canvas');
  const choose=async(kind,id)=>{await dg.locator('[data-act=placement-open][data-kind='+kind+']').click();await dg.locator('[data-act=placement-choice][data-kind='+kind+'][data-value="'+id+'"]').click()};
  async function graphPoint(x,y){
   await canvas.evaluate(el=>el.scrollIntoView({block:"center",inline:"nearest"}));
   await page.waitForFunction(()=>document.querySelector('nexus-dashboard').shadowRoot.querySelector('.graph-canvas')?._grid);
   return canvas.evaluate((el,[x,y])=>{const b=el.getBoundingClientRect(),g=el._grid;return {x:b.left+g.ox+x*g.scale,y:b.top+g.oy+y*g.scale}},[x,y]);
  }
  async function tap(x,y){const p=await graphPoint(x,y);await page.mouse.click(p.x,p.y);}
  async function drag(x,y,X,Y){const p=await graphPoint(x,y),q=await graphPoint(X,Y);await page.mouse.move(p.x,p.y);await page.mouse.down();await page.mouse.move(q.x,q.y,{steps:5});await page.mouse.up();}
  const tool=v=>dg.locator('[data-act=layout-graph-tool][data-value="'+v+'"]').click();
  await tool('outline');
  for(const [x,y] of [[5,1],[11,1],[11,4],[8,4],[8,7],[5,7]])await tap(x,y);
  await dg.getByRole('button',{name:'Finish outline'}).click();
  await dg.locator('[data-layout-id="room-3"][data-layout-key="name"]').fill('L room');
  await tool('rect');await drag(8,4,11,7);
  await tool('move');await drag(9,5,13,5);
  await tool('resize');await drag(15,7,16,8);
  await tool('door');await drag(6,1,8,1);
  await tool('divider');await drag(5,2,5,4);
  // Delete a newly drawn room and its attached mark from the draft using the toolbar.
  await tool('rect');await drag(0,8,3,11);
  await tool('door');await drag(0,8,2,8);
  assert.equal(await dg.locator('[data-graph=room]').inputValue(),'room-5');
  await dg.locator('.graph-manage [data-act=layout-graph-delete-room]').click();
  await dg.getByRole('heading',{name:'Delete room?'}).waitFor();
  await dg.getByText(/1 attached doorway\/divider\/window marks/).waitFor();
  await dg.getByRole('button',{name:'Keep room'}).click();
  assert.ok(await dg.locator('[data-layout-id="room-5"]').count()>0);
  await dg.locator('.graph-manage [data-act=layout-graph-delete-room]').click();
  await dg.getByRole('button',{name:'Confirm delete'}).click();
  assert.equal(await dg.locator('[data-layout-id="room-5"]').count(),0);
  assert.equal(await dg.locator('[data-graph=room]').inputValue(),'');
  assert.equal(await dg.getByRole('button',{name:'Delete room',exact:true}).isDisabled(),true);
  // Connect two house floors with a stair landing; detached buildings cannot be destinations.
  await tool('stairs');await tap(2,2);
  await dg.getByText('First landing placed. Select another floor.').waitFor();
  await dg.locator('[data-graph=level]').selectOption('floor-3');
  assert.equal(await dg.locator('[data-graph=level]').inputValue(),'floor-2');
  await dg.locator('[data-graph=level]').selectOption('floor-1');
  await tap(1.5,1.5);
  await dg.getByText('Stair connection added to draft.').waitFor();
  await dg.locator('[data-graph=level]').selectOption('floor-2');
  // Place two independent lights in the same room; reposition and remove without changing assignment.
  await dg.locator('[data-graph=level]').selectOption('floor-1');
  await dg.locator('[data-graph=room]').selectOption('Living room');
  await tool('light');
  await choose('light','light.desk');
  await tap(2,1);await dg.getByText('Light marker placed in draft.').waitFor();
  await tap(7,1);await dg.getByText('Selected Renamed kitchen. Choose a light and tap to place it.').waitFor();
  assert.equal(await dg.locator('[data-graph=room]').inputValue(),'Kitchen');
  await tap(2.5,1);await dg.getByText('Selected Living room. Choose a light and tap to place it.').waitFor();
  await choose('light','light.desk');
  await tap(2.5,1);
  await choose('light','light.bedside');
  await tap(4.5,2);
  await dg.locator('[data-act=layout-graph-remove-light][data-value="1"]').click();
  await dg.getByText('Marker removed; light assignment unchanged.').waitFor();
  await tap(4.5,2);
  // Draw a window along the Living room wall and link a contact sensor.
  await tool('window');await drag(0,1,0,3);
  await dg.locator('[data-graph=contact][aria-label="Contact sensor for Window"]').selectOption('binary_sensor.window');
  await dg.getByText('Contact sensor linked in draft.').waitFor();
  await tool('sensor');await choose('sensor','sensor.temp');await tap(1,2.5);
  await dg.getByText('Sensor marker placed in draft.').waitFor();
  await choose('sensor','binary_sensor.motion');await tap(5,3);
  await tool('device');await choose('device','switch.plug');await tap(1,1);
  await dg.getByText('Device marker placed in draft.').waitFor();
  await choose('device','climate.heat');await tap(3,3);
  await tool('hardware');await dg.locator('[data-placement-search=hardware]').fill('Multi sensor');assert.equal(await dg.locator('[data-act=placement-choice][data-value=plug-hub]').isVisible(),false);await dg.locator('[data-placement-search=hardware]').press('ArrowDown');await dg.locator('[data-placement-search=hardware]').press('Enter');await tap(3.5,.5);
  await dg.getByText('Whole device marker placed in draft.').waitFor();
  await dg.locator('[data-graph=room]').selectOption('Kitchen');
  await tool('light');await choose('light','light.extra');
  await tap(1,1);await dg.getByText('Selected Living room. Choose a light and tap to place it.').waitFor();
  await tap(8,1);await dg.getByText('Selected Renamed kitchen. Choose a light and tap to place it.').waitFor();
  await choose('light','light.extra');
  await tap(8,1);await dg.getByText('Light marker placed in draft.').waitFor();
  await tool('sensor');await choose('sensor','sensor.humidity');await tap(8,2);
  await dg.getByText('Sensor marker placed in draft.').waitFor();
  await tool('device');await tap(1,1);await dg.getByText('Selected Living room. Choose a device and tap to place it.').waitFor();await tap(8,3);await dg.getByText('Selected Renamed kitchen. Choose a device and tap to place it.').waitFor();await choose('device','switch.extra');await tap(8,3);
  await dg.getByText('Device marker placed in draft.').waitFor();
  assert.equal(await page.evaluate(()=>window.raw.views[0].cards[0].lights.Kitchen),'light.kitchen');
  if(process.env.SCREENSHOT_DIR){await dg.locator('.graph-stage').scrollIntoViewIfNeeded();await page.screenshot({path:process.env.SCREENSHOT_DIR+'/layout-workbench-'+width+'.png'});}
  await dg.locator('[data-graph=level]').selectOption('floor-2');
  // Cancel an unfinished stair placement before saving.
  await tool('stairs');await tap(2,2);
  await dg.getByRole('button',{name:'Cancel stair connection'}).click();
  const image=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=32;c.height=24;c.getContext('2d').fillRect(0,0,8,8);return c.toDataURL().split(',')[1]});
  await dg.locator('[data-graph=image]').setInputFiles({name:'fictional.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
  await dg.getByText('Trace image loaded locally.').waitFor();
  assert.equal(await page.evaluate(()=>window.writes.length),2);
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/graphical-editor-'+width+'.png'});
  await dg.getByRole('button',{name:'Save configuration'}).click();
  await dg.waitFor({state:'hidden'});
  await c.getByText('Configuration saved to Home Assistant.').waitFor();
  assert.equal(await page.evaluate(()=>window.raw.views[0].cards[0].layout.levels.length),3);
  const saved=await page.evaluate(()=>window.raw.views[0].cards[0].layout);
  assert.equal(saved.rooms.find(r=>r.id==='room-3').points.length,6);
  assert.deepEqual(saved.rooms.find(r=>r.id==='room-4'),{id:'room-4',name:'New room',level:'floor-2',x:12,y:4,w:4,h:4});
  assert.equal(saved.features.length,3);
  assert.deepEqual(saved.device_markers,[{room:'Living room',entity_id:'switch.plug',x:1,y:1},{room:'Living room',entity_id:'climate.heat',x:3,y:3},{room:'Kitchen',entity_id:'switch.extra',x:2,y:3}]);
  assert.deepEqual(await page.evaluate(()=>window.raw.views[0].cards[0].device_power),{'Living room':{'switch.plug':'sensor.power'}});
  assert.deepEqual(saved.features.find(f=>f.kind==='window'),{room:'Living room',kind:'window',a:[0,1],b:[0,3],sensor:'binary_sensor.window'});
  assert.deepEqual(saved.sensor_markers,[{room:'Living room',entity_id:'sensor.temp',x:1,y:2.5},{room:'Living room',entity_id:'binary_sensor.motion',x:5,y:3},{room:'Kitchen',entity_id:'sensor.humidity',x:2,y:2}]);
  assert.deepEqual(saved.markers,[{room:'Living room',entity_id:'light.desk',x:2.5,y:1},{room:'Living room',entity_id:'light.bedside',x:4.5,y:2},{room:'Kitchen',entity_id:'light.extra',x:2,y:1}]);
  assert.deepEqual(saved.hardware_markers,[{room:'Living room',device_id:'motion-hub',x:3.5,y:.5}]);
  assert.deepEqual(saved.stairs,[{from:{room:'room-1',x:2,y:2},to:{room:'Living room',x:1.5,y:1.5}}]);
  assert.ok(!saved.rooms.some(r=>r.id==='room-5'));
  assert.equal(saved.levels.find(l=>l.id==='floor-3').kind,'building');
  assert.ok(!JSON.stringify(saved).includes('fictional.png')&&!JSON.stringify(saved).includes('data:image'));

  assert.deepEqual(await page.evaluate(()=>window.raw.views[0].cards[0].lights.Kitchen),['light.kitchen','light.extra']);
  // Reopen the saved layout. Directly drag and edit persisted device markers.
  await layoutCog.click();
  await dg.locator('[data-graph=level]').selectOption('floor-1');
  await tool('move');await drag(8,3,8.5,3);
  await dg.getByText('Device marker moved in draft.').waitFor();
  assert.equal(await dg.locator('.selected-marker strong').innerText(),'Extra switch');
  await drag(8.5,3,5.5,3.5);
  await dg.getByText(/Device moved and reassigned in draft/).waitFor();
  await dg.getByRole('button',{name:'Reposition',exact:true}).click();
  await dg.getByRole('button',{name:'Cancel reposition',exact:true}).waitFor();
  await dg.locator('[data-graph=level]').selectOption('floor-2');await tap(2,1);
  await dg.getByText(/Device moved and reassigned in draft/).waitFor();
  await dg.getByRole('button',{name:'Reposition',exact:true}).click();
  await dg.getByRole('button',{name:'Cancel reposition',exact:true}).waitFor();
  await dg.locator('[data-graph=level]').selectOption('floor-1');await tap(9,3);
  await dg.getByText(/Device moved and reassigned in draft/).waitFor();
  // Removal from map keeps its light assignment.
  await tool('markers');await tap(8,1);
  await dg.getByRole('button',{name:'Remove from map',exact:true}).click();
  await dg.getByText('Device marker removed; room assignment unchanged.').waitFor();
  // Unassign a sensor rather than just removing its position; cancellation is explicit.
  await tap(8,2);
  await dg.getByRole('button',{name:'Remove from room',exact:true}).click();
  await dg.getByRole('button',{name:'Keep device',exact:true}).click();
  await dg.getByRole('button',{name:'Remove from room',exact:true}).click();
  await dg.getByRole('button',{name:'Confirm remove from room',exact:true}).click();
  await dg.getByText('Device removed from room in draft.').waitFor();
  // Move registered hardware without assigning or unassigning its individual sensors.
  await tap(3.5,.5);assert.equal(await dg.locator(".selected-marker strong").innerText(),"Multi sensor");await dg.getByRole('button',{name:'Reposition',exact:true}).click();
  await tap(3.5,1.5);await dg.getByText('Device marker moved in draft.').waitFor();
  await dg.getByRole('button',{name:'Reposition',exact:true}).click();await tap(3.5,.5);
  await dg.getByText('Device marker moved in draft.').waitFor();
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/marker-editor-'+width+'.png'});
  // No configuration or service write before save. First cancel the entire draft.
  assert.deepEqual(await page.evaluate(()=>window.raw.views[0].cards[0].layout),saved);
  await dg.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>window.raw.views[0].cards[0].layout),saved);
  await layoutCog.click();await dg.locator('[data-graph=level]').selectOption('floor-1');
  // Keyboard-accessible selection is also available; choose the extra switch.
  await tool('markers');
  const markerSelect=dg.locator('[data-graph=edit-marker]');
  const option=await markerSelect.locator('option').evaluateAll(nodes=>nodes.find(o=>o.textContent.includes('Extra switch')).value);
  await markerSelect.selectOption(option);
  await dg.getByRole('button',{name:'Reposition',exact:true}).click();await tap(9,3);
  await dg.getByText('Device marker moved in draft.').waitFor();
  await tap(8,1);await dg.getByRole('button',{name:'Remove from map',exact:true}).click();
  await tap(8,2);await dg.getByRole('button',{name:'Remove from room',exact:true}).click();await dg.getByRole('button',{name:'Confirm remove from room',exact:true}).click();
  await dg.getByRole('button',{name:'Save configuration'}).click();await dg.waitFor({state:'hidden'});
  const edited=await page.evaluate(()=>window.raw.views[0].cards[0]);
  assert.deepEqual(edited.layout.device_markers.find(m=>m.entity_id==='switch.extra'),{room:'Kitchen',entity_id:'switch.extra',x:3,y:3});
  assert.equal(edited.layout.markers.some(m=>m.entity_id==='light.extra'),false);assert.ok(edited.lights.Kitchen.includes('light.extra'));
  assert.equal(edited.layout.sensor_markers.some(m=>m.entity_id==='sensor.humidity'),false);assert.equal(edited.sensors.Kitchen,undefined);
  assert.equal(await page.evaluate(()=>window.deviceCalls.length),0);
  // Filter the floor plan and toggle the projection on both screen sizes.
  await c.getByRole('button',{name:'2D',exact:true}).click();
  await c.locator('[data-map-level]').selectOption('all');
  assert.equal(await c.locator('[data-map-canvas]').count(),3);
  await c.locator('[data-map-level]').selectOption('floor-2');
  assert.equal(await c.locator('[data-map-canvas]').count(),1);
  assert.equal(await c.locator('[data-map-canvas]').getAttribute('data-map-canvas'),'floor-2');
  await layoutCog.click();
  assert.equal(await dg.locator('[data-graph=level]').inputValue(),'floor-2');
  await dg.locator('[data-graph=room]').selectOption('room-4');
  await dg.getByRole('button',{name:'Delete room',exact:true}).click();
  await dg.getByRole('button',{name:'Keep room'}).click();
  assert.ok(await dg.locator('[data-layout-id="room-4"]').count()>0);
  await dg.locator('[data-graph=room]').selectOption('room-1');
  await dg.getByRole('button',{name:'Delete room',exact:true}).click();
  await dg.getByText(/1 stair connections/).waitFor();
  await dg.getByRole('button',{name:'Confirm delete'}).click();
  assert.equal(await dg.locator('[data-layout-id="room-1"]').count(),0);
  assert.equal(await dg.locator('[data-act=layout-graph-remove-stair]').count(),0);
  await dg.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.ok(await page.evaluate(()=>window.raw.views[0].cards[0].layout.rooms.some(r=>r.id==='room-4')));
  assert.equal(await page.evaluate(()=>window.raw.views[0].cards[0].layout.stairs.length),1);
  await c.locator('[data-act=map-stair][data-value=floor-1]').click();
  assert.equal(await c.locator('[data-map-level]').inputValue(),'floor-1');
  await c.getByRole('button',{name:'3D',exact:true}).click();
  await c.locator('[data-map-level]').selectOption('all');
  assert.equal(await c.locator('[data-map-canvas]').count(),3);
  await c.getByRole('button',{name:'Exploded',exact:true}).click();
  assert.equal(await c.locator('[data-map-stack]').count(),1);
  assert.equal(await c.locator('[data-map-canvas]').count(),1); // detached building remains separate
  assert.equal(await c.locator('[data-map-canvas]').getAttribute('data-map-canvas'),'floor-3');
  await c.getByRole('button',{name:'↻ Rotate'}).click();
  await c.getByRole('button',{name:'Walls',exact:true}).click();
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/exploded-'+width+'.png',fullPage:true});
  await c.locator('[data-act=map-stair][data-value=floor-2]').click();
  assert.equal(await c.locator('[data-map-stack]').count(),0);
  assert.equal(await c.locator('[data-map-level]').inputValue(),'floor-2');
  await c.locator('[data-map-level]').selectOption('all');
  await c.getByRole('button',{name:'Exploded',exact:true}).click();
  assert.equal(await c.locator('[data-map-canvas]').count(),3);
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/layout-'+width+'.png',fullPage:true});
  // A custom room has its own separately configurable light list.
  await c.locator('.cog[data-value="room-1"]').click();
  await dg.locator('select[data-config-zone="room-1"]').selectOption('light.bedside');
  await dg.getByRole('button',{name:'Save configuration'}).click();
  await dg.waitFor({state:'hidden'});
  await c.getByText('Configuration saved to Home Assistant.').waitFor();
  assert.equal(await page.evaluate(()=>window.raw.views[0].cards[0].lights['room-1']),'light.bedside');
  await c.getByRole('button',{name:'Done',exact:true}).click();
  // Sensors and mapped controls remain live, without automatic service calls.
  await c.locator('[data-map-level]').selectOption('floor-1');
  await c.getByRole('button',{name:'2D',exact:true}).click();
  assert.equal(await c.locator('[data-map-sensor="sensor.temp"]').innerText(),'21 °C');
  assert.equal(await c.locator('[data-map-sensor="binary_sensor.window"]').innerText(),'Closed');
  const sensorMap=c.locator('[data-map-canvas="floor-1"]');
  await page.waitForFunction(()=>document.querySelector('nexus-dashboard').shadowRoot.querySelector('[data-map-canvas]').width>300);
  async function tapStat(canvas,id){
    await canvas.scrollIntoViewIfNeeded();
    await page.waitForFunction(id=>[...document.querySelector('nexus-dashboard').shadowRoot.querySelectorAll('canvas')].some(el=>el._mapHits?.some(p=>p.id===id)),id);
    const point=await canvas.evaluate((el,id)=>{const p=el._mapHits.find(p=>p.id===id),b=el.getBoundingClientRect();return {x:b.left+p.x,y:b.top+p.y}},id);await page.mouse.click(point.x,point.y);
    await c.getByRole('dialog',{name:'Device status'}).waitFor();
  }
  await tapStat(sensorMap,'sensor.temp');
  const stats=c.getByRole('dialog',{name:'Device status'});
  await stats.getByText('21 °C',{exact:true}).waitFor();
  await stats.getByRole('button',{name:'Close',exact:true}).click();
  await tapStat(sensorMap,'motion-hub');
  await stats.getByText('89 %',{exact:true}).waitFor();
  await stats.getByText('52 %',{exact:true}).waitFor();
  await page.evaluate(()=>{window.mock.states['sensor.battery'].state='88';document.querySelector('nexus-dashboard').hass={...window.mock}});
  await stats.getByText('88 %',{exact:true}).waitFor();
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/whole-device-'+width+'.png'});
  // Per-device display preferences are a guarded storage edit, never an HA sensor service call.
  const writesBefore=await page.evaluate(()=>window.writes.length);
  const settings=c.getByRole('dialog',{name:'Configure device sensors'});
  await stats.getByRole('button',{name:'Configure sensors'}).click();
  await settings.getByRole('checkbox',{name:'Show Battery',exact:true}).uncheck();
  await settings.getByRole('button',{name:'Cancel',exact:true}).click();
  await stats.getByText('88 %',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.writes.length),writesBefore);
  await stats.getByRole('button',{name:'Configure sensors'}).click();
  await settings.getByRole('checkbox',{name:'Show Battery',exact:true}).uncheck();
  await settings.getByRole('checkbox',{name:'Show Motion sensor',exact:true}).uncheck();
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/sensor-visibility-'+width+'.png'});
  await settings.getByRole('button',{name:'Save configuration'}).click();
  await stats.getByText('2 sensor(s) hidden',{exact:true}).waitFor();
  assert.equal(await stats.getByText('88 %',{exact:true}).count(),0);
  assert.equal(await stats.locator('[data-reading-id="binary_sensor.motion"]').count(),0);
  assert.equal(await stats.getByText('52 %',{exact:true}).count(),1);
  assert.deepEqual(await page.evaluate(()=>window.raw.views[0].cards[0].layout.hardware_markers[0].hidden_sensors),['binary_sensor.motion','sensor.battery']);
  assert.equal(await c.locator('[data-map-sensor="binary_sensor.motion"]').innerText(),'Clear');
  assert.equal(await page.evaluate(()=>window.deviceCalls.length),0);
  await stats.getByRole('button',{name:'Close',exact:true}).click();
  // Recreate from persisted configuration; the choice survives reload.
  await page.evaluate(()=>{const old=document.querySelector('nexus-dashboard'),fresh=document.createElement('nexus-dashboard');old.replaceWith(fresh);fresh.setConfig(window.raw.views[0].cards[0]);fresh.hass=window.mock});
  await c.locator('[data-map-level]').selectOption('floor-1');
  await c.getByRole('button',{name:'2D',exact:true}).click();
  await c.locator('[data-act=map-inspect][data-value="motion-hub"]').click();
  await stats.getByText('2 sensor(s) hidden',{exact:true}).waitFor();
  assert.equal(await stats.getByText('88 %',{exact:true}).count(),0);
  await stats.getByRole('button',{name:'Configure sensors'}).click();
  await settings.getByRole('checkbox',{name:'Show Battery',exact:true}).check();
  await settings.getByRole('button',{name:'Save configuration'}).click();
  await stats.getByText('88 %',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.raw.views[0].cards[0].layout.hardware_markers[0].hidden_sensors),['binary_sensor.motion']);
  assert.equal(await page.evaluate(()=>window.deviceCalls.length),0);
  // Switch visibility is independent of the switch state and the sensor preferences.
  await stats.getByText('Status LED',{exact:true}).first().waitFor();
  assert.equal(await stats.locator('[data-act=inspect-switch][data-value="switch.status_led"]').count(),1);
  const switchWrites=await page.evaluate(()=>window.writes.length);
  await stats.getByRole('button',{name:'Configure sensors'}).click();
  await settings.getByRole('checkbox',{name:'Show Status LED',exact:true}).uncheck();
  await settings.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal(await stats.locator('[data-act=inspect-switch][data-value="switch.status_led"]').count(),1);
  assert.equal(await page.evaluate(()=>window.writes.length),switchWrites);
  await stats.getByRole('button',{name:'Configure sensors'}).click();
  await settings.getByRole('checkbox',{name:'Show Status LED',exact:true}).uncheck();
  await settings.getByRole('button',{name:'Save configuration'}).click();
  await stats.getByText(/1 switch\(es\) hidden/).waitFor();
  assert.equal(await stats.locator('[data-reading-id="switch.status_led"]').count(),0);
  assert.equal(await stats.locator('[data-act=inspect-switch][data-value="switch.status_led"]').count(),0);
  assert.equal(await c.locator('[data-act=map-control][data-value="switch.status_led"]').count(),0);
  assert.equal(await page.evaluate(()=>window.mock.states['switch.status_led'].state),'on');
  assert.deepEqual(await page.evaluate(()=>window.raw.views[0].cards[0].layout.hardware_markers[0].hidden_switches),['switch.status_led']);
  await stats.getByRole('button',{name:'Close',exact:true}).click();
  await page.evaluate(()=>{const old=document.querySelector('nexus-dashboard'),fresh=document.createElement('nexus-dashboard');old.replaceWith(fresh);fresh.setConfig(window.raw.views[0].cards[0]);fresh.hass=window.mock});
  await c.locator('[data-map-level]').selectOption('floor-1');
  await c.getByRole('button',{name:'2D',exact:true}).click();
  await c.locator('[data-act=map-inspect][data-value="motion-hub"]').click();
  await stats.getByText(/1 switch\(es\) hidden/).waitFor();
  assert.equal(await stats.locator('[data-reading-id="switch.status_led"]').count(),0);
  await stats.getByRole('button',{name:'Configure sensors'}).click();
  assert.equal(await settings.getByRole('checkbox',{name:'Show Status LED',exact:true}).isChecked(),false);
  await settings.getByRole('checkbox',{name:'Show Status LED',exact:true}).check();
  await settings.getByRole('button',{name:'Save configuration'}).click();
  await stats.locator('[data-act=inspect-switch][data-value="switch.status_led"]').first().waitFor();
  assert.equal(await page.evaluate(()=>!!window.raw.views[0].cards[0].layout.hardware_markers[0].hidden_switches),false);
  await stats.getByRole('button',{name:'Configure sensors'}).click();
  await settings.locator('[data-hide-power="switch.status_led"]').check();
  await settings.getByRole('button',{name:'Save configuration'}).click();
  await stats.getByText('Power protected',{exact:true}).waitFor();
  assert.equal(await stats.locator('[data-act=inspect-switch][data-value="switch.status_led"]').count(),0);
  assert.deepEqual(await page.evaluate(()=>window.raw.views[0].cards[0].power_hidden),['switch.status_led']);
  await stats.getByRole('button',{name:'Configure sensors'}).click();
  await settings.locator('[data-hide-power="switch.status_led"]').uncheck();
  await settings.getByRole('button',{name:'Save configuration'}).click();
  await stats.locator('[data-act=inspect-switch][data-value="switch.status_led"]').waitFor();

  assert.equal(await page.evaluate(()=>window.deviceCalls.length),0);

  await stats.getByRole('button',{name:'Close',exact:true}).click();
  await c.locator('[data-act=map-light][data-value="light.desk"]').click();
  assert.equal(await c.locator('.live-controls [data-selected-entity]').getAttribute('data-selected-entity'),'light.desk');
  assert.equal(await c.getByRole('button',{name:'Turn on',exact:true}).isDisabled(),false);
  const closed=await sensorMap.evaluate(el=>el.toDataURL());
  await page.evaluate(()=>{window.mock.states['binary_sensor.window'].state='on';window.mock.states['binary_sensor.motion'].state='on';document.querySelector('nexus-dashboard').hass={...window.mock}});
  assert.equal(await c.locator('[data-map-sensor="binary_sensor.window"]').innerText(),'Open');
  assert.equal(await c.locator('[data-map-sensor="binary_sensor.motion"]').innerText(),'Detected');
  assert.notEqual(await sensorMap.evaluate(el=>el.toDataURL()),closed);
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/window-sensors-'+width+'.png',fullPage:true});
  await page.evaluate(()=>{window.mock.states['binary_sensor.window'].state='unavailable';document.querySelector('nexus-dashboard').hass={...window.mock}});
  assert.equal(await c.locator('[data-map-sensor="binary_sensor.window"]').innerText(),'Unavailable');
  assert.equal(await c.locator('.cog').count(),1);
  assert.equal(await page.evaluate(()=>window.deviceCalls.length),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  // Recreate the card from persisted server config; no browser-local override.
  await page.evaluate(()=>{
   const old=document.querySelector('nexus-dashboard'),fresh=document.createElement('nexus-dashboard');old.replaceWith(fresh);fresh.setConfig(window.raw.views[0].cards[0]);fresh.hass=window.mock;
  });
  assert.equal(await c.getByText('Home Assistant connected',{exact:true}).count(),1);
  assert.equal(await c.locator('[data-act=live-device][data-value="light.desk"]').innerText().then(t=>t.includes('Desk WLED')),true);
  await c.locator('[data-map-level]').selectOption('floor-1');
  await c.getByRole('button',{name:'2D',exact:true}).click();
  assert.equal(await c.locator('[data-map-device="light.desk"]').innerText(),'On · 50%');
  const map=c.locator('[data-map-canvas="floor-1"]');
  await page.waitForFunction(()=>document.querySelector('nexus-dashboard').shadowRoot.querySelector('[data-map-canvas]').width>300);
  async function clickMarker(canvas,id){
   await canvas.scrollIntoViewIfNeeded();
   await page.waitForFunction(id=>[...document.querySelector('nexus-dashboard').shadowRoot.querySelectorAll('canvas')].some(el=>el._mapHits?.some(p=>p.id===id)),id);
   const point=await canvas.evaluate((el,id)=>{const p=el._mapHits.find(p=>p.id===id),b=el.getBoundingClientRect();return {x:b.left+p.x,y:b.top+p.y}},id);
   await page.mouse.click(point.x,point.y);
   assert.equal(await c.locator('.live-controls [data-selected-entity]').getAttribute('data-selected-entity'),id);
  }
  await clickMarker(map,'light.bedside');
  assert.equal(await c.locator('[data-act=map-light][data-value="light.bedside"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.evaluate(()=>window.deviceCalls.length),0);
  await c.locator('[data-act=map-light][data-value="light.desk"]').click();
  assert.equal(await c.locator('.live-controls [data-selected-entity]').getAttribute('data-selected-entity'),'light.desk');
  // Selection cancels a queued adjustment on the old light, without sending it.
  await page.evaluate(()=>{
    const card=document.querySelector('nexus-dashboard'),el=card.shadowRoot.querySelector('#live-brightness');
    el.value='74';el.dispatchEvent(new Event('change',{bubbles:true,composed:true}));
    card.shadowRoot.querySelector('[data-act=map-light][data-value="light.bedside"]').click();
  });
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(()=>window.deviceCalls.length),0);
  assert.equal(await c.locator('.live-controls [data-selected-entity]').getAttribute('data-selected-entity'),'light.bedside');
  await c.getByRole('button',{name:'3D',exact:true}).click();
  await c.getByRole('button',{name:'↻ Rotate'}).click();
  await clickMarker(map,'light.desk');
  await c.locator('[data-map-level]').selectOption('all');
  await c.getByRole('button',{name:'Exploded',exact:true}).click();
  await clickMarker(c.locator('[data-map-stack]'),'light.bedside');
  await c.locator('[data-map-level]').selectOption('floor-1');
  await c.getByRole('button',{name:'2D',exact:true}).click();
  await c.locator('[data-act=map-light][data-value="light.desk"]').click();
  await page.waitForFunction(()=>document.querySelector('nexus-dashboard').shadowRoot.querySelector('[data-map-canvas]')._mapHits?.length>0);
  const before=await map.evaluate(el=>el.toDataURL());
  await page.evaluate(()=>{window.mock.states['light.desk']={...window.mock.states['light.desk'],state:'off'};document.querySelector('nexus-dashboard').hass={...window.mock}});
  assert.equal(await c.locator('[data-map-device="light.desk"]').innerText(),'Off');
  assert.notEqual(await map.evaluate(el=>el.toDataURL()),before);
  assert.equal(await page.evaluate(()=>window.deviceCalls.length),0);
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/live-plan-'+width+'.png',fullPage:true});
  // Both live light and mapped device controls are automatically available.
  await c.locator('[data-act=map-control][data-value="switch.plug"]').click();
  const devices=c.locator('.device-panel');
  assert.equal(await devices.getByText('12.3 W',{exact:true}).count(),1);
  assert.equal(await devices.getByRole('button',{name:'Switch on'}).isDisabled(),false);
  await page.evaluate(()=>{
    const card=document.querySelector('nexus-dashboard'),el=card.shadowRoot.querySelector('#live-brightness');
    el.value='71';el.dispatchEvent(new Event('change',{bubbles:true,composed:true}));
    card.shadowRoot.querySelector('[data-act=edit-mode]').click();
  });
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(()=>window.deviceCalls.length),0);
  assert.equal(await devices.getByRole('button',{name:'Switch on'}).isDisabled(),true);
  await c.getByRole('button',{name:'Done',exact:true}).click();
  assert.equal(await devices.getByRole('button',{name:'Switch on'}).isDisabled(),false);
  await c.locator('[data-map-level]').selectOption('floor-1');
  await c.getByRole('button',{name:'2D',exact:true}).click();
  // Tap the physical marker; selection is not an action.
  await map.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('nexus-dashboard').shadowRoot.querySelector('[data-map-canvas]')._mapHits?.some(p=>p.id==='switch.plug'));
  const pin=await map.evaluate(el=>{const p=el._mapHits.find(p=>p.id==='switch.plug'),b=el.getBoundingClientRect();return {x:b.left+p.x,y:b.top+p.y}});
  await page.mouse.click(pin.x,pin.y);
  await stats.getByRole('button',{name:'Switch on',exact:true}).click();
  await page.waitForFunction(()=>window.deviceCalls.length===1&&!document.querySelector('nexus-dashboard').pending);
  await stats.getByRole('button',{name:'Close',exact:true}).click();
  await page.evaluate(()=>window.deviceCalls=[]);
  await c.locator('[data-act=map-control][data-value="switch.plug"]').click();
  assert.equal(await devices.locator('[data-selected-entity]').getAttribute('data-selected-entity'),'switch.plug');
  assert.equal(await page.evaluate(()=>window.deviceCalls.length),0);
  await devices.getByRole('button',{name:'Switch on'}).click();
  await page.waitForFunction(()=>window.deviceCalls.length===1&&!document.querySelector('nexus-dashboard').pending);
  assert.deepEqual(await page.evaluate(()=>window.deviceCalls[0]),['switch','turn_on',{},{entity_id:'switch.plug'}]);
  await page.evaluate(()=>{window.mock.states['switch.plug'].state='on';window.mock.states['sensor.power'].state='28';document.querySelector('nexus-dashboard').hass={...window.mock}});
  assert.equal(await devices.getByText('28 W',{exact:true}).count(),1);
  await c.locator('[data-act=map-control][data-value="climate.heat"]').click();
  const climatePopup=stats.locator('[data-inspect-device="climate.heat"]');
  assert.equal(await climatePopup.getByText('19.5 °C',{exact:true}).count(),1);
  assert.equal(await climatePopup.getByText('20 °C',{exact:true}).count(),1);
  assert.equal(await climatePopup.locator('[data-target-deck]').getAttribute('data-thermal-mode'),'heat');
  const centring=await climatePopup.locator('[data-target-deck]').evaluate(el=>{const a=el.getBoundingClientRect(),d=el.querySelector('.setpoint-dial').getBoundingClientRect(),step=el.querySelector('.target-step').getBoundingClientRect();return {offset:(d.left+d.width/2)-(a.left+a.width/2),deckWidth:a.width,stepWidth:step.width,dialWidth:d.width,columns:getComputedStyle(el).gridTemplateColumns,stepColumns:getComputedStyle(el.querySelector('.target-step')).gridTemplateColumns}});assert.ok(Math.abs(centring.offset)<2,JSON.stringify(centring));
  await page.evaluate(()=>{window.mock.states['climate.heat'].state='cool';window.mock.states['climate.heat'].attributes.hvac_modes=['off','heat','cool','dry','fan_only'];document.querySelector('nexus-dashboard').hass={...window.mock}});
  assert.equal(await climatePopup.locator('[data-target-deck]').getAttribute('data-thermal-mode'),'cool');
  await page.evaluate(()=>{window.mock.states['climate.heat'].state='heat';document.querySelector('nexus-dashboard').hass={...window.mock}});

  await climatePopup.getByRole('button',{name:'Target temperature increase'}).click();
  await page.waitForFunction(()=>window.deviceCalls.length===2&&!document.querySelector('nexus-dashboard').pending);
  assert.deepEqual(await page.evaluate(()=>window.deviceCalls[1]),['climate','set_temperature',{temperature:20.5},{entity_id:'climate.heat'}]);
  await page.evaluate(()=>{window.mock.states['climate.heat'].attributes.temperature=20.5;document.querySelector('nexus-dashboard').hass={...window.mock}});
  assert.equal(await climatePopup.getByText('20.5 °C',{exact:true}).count(),1);
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/switch-heating-'+width+'.png',fullPage:true});
  await climatePopup.getByRole('group',{name:'HVAC mode'}).getByRole('button',{name:'off',exact:true}).click();
  await page.waitForFunction(()=>window.deviceCalls.length===3&&!document.querySelector('nexus-dashboard').pending);
  assert.deepEqual(await page.evaluate(()=>window.deviceCalls[2]),['climate','set_hvac_mode',{hvac_mode:'off'},{entity_id:'climate.heat'}]);
  await page.evaluate(()=>{document.querySelector('nexus-dashboard').hass={...window.mock,connected:false}});
  assert.equal(await climatePopup.getByRole('group',{name:'HVAC mode'}).getByRole('button',{name:'off',exact:true}).isDisabled(),true);
  assert.equal(await c.getByText('Home Assistant offline',{exact:true}).count(),1);
  assert.equal(await page.evaluate(()=>window.deviceCalls.length),3);
  // Shared cosmetic overrides: cancel, save, reload and reset without service calls.
  await page.evaluate(()=>{document.querySelector('nexus-dashboard').hass=window.mock});
  if(await stats.isVisible())await stats.getByRole('button',{name:'Close',exact:true}).click();
  await c.getByRole('button',{name:'Arrange mobile'}).click();
  const settingsCentre=c.getByRole('dialog',{name:'Dashboard settings'});
  await settingsCentre.getByRole('button',{name:'Device names & icons'}).click();
  const appearance=c.getByRole('dialog',{name:'Device names & icons'});
  await appearance.locator('[data-appearance-device]').selectOption('switch.plug');
  await appearance.locator('[data-appearance-name]').fill('Workshop server');
  await appearance.getByRole('button',{name:'Server',exact:true}).click();
  await appearance.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.raw.views[0].cards[0].device_appearance),undefined);
  await c.getByRole('button',{name:'Arrange mobile'}).click();
  await settingsCentre.getByRole('button',{name:'Device names & icons'}).click();
  await appearance.locator('[data-appearance-device]').selectOption('switch.plug');
  await appearance.locator('[data-appearance-name]').fill('Workshop server');
  await appearance.getByRole('button',{name:'Server',exact:true}).click();
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+'/device-appearance-'+width+'.png'});
  await appearance.getByRole('button',{name:'Save configuration'}).click();
  await appearance.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>window.raw.views[0].cards[0].device_appearance),{'switch.plug':{name:'Workshop server',icon:'server'}});
  await c.getByRole('button',{name:'Done',exact:true}).click();
  await c.locator('.nav button[data-value=energy]').click();
  await c.locator('[data-device-id]').selectOption('switch.plug');
  await c.locator('.device-controls h3').filter({hasText:'Workshop server'}).waitFor();
  assert.equal(await c.locator('.device-controls .map-icon').getAttribute('title'),'Server');
  assert.equal(await page.evaluate(()=>window.deviceCalls.length),3);
  await page.evaluate(()=>{const old=document.querySelector('nexus-dashboard'),fresh=document.createElement('nexus-dashboard');old.replaceWith(fresh);fresh.setConfig(window.raw.views[0].cards[0]);fresh.hass=window.mock});
  await c.locator('.nav button[data-value=energy]').click();
  await c.locator('[data-device-id]').selectOption('switch.plug');
  await c.locator('.device-controls h3').filter({hasText:'Workshop server'}).waitFor();
  await c.getByRole('button',{name:'Arrange mobile'}).click();
  await settingsCentre.getByRole('button',{name:'Device names & icons'}).click();
  await appearance.locator('[data-appearance-device]').selectOption('switch.plug');
  await appearance.getByRole('button',{name:'Reset this device'}).click();
  await appearance.getByRole('button',{name:'Save configuration'}).click();
  await appearance.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>window.raw.views[0].cards[0].device_appearance),{});
  await c.getByRole('button',{name:'Done',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.deviceCalls.length),3);
  // Direct device appearance and power-link shortcuts; a sensor without device class is accepted by watts.
  await c.locator('.device-controls').getByRole('button',{name:'Edit device name and icon'}).click();
  await appearance.locator('[data-appearance-device]').waitFor();
  assert.equal(await appearance.locator('[data-appearance-device]').evaluate(el=>el.value),'switch.plug');
  await appearance.getByRole('button',{name:'Cancel',exact:true}).click();
  await c.getByRole('button',{name:'Done',exact:true}).click();
  await page.evaluate(()=>{window.mock.states['sensor.alt_power']={state:'42',attributes:{friendly_name:'Alternate meter',unit_of_measurement:'W'}};window.mock.states['sensor.alt_energy']={state:'2',attributes:{friendly_name:'Energy total',unit_of_measurement:'kWh'}};document.querySelector('nexus-dashboard').hass={...window.mock}});
  await c.locator('.device-controls').getByRole('button',{name:'Change power sensor'}).click();
  const link=c.getByRole('dialog',{name:'Link power sensor'});
  await link.locator('[data-direct-power]').waitFor();
  assert.equal(await link.locator('option[value="sensor.alt_energy"]').count(),0);
  await link.locator('[data-direct-power]').selectOption('sensor.alt_power');
  await link.getByRole('button',{name:'Save configuration'}).click();
  await link.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>window.raw.views[0].cards[0].power_sensor_links),{'switch.plug':'sensor.alt_power'});
  await c.getByRole('button',{name:'Done',exact:true}).click();
  assert.equal(await c.locator('.device-controls').getByText('42 W',{exact:true}).count(),1);
  assert.equal(await page.evaluate(()=>window.deviceCalls.length),3);
  await page.evaluate(()=>{document.querySelector('nexus-dashboard').hass={...window.mock,user:{is_admin:false}}});
  assert.equal(await c.getByRole('button',{name:'Edit dashboard'}).count(),0);
  assert.deepEqual(errors,[]);
  console.log(width+'px: direct editor, cancel, save, reload, stale write protection and no device commands passed');
  await page.close();
 }}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
