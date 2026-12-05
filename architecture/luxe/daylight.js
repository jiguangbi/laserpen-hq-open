// Real 3D exterior courtyard: original geometry, no photographic backdrop or external services.
import * as T from 'three';
import {initEnvironment,mat,setArchitecturalEnvironment} from './kit.js';
import {createSunShadows} from './sun-shadows.js';
import {landscapeTexture,pavingMaterial,courtyardBuilding} from './landscape-surfaces.js';
import {botanicalPlant} from './detail-assets.js';
export function createDaylight(scene,renderer,{compact,hemi,sun,fill,galaxy}){
 scene.environment=initEnvironment(renderer);
 const campus=new T.Group();campus.name='daylight-campus';scene.add(campus);
 const lawnMap=landscapeTexture('grass');lawnMap.repeat.set(20,20);
 const groundMaterial=new T.MeshStandardMaterial({map:lawnMap,bumpMap:lawnMap,bumpScale:.025,roughness:.98});
 const stone=pavingMaterial(39,29);
 const ground=new T.Mesh(new T.PlaneGeometry(340,340),groundMaterial);ground.rotation.x=-Math.PI/2;ground.position.y=-.66;ground.receiveShadow=true;campus.add(ground);
 const pavement=new T.Mesh(new T.BoxGeometry(39,.08,29),stone);pavement.position.y=-.61;pavement.receiveShadow=true;campus.add(pavement);
 const edge=new T.Mesh(new T.BoxGeometry(33,.14,23),mat('stoneWarm'));edge.position.y=-.52;edge.receiveShadow=true;campus.add(edge);
 // Paths and perimeter planting leave the actual two office floor plans untouched.
 for(const [w,d,x,z]of [[120,2.2,0,26],[2.4,110,-30,0],[2.4,110,30,0]]){const path=new T.Mesh(new T.BoxGeometry(w,.025,d),pavingMaterial(w,d));path.position.set(x,-.635,z);path.receiveShadow=true;campus.add(path);}
 for(const [x,z,s]of [[-25,-18,3.8],[-15,-25,3.5],[0,-29,4.1],[16,-26,3.6],[27,-17,4],[32,2,3.8],[-32,1,4],[-26,19,3.7],[26,19,3.4]]){
  const tree=botanicalPlant(campus,x,z,{size:s,kind:'tall',outdoor:true,seed:Math.round((x+50)*17+z)},mat);
  tree.position.y=-.66;tree.name='courtyard-tree-'+campus.children.filter(n=>n.userData.outdoor).length;
  const mulch=new T.Mesh(new T.CircleGeometry(.55,32),mat('soil'));mulch.rotation.x=-Math.PI/2;mulch.position.set(x,-.651,z);mulch.receiveShadow=true;campus.add(mulch);
 }
 // Shared structural materials and instanced facade bays retain depth from side views.
 for(const [x,z,w,d,h]of [[-62,-50,28,15,7],[12,-68,36,15,9],[61,-42,22,32,8]])courtyardBuilding(campus,x,z,w,d,h,scene.environment);
 const sky=new T.Mesh(new T.SphereGeometry(220,32,16),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,uniforms:{top:{value:new T.Color('#83acc7')},horizon:{value:new T.Color('#e5e9dc')}},vertexShader:'varying vec3 vPosition;void main(){vPosition=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'varying vec3 vPosition;uniform vec3 top;uniform vec3 horizon;void main(){float t=smoothstep(0.,130.,vPosition.y);gl_FragColor=vec4(mix(horizon,top,t),1.);}'}));sky.renderOrder=-10;scene.add(sky);
 const shadows=createSunShadows(scene,renderer,sun,compact,campus);
 let previous=null,lastLOD=0;
 const set=(day,post)=>{
  if(previous!==day){previous=day;campus.visible=sky.visible=day;galaxy.hidden=day;scene.background=day?new T.Color('#dce5e2'):null;scene.fog=day?new T.Fog('#c4d5d7',85,210):null;
   hemi.color.set(day?'#e8f3ff':'#a7bdd5');hemi.groundColor.set(day?'#a1947b':'#515d6d');sun.color.set(day?'#fff0d6':'#c9d9ef');fill.color.set(day?'#d4e6f3':'#7194bc');sun.position.set(-12,24,15);renderer.shadowMap.needsUpdate=true;shadows.invalidate();setArchitecturalEnvironment(day);
   document.documentElement.dataset.environment=day?'day':'night';
   for(const name of ['ledWarm','ledCool','ledCyan','lampShade']){const m=mat(name);m.userData.nightIntensity??=m.emissiveIntensity;m.emissiveIntensity=day?m.userData.nightIntensity*(name==='ledWarm'?.52:.16):m.userData.nightIntensity*.65;}
  }
  hemi.intensity=day?.39:.65;sun.intensity=day?3.05:1.1;fill.intensity=day?.26:.35;renderer.toneMappingExposure=day?.88:1.05;
  if(post){post.ao.enabled=true;post.bloom.enabled=!day;post.bloom.strength=.16;}
 };
 return{set,campus,shadows,update(camera,now,dynamic){let changed=false;if(now-lastLOD>120){lastLOD=now;scene.traverseVisible(node=>{if(node.userData.updateLOD)changed=node.userData.updateLOD(camera)||changed;});}shadows.update(now,dynamic,changed);}};
}
// Scene modes live inside existing workspaces, never as an additional permanent toolbar.
export function installEnvironmentChoice(getDay,setDay){
 const attach=dialog=>{if(!['intelligence-panel','department-workspace'].includes(dialog.id)||dialog.dataset.environmentChoice)return;dialog.dataset.environmentChoice='1';
  const update=()=>{if(!dialog.open)return;let button=dialog.querySelector('[data-environment-toggle]');if(!button){button=document.createElement('button');button.type='button';button.dataset.environmentToggle='';button.onclick=()=>{setDay(!getDay());update()};const header=dialog.querySelector('header');(header||dialog).append(button);}button.textContent=getDay()?'切换银河夜景':'切换日光园区';};
  new MutationObserver(update).observe(dialog,{attributes:true,attributeFilter:['open']});update();
 };
 document.querySelectorAll('dialog').forEach(attach);new MutationObserver(records=>{for(const r of records)for(const node of r.addedNodes)if(node.nodeType===1){if(node.tagName==='DIALOG')attach(node);node.querySelectorAll?.('dialog').forEach(attach);}}).observe(document.body,{childList:true});
}
