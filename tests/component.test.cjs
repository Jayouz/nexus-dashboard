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
test('read-only monitor is opt-in and no command or service API is invoked',()=>{const {card,root}=setup();assert.ok(!root.innerHTML.includes('id="live"'));card.setConfig({read_only_entities:['sensor.test']});assert.match(root.innerHTML,/READ ONLY/);let calls=0;card.hass={states:{'sensor.test':{state:'22'}},callService(){calls++}};card.click({target:{closest(){return {dataset:{act:'toggle'}}}}});assert.equal(calls,0);assert.equal(card.s.rooms['Living room'].on,false);card.disconnectedCallback()});

test('map selection never invokes service and rejects invalid, unarmed or pending selections',()=>{
 const {card}=setup();let calls=0;card.setConfig({lights:{Kitchen:['light.a','light.b']}});card.hass={connected:true,states:{'light.a':{state:'on'},'light.b':{state:'off'}},callService(){calls++}};
 card.selectMapLight('Kitchen','light.b');assert.equal(card.armed,false);card.setMode(true);
 card.selectMapLight('Kitchen','light.b');assert.equal(card.targetId(),'light.b');assert.equal(calls,0);
 card.selectMapLight('Kitchen','light.other');assert.equal(card.targetId(),'light.b');
 card.pending=true;card.selectMapLight('Kitchen','light.a');assert.equal(card.targetId(),'light.b');assert.equal(calls,0);
 card.disconnectedCallback();
});
