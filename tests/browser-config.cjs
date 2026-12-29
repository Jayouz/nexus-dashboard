/* Browser integration tests with a mocked HA storage and actions API. Never contacts a real HA server. */
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 try{for(const [width,height] of [[1440,1000],[390,844]]){
  const page=await browser.newPage({viewport:{width,height}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://nexus.test/**',route=>route.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(__dirname,'../demo/index.html'),'utf8')}));
  await page.goto('https://nexus.test/nexus-test/bridge');
  await page.evaluate(()=>{
   window.raw={title:'NEXUS Test',views:[{title:'Command Bridge',path:'bridge',type:'panel',cards:[{type:'custom:nexus-dashboard',lights:{Kitchen:'light.kitchen'},other:'preserve'}]}]};
   window.writes=[];window.deviceCalls=[];window.mock={connected:true,user:{is_admin:true},states:{'light.desk':{state:'on',attributes:{friendly_name:'Desk WLED',supported_color_modes:['rgbw'],brightness:128}},'light.kitchen':{state:'off',attributes:{friendly_name:'Kitchen lamp',supported_color_modes:['onoff']}},'light.bedside':{state:'off',attributes:{friendly_name:'Bedside',supported_color_modes:['color_temp']}},'sensor.temp':{state:'21',attributes:{friendly_name:'Temperature',unit_of_measurement:'°C'}}},async callService(...a){window.deviceCalls.push(a)},async callWS(m){
    if(m.type==='lovelace/dashboards/list')return [{url_path:'nexus-test',mode:'storage'}];
    if(m.type==='lovelace/config')return structuredClone(window.raw);
    if(m.type==='lovelace/config/save'){window.writes.push(structuredClone(m));window.raw=structuredClone(m.config);return null}
    throw Error('Unexpected API call');
   }};
   const card=document.querySelector('nexus-dashboard');card.setConfig(window.raw.views[0].cards[0]);card.hass=window.mock;
  });
  const c=page.locator('nexus-dashboard');
  assert.equal(await c.locator('.cog').count(),0);
  await c.getByRole('button',{name:'Enable live lighting'}).click();
  await c.getByRole('button',{name:'Edit dashboard'}).click();
  assert.equal(await c.getByText('Edit mode',{exact:true}).count(),1);
  assert.equal(await c.getByRole('button',{name:'Turn on',exact:true}).count(),0);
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
  await c.getByRole('button',{name:'Edit layout',exact:true}).click();
  await dg.locator('[data-layout-id="Kitchen"][data-layout-key="name"]').fill('Renamed kitchen');
  assert.equal(await dg.locator('[data-act=layout-remove-room][data-value=Kitchen]').isDisabled(),true);
  await dg.getByRole('button',{name:'Add floor / building'}).click();
  await dg.locator('[data-layout-id="floor-2"][data-layout-key="name"]').fill('Upper floor');
  await dg.locator('[data-act=layout-add-room][data-value="floor-2"]').click();
  await dg.locator('[data-layout-id="room-1"][data-layout-key="name"]').fill('Studio');
  await dg.getByRole('button',{name:'Add floor / building'}).click();
  await dg.locator('[data-layout-id="floor-3"][data-layout-key="name"]').fill('Detached annex');
  await dg.locator('[data-layout-id="floor-3"][data-layout-key="kind"]').selectOption('building');
  await dg.locator('[data-act=layout-add-room][data-value="floor-3"]').click();
  await dg.locator('[data-layout-id="room-2"][data-layout-key="name"]').fill('Hobby room');
  await dg.getByRole('button',{name:'Save configuration'}).click();
  await dg.waitFor({state:'hidden'});
  await c.getByText('Configuration saved to Home Assistant.').waitFor();
  assert.equal(await page.evaluate(()=>window.raw.views[0].cards[0].layout.levels.length),3);
  assert.equal(await page.evaluate(()=>window.raw.views[0].cards[0].lights.Kitchen),'light.kitchen');
  // Filter the floor plan and toggle the projection on both screen sizes.
  await c.locator('.nav [data-act=page][data-value=habitat]').click();
  await c.getByRole('button',{name:'2D',exact:true}).click();
  await c.locator('[data-map-level]').selectOption('all');
  assert.equal(await c.locator('[data-map-canvas]').count(),3);
  await c.locator('[data-map-level]').selectOption('floor-2');
  assert.equal(await c.locator('[data-map-canvas]').count(),1);
  assert.equal(await c.locator('[data-map-canvas]').getAttribute('data-map-canvas'),'floor-2');
  await c.getByRole('button',{name:'3D',exact:true}).click();
  await c.locator('[data-map-level]').selectOption('all');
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
  assert.equal(await c.locator('.cog').count(),0);
  assert.equal(await page.evaluate(()=>window.deviceCalls.length),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  // Recreate the card from persisted server config; no browser-local override.
  await page.evaluate(()=>{
   const old=document.querySelector('nexus-dashboard'),fresh=document.createElement('nexus-dashboard');old.replaceWith(fresh);fresh.setConfig(window.raw.views[0].cards[0]);fresh.hass=window.mock;
  });
  assert.equal(await c.getByText('Demo mode',{exact:true}).count(),1);
  await c.getByRole('button',{name:'Enable live lighting'}).click();
  assert.equal(await c.locator('[data-act=live-device][data-value="light.desk"]').innerText().then(t=>t.includes('Desk WLED')),true);
  await page.evaluate(()=>{document.querySelector('nexus-dashboard').hass={...window.mock,user:{is_admin:false}}});
  assert.equal(await c.getByRole('button',{name:'Edit dashboard'}).count(),0);
  assert.deepEqual(errors,[]);
  console.log(width+'px: direct editor, cancel, save, reload, stale write protection and no device commands passed');
  await page.close();
 }}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
