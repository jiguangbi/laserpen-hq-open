import {createDepartmentFocus} from './intelligence/department-focus.js';
import {layoutFloor} from './architecture/luxe/layout.js';
import {content as terminalContent} from './intelligence/display-content.js';
import {screenState,subscribeScreenState} from './intelligence/screen-state.js';
import {openNewsTV} from './intelligence/news-tv.js';
import {hoverIntelWall} from './architecture/luxe/intel-wall.js';
import {terminalFront,intelWallMesh} from './architecture/luxe/kit.js';
import {fitPerspective,overviewPose} from './intelligence/perspective-view.js';
import {updateCameraLift} from './intelligence/camera-motion.js';
import {mountGalaxy} from './intelligence/galaxy.js';
import {createDaylight,installEnvironmentChoice} from './architecture/luxe/daylight.js';
import {canWalk,isOwnChair,PERSON_RADIUS,walkStep} from './architecture/people/movement.js';
import {createRoomClicks,showDepartmentWorkspace} from './intelligence/space.js';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {UI} from './architecture/ui-zh.js';
import {executivePlan,buildExecutive} from './architecture/executive.js';
import {initialBuilding} from './architecture/config.js';
import {buildLuxeFloor} from './architecture/luxe/floor.js';
import {initEditor,openEditor,closeEditor,editorOpen,editorFloor,newFloorDialog,startNewRoom,moveRoomBy} from './architecture/luxe/editor.js';
import {floorShell,polygonFloor,polygonWalls} from './architecture/components.js';
import {createCharacter} from './architecture/people/characters.js';
import {findPath,gridFor,insideObstacle} from './architecture/people/nav.js';
import * as T from 'three';
import {OrbitControls} from './vendor/OrbitControls.js';
import {EffectComposer} from './vendor/jsm/postprocessing/EffectComposer.js';
import {RenderPass} from './vendor/jsm/postprocessing/RenderPass.js';
import {GTAOPass} from './vendor/jsm/postprocessing/GTAOPass.js';
import {UnrealBloomPass} from './vendor/jsm/postprocessing/UnrealBloomPass.js';
import {OutputPass} from './vendor/jsm/postprocessing/OutputPass.js';
const canvas=document.querySelector('#office'),scene=new T.Scene();scene.background=null;
const galaxy=mountGalaxy(document.querySelector('.scene'),matchMedia('(pointer:coarse), (max-width:700px)').matches);
const compact=matchMedia('(pointer:coarse), (max-width:700px)').matches;
const reducedMotion=matchMedia('(prefers-reduced-motion:reduce)');
let renderer;
try{
 renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:compact?'low-power':'default'});
}catch(error){
 const message=document.querySelector('#scene-fallback');
 message.hidden=false;
 message.append('此设备无法初始化 WebGL。', Object.assign(document.createElement('button'),{textContent:'打开情报工作区',onclick:()=>window.intelligenceUI?.open()}));
 throw error;
}
const maxPixelRatio=Math.max(1,Math.min(devicePixelRatio,2));
const minPixelRatio=Math.min(maxPixelRatio,1.5);
let renderRatio=maxPixelRatio,fastSamples=0,slowSamples=0;
renderer.setPixelRatio(maxPixelRatio);
renderer.shadowMap.enabled=true;
// The fitted landscape shadow scheduler refreshes animated poses and light/LOD changes.
renderer.shadowMap.autoUpdate=false;
renderer.shadowMap.needsUpdate=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.25;
const camera=new T.PerspectiveCamera(40,1,.1,500);camera.position.set(23,24,27);
const controls=new OrbitControls(camera,canvas);controls.target.set(0,0,0);controls.enableDamping=true;controls.minDistance=2;controls.maxDistance=250;controls.maxPolarAngle=Math.PI*.46;controls.minPolarAngle=.25;
const hemi=new T.HemisphereLight(0xc8e2ff,0x465164,2);scene.add(hemi);const sun=new T.DirectionalLight(0xffe8c7,4);sun.position.set(-8,18,10);sun.castShadow=true;sun.shadow.mapSize.set(compact?1024:2048,compact?1024:2048);Object.assign(sun.shadow.camera,{left:-15,right:15,top:15,bottom:-15,near:1,far:80});sun.shadow.normalBias=.035;sun.shadow.bias=-.0002;sun.shadow.radius=4;scene.add(sun);const fill=new T.DirectionalLight(0x78b8e9,1.5);fill.position.set(12,8,-12);scene.add(fill);
const daylight=createDaylight(scene,renderer,{compact,hemi,sun,fill,galaxy:document.querySelector('.hq-galaxy')});
// Post-processing (offline, bundled addons): MSAA render -> GTAO ambient occlusion -> soft bloom for light strips/screens -> tone mapping.
let post=null;
function initPost(){if(compact||post)return post;try{const rt=new T.WebGLRenderTarget(2,2,{type:T.HalfFloatType,samples:4});const composer=new EffectComposer(renderer,rt);composer.addPass(new RenderPass(scene,camera));const ao=new GTAOPass(scene,camera,2,2);ao.updateGtaoMaterial({radius:.6,distanceExponent:1.4,thickness:1.2,scale:1.1,samples:12});ao.updatePdMaterial({lumaPhi:10,depthPhi:2,normalPhi:3,radius:6,rings:2,samples:12});ao.blendIntensity=.96;composer.addPass(ao);const bloom=new UnrealBloomPass(new T.Vector2(2,2),.28,.5,1.2);// Keep the existing additive RGB bloom, but preserve scene coverage alpha so the CSS galaxy remains visible.
bloom.blendMaterial.blending=T.CustomBlending;bloom.blendMaterial.blendSrc=T.SrcAlphaFactor;bloom.blendMaterial.blendDst=T.OneFactor;bloom.blendMaterial.blendSrcAlpha=T.ZeroFactor;bloom.blendMaterial.blendDstAlpha=T.OneFactor;
composer.addPass(bloom);composer.addPass(new OutputPass());return {composer,ao,bloom,enabled:true}}catch(e){console.warn('后期处理不可用，使用基础渲染',e);return null}}
window.hqPost=on=>{
 if(on&&!post){
  post=initPost();
  if(post){post.composer.setPixelRatio(renderer.getPixelRatio());post.composer.setSize(canvas.clientWidth,canvas.clientHeight);}
 }
 if(!post)return false;
 post.enabled=on;
 localStorage.setItem('laserpen-post',on?'on':'off');
 return on;
};
const mats=new Map(),geo=new T.BoxGeometry(1,1,1);function material(c){if(!mats.has(c))mats.set(c,new T.MeshStandardMaterial({color:c,roughness:.72,metalness:.12}));return mats.get(c)}
function cube(parent,x,y,z,w,h,d,c){const mesh=new T.Mesh(geo,material(c));mesh.position.set(x,y,z);mesh.scale.set(w,h,d);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh}
let building=new T.Group(),obstacles=[],stations=[];scene.add(building);
function plant(x,z){cube(building,x,.22,z,.48,.44,.48,'#b2b5ac');for(let i=0;i<9;i++)cube(building,x+Math.sin(i*4)*.22,.6+i*.07,z+Math.cos(i*4)*.18,.25,.32,.25,i%2?'#427e67':'#61997a')}
function desk(x,z,dept){obstacles.push({x,z,w:2.35,d:1.4});cube(building,x-.68,.4,z,.38,.8,.72,'#544b41');cube(building,x,.86,z,1.95,.12,.96,'#b29871');for(const dx of [-.7,.7])cube(building,x+dx,.4,z,.06,.8,.65,'#293b4b');const screen=cube(building,x,1.28,z-.27,.85,.53,.07,'#1c2939');cube(building,x,1.28,z-.225,.75,.42,.014,'#478e9a');for(let a=0;a<6;a++)cube(building,x-.31+a*.1,1.28+Math.sin(a+dept)*.11,z-.214,.045,.025,.01,dept===2?'#8ed3ae':'#91b5d4');cube(building,x,1,z-.27,.06,.25,.06,'#536878');cube(building,x,.94,z+.19,.59,.035,.21,'#263848');for(let i=0;i<8;i++)cube(building,x-.24+i*.068,.962,z+.2,.035,.012,.12,'#89969e');cube(building,x+.65,.99,z+.2,.12,.16,.12,'#e1ddd1');const chair=new T.Group();chair.position.set(x,0,z+.95);cube(chair,0,.53,0,.55,.12,.55,'#293d53');cube(chair,0,.88,.25,.57,.66,.12,'#344c64');cube(chair,0,.25,0,.06,.5,.06,'#96a6b3');cube(chair,0,.08,0,.65,.06,.08,'#455a6e');building.add(chair);stations.push({x,z:z+.95,deskZ:z,dept,chair});}
const floorGroups=new Map(),roomGroups=new Map();
const agents=new Map(),pickables=[];const roomTraffic=new Map();const palette=['#69b9ad','#7f9ec8','#7aa6b7','#9991c9','#c08ca4','#d3af6a'];
function character(m,index){const c=createCharacter(m,index),root=c.root;const s=stationFor(m,index);root.position.set(s.x,0,s.z);root.rotation.y=s.facing??Math.PI;s.group.add(root);c.pick.userData.agent=m.id;pickables.push(c.pick);c.play(m.status==='working'?'typing':'sit',0);return {root,char:c,m,station:s,state:'Typing',elapsed:index*.17,route:[],cycle:false,seed:index*1.7,history:[],rest:s.rest||{x:s.x,z:s.z+1.05},floorId:s.floorId,roomId:s.roomId,wait:0}}
// Navigation on a half-unit occupancy grid. All route edges are axis-aligned.
const step=.25;function blocked(x,z){return Math.abs(x)>(obstacles.bounds?.x||9.6)||Math.abs(z)>(obstacles.bounds?.z||7.1)||obstacles.some(o=>Math.abs(x-o.x)<o.w/2&&Math.abs(z-o.z)<o.d/2)}
function path(from,to){const pts=findPath(obstacles,from,to);return pts?pts.map(p=>new T.Vector3(p.x,0,p.z)):[]}
window.hqNav=(floorId)=>{const o=floorGroups.get(floorId)?.userData.obstacles||[];const g=gridFor(o);return {cells:g.w*g.h,blocked:g.blocked.reduce((n,v)=>n+v,0),obstacles:o.map(x=>({...x}))}};window.hqDebugAgents=()=>[...agents.values()].map(a=>{obstacles=floorGroups.get(a.floorId).userData.obstacles;const c=roomGroups.get(a.roomId)?.room.corridor;const r=path(a.station,c||{x:0,z:0});return {id:a.m.id,floor:a.floorId,room:a.roomId,st:[a.station.x,a.station.z],c,len:r.length,bounds:obstacles.bounds}});window.hqAgent=id=>agents.get(id);window.hqInside=(floorId,p,pad)=>insideObstacle(floorGroups.get(floorId)?.userData.obstacles||[],p,pad);
const liveSt=m=>window.intelligenceUI?.overlay(m)?.ui||window.liveStatus?.(m)||m.status;
function state(a,s){a.state=s;a.elapsed=0;a.history.push(s);if(a.history.length>30)a.history.shift()}
function startCycle(a){if(window.intelligenceUI?.isBound(a.m))return;if(a.state==='Walk'||a.state==='Rise')return;a.cycle=true;state(a,'Rise');document.querySelector('#motion').textContent=a.m.name+' · 起身'}
let current=null;function focus(id){const a=agents.get(id);if(!a)return;cameraTransition=null;current=a;selectFloor(a.floorId);cameraTransition=null;const p=a.root.getWorldPosition(new T.Vector3());controls.target.copy(p).add(new T.Vector3(0,.95,0));camera.position.copy(controls.target).add(new T.Vector3(2.6,2.3,2.2).normalize().multiplyScalar(3.5));camera.zoom=1;camera.updateProjectionMatrix()}
window.agentRuntime={apply({id,status,source='demo'}){if(!['demo','external'].includes(source))throw Error('未知状态来源');const a=agents.get(id);if(!a)throw Error('成员不存在');const mapping={running:'Typing',idle:'Rest',waiting:'Rest',paused:'Rest',offline:'Rest',completed:'Rest'};if(!mapping[status])throw Error('不支持的状态');a.runtimeSource=source;a.cycle=false;a.route=[];state(a,mapping[status]);return {id,status,source}}};
window.hq={sync(ms,filter){if([...agents.values()].some(a=>ms.find(m=>m.id===a.m.id)?.dept!==a.station.dept))rebuildFloors();ms.forEach((m,i)=>{if(!agents.has(m.id))agents.set(m.id,character(m,i));agents.get(m.id).m=m});if(filter>=0){const matching=ms.find(m=>m.dept===filter);if(matching){focus(matching.id)}}for(const [id,a]of agents)if(!ms.some(m=>m.id===id)){a.root.removeFromParent();agents.delete(id)}saveBuilding()},focus,zoom(v){const distance=camera.position.distanceTo(controls.target);camera.position.sub(controls.target).normalize().multiplyScalar(T.MathUtils.clamp(distance/v,controls.minDistance,controls.maxDistance)).add(controls.target)},reset(){restoreOverview()},theme(day){dayMode=day;localStorage.setItem('laserpen-environment-v1',day?'day':'night');lightingProfile()}};
let angle=false;document.querySelector('#angle').onclick=()=>{angle=!angle;controls.target.set(0,0,0);camera.position.set(angle?-24:23,22,26);camera.zoom=1;camera.updateProjectionMatrix()};document.querySelector('#portrait').onclick=()=>focus(current?.m.id??[...agents.keys()][0]);document.querySelector('#tour').onclick=()=>{const a=current||[...agents.values()][0];startCycle(a)};
const ray=new T.Raycaster(),pointer=new T.Vector2();
const floorPlane=new T.Plane(new T.Vector3(0,1,0),0);
const intersection=new T.Vector3();
const roomOutline=new T.LineLoop(new T.BufferGeometry(),new T.LineBasicMaterial({color:'#c6dcff',transparent:true,opacity:.85,depthTest:false}));
roomOutline.renderOrder=10;roomOutline.visible=false;scene.add(roomOutline);
let focusedRoom=null, wheelDistance=null,overviewFraming=true;
function roomAt(x,y){
 const rect=canvas.getBoundingClientRect();
 pointer.set((x-rect.left)/rect.width*2-1,-(y-rect.top)/rect.height*2+1);
 camera.updateMatrixWorld();ray.setFromCamera(pointer,camera);
 let closest=null;
 for(const [floorId,g] of floorGroups){
  if(!g.visible)continue;
  floorPlane.constant=-(g.position.y+.15);
  if(!ray.ray.intersectPlane(floorPlane,intersection))continue;
  const f=window.buildingData.floors.find(item=>item.id===floorId);
  if(Math.abs(intersection.x)>f.width/2||Math.abs(intersection.z)>f.depth/2)continue;
  const distance=ray.ray.origin.distanceToSquared(intersection);
  if(closest&&closest.distance<=distance)continue;
  closest={distance,room:f.rooms.find(r=>containsRoom(r,intersection.x,intersection.z))};
 }
 return closest?.room?.id;
}
function containsRoom(r,x,z){
 x-=r.x;z-=r.z;
 if(!r.polygon?.length)return Math.abs(x)<=r.w/2&&Math.abs(z)<=r.d/2;
 let inside=false;
 for(let i=0,j=r.polygon.length-1;i<r.polygon.length;j=i++){
  const [ax,az]=r.polygon[i],[bx,bz]=r.polygon[j];
  if((az>z)!==(bz>z)&&x<(bx-ax)*(z-az)/(bz-az)+ax)inside=!inside;
 }
 return inside;
}
const focusEffect=createDepartmentFocus(renderer,scene,camera,compact);
function outline(item){
 focusedRoom=item?.room.id??null;
 for(const label of labels)label.el.classList.toggle('nonfocus-room',Boolean(item && label.room && label.room.id!==focusedRoom));
 roomOutline.visible=Boolean(item);
 if(!item)return;
 const {room:r,floorId}=item;
 const points=r.polygon??[[-r.w/2,-r.d/2],[r.w/2,-r.d/2],[r.w/2,r.d/2],[-r.w/2,r.d/2]];
 roomOutline.geometry.dispose();
 roomOutline.geometry=new T.BufferGeometry().setFromPoints(points.map(([x,z])=>new T.Vector3(r.x+x,(floorGroups.get(floorId)?.position.y??0)+.19,r.z+z)));
}
let terminalDialog;
function showTerminal(t){
  if(t.key==='intel'&&!t.category){
    cameraTransition=null;wheelDistance=null;
    const enabled=controls.enabled;
    controls.enabled=false;
    openNewsTV(()=>{controls.enabled=enabled;});
    return;
  }
  if(!terminalDialog){
    terminalDialog=document.createElement('dialog');terminalDialog.className='terminal-dialog';
    terminalDialog.setAttribute('aria-label','业务屏详情');document.body.append(terminalDialog);
  }
  const heading=document.createElement('h2'),body=document.createElement('pre'),close=document.createElement('button');
  heading.textContent=t.title+' · '+(t.category||'整体摘要');close.textContent='返回 3D 总部';
  close.onclick=()=>terminalDialog.close();
  const front=terminalFront(t);
  front?.setAttribute('aria-hidden','true');
  const paint=()=>{
    terminalFront(t);
    const d=terminalContent(t.key,t.category,screenState());
    body.textContent=[d.status,d.readAt&&'上次读取 '+new Date(d.readAt).toLocaleString('zh-CN'),...d.lines].filter(Boolean).join('\n\n');
  };
  terminalDialog.replaceChildren(heading,close,front,body);paint();
  const unsubscribe=subscribeScreenState(paint);
  terminalDialog.addEventListener('close',()=>{
    unsubscribe();
    terminalDialog.replaceChildren();
  },{once:true});
  terminalDialog.showModal();
}
function terminalAtHit(hit){
  return hit.object.userData.terminal ?? hit.object.userData.terminalInstances?.[hit.instanceId];
}
function blocksTerminal(m){
  return m.visible&&!m.transmission&&(!m.transparent||m.opacity>=.5);
}
function hitTerminalSurface(){
  const floor=floorGroups.get(activeFloor);if(!floor)return null;
  const candidates=[],blockers=[];
  floor.traverseVisible(o=>{
    if(!o.isMesh)return;
    if(o.userData.terminal||o.userData.terminalInstances)candidates.push(o);
    if(Array.isArray(o.material)?o.material.some(blocksTerminal):blocksTerminal(o.material))blockers.push(o);
  });
  const hit=ray.intersectObjects(candidates,false).find(terminalAtHit);
  if(!hit)return null;
  const occluded=ray.intersectObjects(blockers,false).some(obstacle=>{
    if(obstacle.distance>=hit.distance-1e-5)return false;
    const m=Array.isArray(obstacle.object.material)?obstacle.object.material[obstacle.face.materialIndex]:obstacle.object.material;
    return blocksTerminal(m);
  });
  return occluded?null:hit;
}
function hitTerminal(){
  const hit=hitTerminalSurface();
  return hit?terminalAtHit(hit):null;
}
let hoverFrame=0;
canvas.addEventListener('pointermove',e=>{
 if(e.pointerType!=='mouse'||hoverFrame)return;
 hoverFrame=requestAnimationFrame(()=>{
  hoverFrame=0;
  const wall=intelWallMesh();
  if(!wall||activeFloor!=='floor-1'||e.buttons){hoverIntelWall(false);return;}
  roomAt(e.clientX,e.clientY);
  hoverIntelWall(ray.intersectObject(wall,false).length>0&&hitTerminalSurface()?.object===wall);
 });
},{passive:true});
canvas.addEventListener('pointerleave',()=>{cancelAnimationFrame(hoverFrame);hoverFrame=0;hoverIntelWall(false);});
let tappedTerminal=null,wallTap=null;
window.addEventListener('keydown',e=>{
 if(e.key==='Escape' && focusedRoom && !document.querySelector('dialog[open]') && !editorOpen()){
   clicks.cancel();restoreOverview();
 }
},true);
const clicks=createRoomClicks({
 single:id=>tappedTerminal?showTerminal(tappedTerminal):focusedRoom?restoreOverview():id!==null&&focusRoom(id),
 double:id=>id===null?(focusedRoom&&restoreOverview()):openWorkspace(id)
});
const contacts=new Set();let tap=null;
canvas.addEventListener('pointerdown',e=>{
 wallTap=null;contacts.add(e.pointerId);
 if(contacts.size!==1||e.button!==0||editorOpen()){tap=null;clicks.cancel();return;}
 tap={id:e.pointerId,x:e.clientX,y:e.clientY,type:e.pointerType};
});
window.addEventListener('pointermove',e=>{
 if(tap?.id===e.pointerId&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>(tap.type==='touch'?9:5)){tap=null;clicks.cancel();}
},{passive:true});
window.addEventListener('pointerup',e=>{
 contacts.delete(e.pointerId);
 if(tap?.id!==e.pointerId)return;
 const origin=tap;tap=null;
 if(contacts.size||Math.hypot(e.clientX-origin.x,e.clientY-origin.y)>(origin.type==='touch'?9:5)||editorOpen())return;
 const id=roomAt(e.clientX,e.clientY);
 tappedTerminal=hitTerminal();
 if(tappedTerminal?.key==='intel'&&!tappedTerminal.category){
   clicks.cancel();wallTap={terminal:tappedTerminal,x:e.clientX,y:e.clientY};tappedTerminal=null;return;
 }
 clicks.press(tappedTerminal?.room??id??null,e.clientX,e.clientY);
});
// Open on the click following a validated tap. Opening during pointerup can
// deliver the same touch's compatibility click to a story in the new dialog.
canvas.addEventListener('click',e=>{
 const pending=wallTap;wallTap=null;
 if(pending&&Math.hypot(e.clientX-pending.x,e.clientY-pending.y)<=9)showTerminal(pending.terminal);
});
for(const event of ['pointercancel','lostpointercapture'])canvas.addEventListener(event,e=>{
 contacts.delete(e.pointerId);if(tap?.id===e.pointerId){tap=null;clicks.cancel();}
});
canvas.addEventListener('wheel',e=>{
 if(editorOpen())return;
 e.preventDefault();e.stopImmediatePropagation();
 cameraTransition=null;overviewFraming=false;
 const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1);
 wheelDistance=T.MathUtils.clamp((wheelDistance??camera.position.distanceTo(controls.target))*Math.exp(delta*.0016),controls.minDistance,controls.maxDistance);
},{passive:false,capture:true});
controls.addEventListener('start',()=>{cameraTransition=null;wheelDistance=null;overviewFraming=false;});
const viewAspect=()=>canvas.clientWidth/Math.max(1,canvas.clientHeight);
const portrait=()=>compact&&viewAspect()<.8;
const portraitDirection=()=>new T.Vector3(38,52,9);
new ResizeObserver(()=>{
 const w=canvas.clientWidth,h=canvas.clientHeight;
 if(!w||!h)return;
 renderer.setSize(w,h,false);
 if(post){post.composer.setPixelRatio(renderer.getPixelRatio());post.composer.setSize(w,h);}
 camera.aspect=viewAspect();camera.updateProjectionMatrix();
 if(!focusedRoom&&overviewFraming)restoreOverview();
}).observe(canvas);
function perspectiveBox(room=null){
 const f=window.buildingData.floors.find(f=>f.id===activeFloor);
 return room?new T.Box3(new T.Vector3(room.x-room.w/2,-.12,room.z-room.d/2),new T.Vector3(room.x+room.w/2,3.2,room.z+room.d/2))
  :new T.Box3(new T.Vector3(-f.width/2-.15,f.id==='floor-2'?-.5:-.12,-f.depth/2-.15),new T.Vector3(f.width/2+.15,3.2,f.depth/2+.15));
}
let last=performance.now(),frames=0,report=last;const metrics={fps:0,collisions:0};window.hqView=(t,p,z)=>{cameraTransition=null;controls.target.set(...t);camera.position.set(...p);camera.zoom=1;camera.updateProjectionMatrix();document.querySelector('#scale').textContent=Math.round(z*100)+'%'};
window.hqGeometry=()=>[...floorGroups].map(([id,g])=>({id,scale:g.scale.toArray(),size:new T.Box3().setFromObject(g).getSize(new T.Vector3()).toArray()}));
window.hqDiagnostics=()=>({engine:renderer.getContext().getParameter(renderer.getContext().VERSION),...metrics,pixelRatio:renderer.getPixelRatio(),view:{floor:activeFloor,focusedRoom,transitioning:Boolean(cameraTransition),cameraType:camera.type,fov:camera.fov,target:controls.target.toArray(),position:camera.position.toArray(),distance:camera.position.distanceTo(controls.target),zoom:camera.zoom,projection:[camera.fov,camera.aspect,camera.near,camera.far],sceneScale:scene.scale.toArray(),aspect:canvas.clientWidth/Math.max(1,canvas.clientHeight)},buffer:[canvas.width,canvas.height],css:[canvas.clientWidth,canvas.clientHeight],drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,agents:[...agents.values()].map(a=>({id:a.m.id,state:a.state,history:a.history,position:a.root.position.toArray()}))});
let frame=0;
function requestFrame(){
 if(!frame&&!document.hidden&&!document.querySelector('dialog[open]'))frame=requestAnimationFrame(animate);
}
function syncRendering(){
 if(document.hidden||document.querySelector('dialog[open]')){cancelAnimationFrame(frame);frame=0;clicks.cancel();}
 else if(!frame){last=report=performance.now();frames=0;requestFrame();}
}
document.addEventListener('visibilitychange',syncRendering);
new MutationObserver(syncRendering).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
function safePath(obstacles,a,target,peers=[]){
 const blocks=obstacles.filter(o=>!isOwnChair(o,a.station));
 for(const p of peers)blocks.push({x:p.x,z:p.z,w:PERSON_RADIUS*4,d:PERSON_RADIUS*4});
 blocks.bounds=obstacles.bounds;
 const points=findPath(blocks,a.root.position,target);
 return points?.map(p=>new T.Vector3(p.x,0,p.z))??[];
}
function claimRoomPassage(a){
 const key=a.floorId+'/'+a.roomId;
 const owner=roomTraffic.get(key);
 if(owner&&owner!==a&&owner.cycle&&owner.state!=='Sit'&&owner.state!=='Typing')return false;
 roomTraffic.set(key,a);return true;
}
function routeToRest(obstacles,a){
 const others=[...agents.values()].filter(other=>other!==a&&other.floorId===a.floorId);
 const peers=others.map(other=>other.root.position);
 const reserved=others.filter(other=>other.cycle&&other.destination==='rest'&&other.goal).map(other=>other.goal);
 for(const radius of [0,.55,1.1,1.65]){
  for(let i=0;i<(radius?8:1);i++){
   const angle=(i+a.seed)*Math.PI/4;
   const target={x:a.rest.x+radius*Math.cos(angle),z:a.rest.z+radius*Math.sin(angle)};
   if(!canWalk(target,target,obstacles,peers,a.station)||reserved.some(p=>Math.hypot(p.x-target.x,p.z-target.z)<2*PERSON_RADIUS))continue;
   const route=safePath(obstacles,a,target);
   if(route.length){a.goal=target;return route;}
  }
 }
 return [];
}
function advanceWalker(a,dt){
 a.walking=false;
 const position=a.root.position;
 const o=floorGroups.get(a.floorId)?.userData.obstacles||[];
 const peers=[...agents.values()].filter(p=>p!==a&&p.floorId===a.floorId).map(p=>p.root.position);
 if(!a.route.length&&Math.hypot(position.x-a.goal.x,position.z-a.goal.z)<.04){
  state(a,a.destination==='rest'?'Rest':'Sit');return;
 }
 const target=a.route[0];
 const next=target&&walkStep(position,target,Math.min(.055,dt*1.1),o,peers,a.station);
 if(next&&Math.hypot(next.x-position.x,next.z-position.z)>1e-7){
  const heading=Math.atan2(next.x-position.x,next.z-position.z);
  const turn=heading-a.root.rotation.y;
  a.root.rotation.y+=Math.atan2(Math.sin(turn),Math.cos(turn))*Math.min(1,dt*9);
  position.x=next.x;position.z=next.z;a.wait=0;a.walking=true;
  if(Math.hypot(target.x-next.x,target.z-next.z)<.012)a.route.shift();
  return;
 }
 if(target&&Math.hypot(target.x-position.x,target.z-position.z)<.012){a.route.shift();return;}
 a.wait+=dt;
 if(a.wait<.9)return;
 a.wait=0;
 // Replan around occupied cells. If the rest area cannot be reached, return
 // to the assigned seat using the same checked movement.
 const nearby=peers.filter(p=>Math.hypot(p.x-position.x,p.z-position.z)<2.1);
 const route=safePath(o,a,a.goal,nearby);
 if(route.length)a.route=route;
 else if(a.destination==='rest'){
  a.route=routeToRest(o,a);
  if(!a.route.length){a.goal=a.station;a.destination='desk';a.route=safePath(o,a,a.goal,nearby);}
 }
}
function animate(now){frame=0;requestFrame();const frameTime=Math.min((now-last)/1000,.35);
const dt=Math.min(frameTime,.05)*(window.hqTimeScale||1);last=now;for(const a of agents.values()){if((activeFloor!=='all'&&a.floorId!==activeFloor)||reducedMotion.matches)continue;if(window.intelligenceUI?.isBound(a.m)){
 a.cycle=false;
 if(a.state!=='Typing'&&a.state!=='Sit'&&!(a.state==='Walk'&&a.destination==='desk')){
  a.goal=a.station;a.destination='desk';a.wait=0;
  a.route=safePath(floorGroups.get(a.floorId).userData.obstacles,a,a.station);
  state(a,'Walk');
 }
}a.elapsed+=dt;const t=a.elapsed;let seated=a.state==='Typing'||a.state==='Sit';if(a.state==='Rise'&&t>.8&&claimRoomPassage(a)){obstacles=floorGroups.get(a.floorId)?.userData.obstacles||[];a.route=routeToRest(obstacles,a);a.wait=0;if(a.route.length){state(a,'Walk');a.destination='rest'}else{state(a,'Typing');a.cycle=false;document.querySelector('#motion').textContent='路径不可达，已保持工位'}}
if(a.state==='Walk')advanceWalker(a,dt);
if(a.state==='Rest'&&t>2.8){
 const o=floorGroups.get(a.floorId)?.userData.obstacles||[];
 a.goal=a.station;a.destination='desk';a.route=safePath(o,a,a.goal);a.wait=0;
 state(a,'Walk');
}
if(a.state==='Sit'){
 a.root.rotation.y=a.station.facing??Math.PI;
 if(t>1)state(a,'Typing');
}
if(a.state==='Typing'&&a.cycle&&t>2){a.cycle=false;document.querySelector('#motion').textContent=a.m.name+' · 已完成起身 → 行走 → 坐下 → 打字'}

const st=liveSt(a.m);if(st!==a.visSt){a.visSt=st;a.char.setStatusLook(st==='offline'?'dim':'normal',st==='error'?'error':st==='paused'&&window.liveStatus?.(a.m)?'paused':null)}a.char.tick(now/1000);if(!a.cycle&&a.state==='Typing'&&t>18+a.seed*3&&(st==='working'||st==='idle'))startCycle(a);
const sitting=a.state==='Typing'?1:a.state==='Sit'?Math.min(t/.7,1):a.state==='Rise'?Math.max(0,1-t/.8):0;const clip=a.state==='Walk'?(a.walking?'walk':'idle'):a.state==='Rise'||a.state==='Rest'?'idle':a.state==='Sit'?'sit':(st==='working'||(!window.intelligenceUI?.isBound(a.m)&&(a.cycle||(a.runtimeSource&&!window.liveStatus?.(a.m))))?'typing':'sit');a.char.play(clip,{walk:.35,idle:.8,sit:.7,typing:.5}[clip]);if(window.intelligenceUI?.isBound(a.m)){canvas.dataset.museClip=clip;canvas.dataset.museMember=String(a.m.id);}const far=activeFloor!=='all'&&a.floorId!==activeFloor;a.mix=(a.mix||0)+dt;if(!far||a.mix>.2){a.char.mixer.update(a.mix);a.mix=0}if(a.station.chair){const fc=a.station.facing??Math.PI;a.station.chair.position.x=a.station.x-Math.sin(fc)*(1-sitting)*.16;a.station.chair.position.z=a.station.z-Math.cos(fc)*(1-sitting)*.16}
if(a.cycle)document.querySelector('#motion').textContent=a.m.name+' · '+(UI.states[a.state]||a.state);
}updateBuilding(frameTime);if(wheelDistance!==null){
 const distance=camera.position.distanceTo(controls.target);
 const next=reducedMotion.matches?wheelDistance:T.MathUtils.lerp(distance,wheelDistance,1-Math.exp(-frameTime*16));
 camera.position.sub(controls.target).normalize().multiplyScalar(next).add(controls.target);
 if(Math.abs(next-wheelDistance)<.002)wheelDistance=null;
}controls.update();updateCameraLift(camera,controls,frameTime,reducedMotion.matches);galaxy.update(camera,controls.target,now);daylight.update(camera,now,!reducedMotion.matches&&[...agents.values()].some(a=>a.floorId===activeFloor&&['Walk','Typing','Rise','Sit'].includes(a.state)));
 if(post?.enabled)post.composer.render();else renderer.render(scene,camera);focusEffect.render(focusedRoom,frameTime,agents,roomGroups,activeFloor,reducedMotion.matches);frames++;if(now-report>1000){metrics.fps=Math.round(frames*1000/(now-report));{
 slowSamples=metrics.fps<25?slowSamples+1:0;
 fastSamples=metrics.fps>=48?fastSamples+1:0;
 let next=renderRatio;
 if(slowSamples>=3){next=Math.max(minPixelRatio,renderRatio-.25);slowSamples=0;}
 else if(fastSamples>=5){next=Math.min(maxPixelRatio,renderRatio+.25);fastSamples=0;}
 if(next!==renderRatio){renderRatio=next;renderer.setPixelRatio(next);post?.composer.setPixelRatio(next);}
}document.querySelector('#motion').title=JSON.stringify({fps:metrics.fps,calls:renderer.info.render.calls,history:[...agents.values()][0]?.history});frames=0;report=now}}


function initBuilding(){
const uid=()=>crypto.randomUUID();window.buildingUid=uid;
let saved;try{saved=JSON.parse(localStorage.getItem('laserpen-building-v1'))}catch{}
if(saved&&saved.interiorVersion!==4){localStorage.setItem('laserpen-before-building-v2',JSON.stringify(saved));saved=null}
window.buildingData=saved||initialBuilding();
if(!window.buildingData.businessGeometry){for(const f of window.buildingData.floors)for(const r of f.rooms){r.floorId=f.id;r.layout=r.layout||r.style;r.furniture=r.furniture||[{id:r.id+'-equipment',recipe:r.style,placement:'room-local'}];r.workstationOffsets=r.workstationOffsets||(r.memberIndex!==undefined?[[0,-r.d/2+1.1]]:(r.capacity===1||[4,5].includes(r.dept)?[[-r.w*.18,-r.d/2+1.1]]:[[-1.35,-r.d/2+1.1],[1.35,-r.d/2+1.1]]));if(r.style==='trading'){r.shape='chamfer';r.polygon=[[-r.w/2,-r.d/2],[r.w/2,-r.d/2],[r.w/2,r.d/2-1.2],[r.w/2-1.2,r.d/2],[-r.w/2,r.d/2]]}}window.buildingData.businessGeometry=true}
if(!window.buildingData.executiveRemake){localStorage.setItem('laserpen-before-2f-remake',JSON.stringify(window.buildingData));const index=window.buildingData.floors.findIndex(f=>f.id==='floor-2');if(index>=0)window.buildingData.floors[index]=executivePlan();window.buildingData.executiveRemake=1}
for(const f of window.buildingData.floors)for(const r of f.rooms)if(UI.rooms[r.name])r.name=UI.rooms[r.name];
// v8 layout: vary room/desk sizes by department and add new rooms. Only positions/sizes change; every existing
// room id, workstation id and assignment is kept. A backup of the previous building goes to laserpen-before-v8.
(()=>{const B=window.buildingData;if(B.layoutV8)return;try{localStorage.setItem('laserpen-before-v8',JSON.stringify(B));
const D=window.officeDepartments(),di=n=>D.indexOf(n),auto=di('自动化研发部'),mine=di('矿工部'),scr=di('脚本工程');
const mk=(f,[id,name,style,dept,x,z,w,d,cap,extra])=>{if(f.rooms.some(r=>r.id===id))return;f.rooms.push({id,floorId:f.id,name,style,layout:style,dept:dept<0?null:dept,x,z,w,d,capacity:cap,capacityLocked:true,shape:'luxe',furniture:[{id:id+'-equipment',recipe:style,placement:'room-local'}],workstationOffsets:[],...(extra||{})})};
const same=(f,ids)=>f&&f.rooms.length===ids.length&&f.rooms.every(r=>ids.includes(r.id));
let f1=B.floors.find(f=>f.id==='floor-1'),f2=B.floors.find(f=>f.id==='floor-2'),extra=null;
const getExtra=()=>{if(!extra){extra=B.floors.find(f=>f.id==='floor-v8');if(!extra){extra={id:'floor-v8',name:(B.floors.length+1)+'F 扩展层',use:'v8 新增部门',width:26,depth:16,renderStyle:'luxe',rooms:[]};B.floors.push(extra)}}return extra};
const N1=[['room-archive','档案室','archive',-1,10.1,-5.3,4.0,4.6,0],['room-autolab','自动化研发部','automation',auto,-4.5,5.4,4.4,4.4,2],['room-miners','矿工部','miners',mine,-0.2,5.7,3.6,3.8,1]];
if(same(f1,['room-intel','room-trade','room-dev','room-content','room-infra','room-common'])){
 f1.width=26;f1.depth=16;const P={'room-intel':[-9.9,-4.8,5.4,5.6],'room-trade':[-2.8,-4.4,8.2,6.4],'room-dev':[4.7,-4.6,6.2,6.0],'room-content':[-9.8,5.0,5.6,5.2],'room-infra':[4.3,5.25,4.8,4.7],'room-common':[9.5,5.0,5.0,5.2]};
 for(const r of f1.rooms){[r.x,r.z,r.w,r.d]=P[r.id];if(r.polygon)r.polygon=[[-r.w/2,-r.d/2],[r.w/2,-r.d/2],[r.w/2,r.d/2-1.2],[r.w/2-1.2,r.d/2],[-r.w/2,r.d/2]]}for(const n of N1)mk(f1,n)}
else for(const n of N1)mk(getExtra(),n);
const S=['room-script','脚本工程师办公室','script',scr,-2.8,-4.8,3.8,3.6,1,{doorSide:'+z'}];
if(same(f2,['room-ceo','room-assistant','room-command','room-lounge'])){f2.width=22;f2.depth=14;const P={'room-assistant':[-7.8,-4.8,5.6,3.6],'room-ceo':[-6.5,3.0,8.2,7.2],'room-command':[5.6,-2.3,8.2,7],'room-lounge':[5.6,3.7,8.2,4.2]};for(const r of f2.rooms)if(P[r.id])[r.x,r.z,r.w,r.d]=P[r.id];const ceo=f2.rooms.find(r=>r.id==='room-ceo'),as=f2.rooms.find(r=>r.id==='room-assistant');ceo.doorSide='+x';as.doorSide='+z';mk(f2,S)}
else{const e=getExtra();S[4]=8;S[5]=-4;mk(e,S)}
const org=JSON.parse(localStorage.getItem('laserpen-org-v8')||'{}').members||{},A=B.assignments;
for(const [name,st] of [['行情观察','room-autolab-workstation-0'],['交易员演示','room-autolab-workstation-1'],['脚本工程师','room-script-workstation-0']]){const m=window.officeMembers().find(m=>m.name===name);if(m&&!A[m.id])A[m.id]=st}
B.layoutV8=1;localStorage.setItem('laserpen-floor1-approved',JSON.stringify(B.floors.find(f=>f.id==='floor-1')||null));localStorage.setItem('laserpen-floor1-approved-by','v8');
}catch(e){console.warn('v8 布局迁移失败',e)}})();
// Expand station rows only when actual membership requires it, without changing character scale.
for(const f of window.buildingData.floors)for(const r of f.rooms)if(r.dept!==null&&!r.capacityLocked){const count=r.dept===null?0:Math.max(r.capacity||1,window.officeMembers().filter(m=>m.dept===r.dept).length);r.capacity=r.memberIndex!==undefined?1:Math.max(r.capacity||1,count)}

rebuildFloors();selectFloor(floorGroups.has('floor-2')?'floor-2':'floor-1');saveBuilding();
}
let activeFloor='floor-1',cameraTransition=null,labels=[];
function saveBuilding(){localStorage.setItem('laserpen-building-v1',JSON.stringify(window.buildingData))}
if(!localStorage.getItem('laserpen-luxe-default-v1')){localStorage.setItem('laserpen-luxe-default-v1','1');localStorage.setItem('laserpen-command-view','luxe')}
// v6: 1F 也改为精装版渲染（只切换视图，不改一层数据）；老用户一次性切到精装版，之后仍可手动切回旧版
if(!localStorage.getItem('laserpen-luxe-default-v2')){localStorage.setItem('laserpen-luxe-default-v2','1');localStorage.setItem('laserpen-command-view','luxe')}
let modernFloorAsset=null;let commandAsset=null,commandView=localStorage.getItem('laserpen-command-view')||'luxe';
// Reuse opaque, repeated geometry within each room; keep editable room transforms
// and animated workstations independent. Transparent meshes retain their sort order.
function batchFloor(floor,rooms,stations){
 const roomRoots=new Set([...rooms.values()].map(item=>item.group));
 const moving=new Set(stations.map(station=>station.chair).filter(Boolean));
 const inverse=new T.Matrix4(),matrix=new T.Matrix4();
 for(const root of [floor,...roomRoots]){
  root.updateWorldMatrix(true,true);
  inverse.copy(root.matrixWorld).invert();
  const batches=new Map();
  function visit(node,owner,neighbor){
   owner=node.userData.focusOwner??owner;neighbor=node.userData.focusNeighbor??neighbor;
   if(!node.visible||(node!==root&&roomRoots.has(node))||moving.has(node)||node.userData.cutaway||node.userData.wallHang||node.userData.noBatch)return;
   const m=node.material;
   if(node.isMesh&&!node.children.length&&!node.isSkinnedMesh&&!node.isInstancedMesh&&!node.morphTargetInfluences&&m&&!Array.isArray(m)&&!m.transparent&&!m.transmission&&!m.alphaTest&&!node.renderOrder&&node.matrixWorld.determinant()>0){
    const key=[owner,neighbor,node.geometry.id,m.id,node.castShadow,node.receiveShadow].join(':');
    if(!batches.has(key))batches.set(key,Object.assign([],{owner,neighbor}));
    batches.get(key).push(node);
   }
   for(const child of node.children)visit(child,owner,neighbor);
  }
  visit(root);
  for(const meshes of batches.values()){
   if(meshes.length<4)continue;
   const [first]=meshes, instances=new T.InstancedMesh(first.geometry,first.material,meshes.length);
   instances.userData.focusOwner=meshes.owner;instances.userData.focusNeighbor=meshes.neighbor;
   instances.castShadow=first.castShadow;instances.receiveShadow=first.receiveShadow;
   for(const [i,mesh] of meshes.entries()){
    instances.setMatrixAt(i,matrix.multiplyMatrices(inverse,mesh.matrixWorld));
    if(mesh.userData.terminal){
      instances.userData.terminalInstances??=[];
      instances.userData.terminalInstances[i]=mesh.userData.terminal;
    }
    mesh.removeFromParent();
   }
   instances.computeBoundingSphere();root.add(instances);
  }
 }
}
function rebuildFloors(){
 roomTraffic.clear();
 renderer.shadowMap.needsUpdate=true;
for(const g of floorGroups.values()){g.traverse(o=>{if(o.isInstancedMesh)o.dispose();});scene.remove(g);}floorGroups.clear();roomGroups.clear();labels.forEach(l=>l.el.remove());labels=[];
const data=window.buildingData;
for(const [index,f]of data.floors.entries()){
building=new T.Group();building.userData.floorId=f.id;building.userData.obstacles=[];building.userData.obstacles.bounds={x:(f.width||21)/2-.6,z:(f.depth||16)/2-.6};obstacles=building.userData.obstacles;stations=[];scene.add(building);floorGroups.set(f.id,building);
if(isLuxe(f)||f.executiveRevision){const custom=isLuxe(f)?buildLuxeFloor(building,f,{renderer,lightBudget:compact?0:2}):buildExecutive(building,f,{cube,material,display,plant,glassPanel,commandGLB:commandView==='v2'?commandAsset:null,modernFloor:commandView==='business02'?modernFloorAsset:null,luxe:commandView==='luxe',renderer});building.userData.obstacles=custom.obstacles;obstacles=custom.obstacles;building.userData.stations=custom.stations;if(isLuxe(f)){batchFloor(building,custom.rooms,custom.stations);building.userData.rebindShell?.();}for(const [id,item]of custom.rooms)roomGroups.set(id,item);if(!isLuxe(f)){const have=new Set(custom.stations.map(s=>s.roomId));for(const r of f.rooms){if(!roomGroups.has(r.id))roomGroups.set(r.id,{group:building,floorId:f.id,room:r});if(r.dept===null||r.dept===undefined||have.has(r.id))continue;const n=r.memberIndex!==undefined?1:Math.max(1,r.capacity||1);for(let i=0;i<n;i++){const before=stations.length;desk(r.x+(i-(n-1)/2)*Math.min(2.4,r.w/n),r.z-r.d/2+1.25,r.dept);if(stations.length>before){const st=stations.at(-1);Object.assign(st,{id:r.id+'-workstation-'+i,roomId:r.id,floorId:f.id,group:building});custom.stations.push(st)}}}}for(const r of f.rooms){const el=document.createElement('button');el.className='room-label';el.textContent=r.name;bindRoomLabel(el,r.id);document.querySelector('.scene').append(el);labels.push({el,room:r,floorId:f.id})}const tag=document.createElement('button');tag.className='room-label floor-label';tag.textContent=f.name;tag.onclick=()=>selectFloor(f.id);document.querySelector('.scene').append(tag);labels.push({el:tag,floorId:f.id});continue}
floorShell(building,f,cube);
for(const r of f.rooms){
const rg=new T.Group();rg.position.set(r.x,0,r.z);building.add(rg);roomGroups.set(r.id,{group:rg,floorId:f.id,room:r});if(r.polygon)polygonFloor(rg,r,material('#43566b'));else cube(rg,0,.06,0,r.w,.08,r.d,['#a58a63','#647c8b','#67788c','#637d7e','#967d78','#4c6571'][(r.dept??1)%6]);
for(let x=-r.w/2+.2;!r.polygon&&x<r.w/2;x+=.4)cube(rg,x,.105,0,.013,.009,r.d,'#a5aaab');
if(r.polygon)polygonWalls(rg,r,cube,obstacles);for(const side of (r.polygon?[]:[-1,1])){if(r.shape==='open'){cube(rg,side*r.w/2,.25,-r.d*.25,.16,.5,r.d*.5,'#677e87');obstacles.push({x:r.x+side*r.w/2,z:r.z-r.d*.25,w:.7,d:r.d*.5+.3})}else if(r.shape==='glass'){glassPanel(rg,side*r.w/2,0,.08,r.d);obstacles.push({x:r.x+side*r.w/2,z:r.z,w:.7,d:r.d+.3})}else{cube(rg,side*r.w/2,.85,0,.2,1.7,r.d,'#6e7e88');obstacles.push({x:r.x+side*r.w/2,z:r.z,w:.7,d:r.d+.3})}}
if(r.shape==='glass'){glassPanel(rg,-r.w*.3,r.d/2,r.w*.4,.08);glassPanel(rg,r.w*.3,r.d/2,r.w*.4,.08)}
if(r.style==='executive'){cube(rg,0,.12,1.1,r.w-1,.02,2,'#535955')}

const entry=r.z>0?-1:1;const door=1.6,segment=(r.w-door)/2;for(const side of (['open','glass','chamfer'].includes(r.shape)?[]:[-1,1])){cube(rg,side*(door/2+segment/2),.6,entry*r.d/2,segment,1.2,.1,'#60798b');obstacles.push({x:r.x+side*(door/2+segment/2),z:r.z+entry*r.d/2,w:segment+.35,d:.5});cube(rg,side*(door/2+segment/2),1.6,entry*r.d/2,segment,.04,.12,'#aac1cd')}
if(r.dept!==null||['research','trading','engineering','content','infrastructure','executive','assistant'].includes(r.style)){let ms=window.officeMembers().filter(m=>m.dept===r.dept||r.extraDepts?.includes(m.dept));if(r.memberIndex!==undefined)ms=ms.slice(r.memberIndex,r.memberIndex+1);for(let i=0;i<Math.max(r.capacity||1,ms.length);i++){const col=i%2,row=Math.floor(i/2),x=r.x+(r.workstationOffsets?.[i]?.[0]??(r.memberIndex!==undefined?0:(col-.5)*Math.min(3,r.w*.4))),z=r.z+(r.workstationOffsets?.[i]?.[1]??(-r.d/2+1.1+row*2.4));if(z+2>r.z+r.d/2)break;if(r.memberIndex===0)executiveDesk(x,z);else desk(x,z,ms[i]?.dept??r.dept);specializeDesk(r,x,z,i);const st=stations.at(-1);Object.assign(st,{id:r.id+'-workstation-'+i,roomId:r.id,floorId:f.id,group:building});}}
else if(r.name.includes('服务器')){for(let i=0;i<3;i++){cube(rg,(i-1)*1.3,1.1,0,.9,2.2,1,'#1c2f44');for(let j=0;j<8;j++){cube(rg,(i-1)*1.3,.2+j*.25,.52,.75,.15,.04,'#486176');cube(rg,(i-1)*1.3+.25,.2+j*.25,.55,.04,.04,.02,'#7bdac5')}}}
else if(r.style==='lounge'||r.name.includes('休息')){for(const x of [-2,2]){cube(rg,x,.5,0,2.1,.55,.9,'#465d64');cube(rg,x,.95,-.4,2.1,.6,.18,'#59747a');for(const side of [-1,1])cube(rg,x+side*1.02,.7,0,.18,.5,1,'#536d73')}cube(rg,0,.4,.8,1.2,.12,1,'#baa581');cube(rg,0,2.2,-r.d/2+.08,r.w-.4,.35,.1,'#c6ad7f')}else if(!['cafe','monitor','command','executive-lounge'].includes(r.style)){cube(rg,0,.72,0,Math.min(4,r.w-2),.14,1.2,'#b3a082');for(const x of [-1.2,0,1.2])for(const z of [-1,1])cube(rg,x,.4,z,.45,.7,.45,'#435d76')}
if(['command','executive-lounge','assistant'].includes(r.style))executiveComposition(r,rg);architectureDetails(r,rg);decorateRoom(r,rg);plant(r.x-r.w/2+.55,r.z-r.d/2+.55);const el=document.createElement('button');el.className='room-label';el.textContent=r.name;bindRoomLabel(el,r.id);document.querySelector('.scene').append(el);labels.push({el,room:r,floorId:f.id});
}
building.userData.stations=stations;
const el=document.createElement('button');el.className='room-label floor-label';el.textContent=f.name;el.onclick=()=>selectFloor(f.id);document.querySelector('.scene').append(el);labels.push({el,floorId:f.id});
}
for(const [i,a]of [...agents.values()].entries()){const st=stationFor(a.m,i);if(a.station?.id!==st.id||a.floorId!==st.floorId||a.station?.x!==st.x||a.station?.z!==st.z){a.root.position.set(st.x,0,st.z);a.root.rotation.y=st.facing??Math.PI;a.route=[];a.cycle=false;state(a,'Typing')}st.group.add(a.root);a.station=st;a.floorId=st.floorId;a.roomId=st.roomId;a.rest=st.rest||{x:st.x,z:st.z+1.05};}
}
function stationFor(m,index){const all=[...floorGroups.values()].flatMap(g=>g.userData.stations||[]);const assigned=window.buildingData.assignments[m.id];let st=all.find(s=>s.id===assigned&&s.dept===m.dept);if(!st){const peers=window.officeMembers().filter(n=>n.dept===m.dept),ordinal=peers.findIndex(n=>n.id===m.id);st=all.filter(s=>s.dept===m.dept)[Math.max(0,ordinal)]}if(!st)throw new Error('该部门工位已满，请编辑办公室布局扩充容量');window.buildingData.assignments[m.id]=st.id;return st}
function navigation(){
 const holder=document.querySelector('#filters');
 if(!holder.childElementCount){
  for(const [id,name] of [['floor-1','1F 综合办公层'],['floor-2','2F 总经办']]){
   const button=document.createElement('button');button.type='button';button.textContent=name;
   button.dataset.floor=id;button.onclick=()=>selectFloor(id);holder.append(button);
  }
 }
 for(const b of holder.children)b.setAttribute('aria-pressed',String(b.dataset.floor===activeFloor));
}
function transition(target,position){
 if(reducedMotion.matches){controls.target.copy(target);camera.position.copy(position);camera.zoom=1;camera.updateProjectionMatrix();cameraTransition=null;}
 else cameraTransition={target,position,start:camera.position.clone(),origin:controls.target.clone(),elapsed:0,duration:focusedRoom ? .78 : .6};
}
function selectFloor(id){
 hoverIntelWall(false);
 if(id!=='all'&&!floorGroups.has(id))return;
 clicks.cancel();wheelDistance=null;outline(null);
 if(editorOpen()&&id!==editorFloor())closeEditor();
 activeFloor=id;renderer.shadowMap.needsUpdate=true;
 const floors=window.buildingData.floors;
 for(const [i,f]of floors.entries()){const g=floorGroups.get(f.id);g.visible=id==='all'||id===f.id;g.position.y=id==='all'?i*3.35:0;}
 const name=floors.find(f=>f.id===id)?.name||'整栋大楼';
 document.querySelector('.scene-title span').textContent=name;
 document.querySelector('.scene-title small').textContent=id==='all'?UI.building:UI.floor(floors.findIndex(f=>f.id===id)+1);
 restoreOverview();
 navigation();
}
function restoreOverview(){
 outline(null);wheelDistance=null;overviewFraming=true;
 const direction=portrait()?new T.Vector3(1,1.9,.04):new T.Vector3(.32,.94,1);
 const navTop=document.querySelector('#filters').getBoundingClientRect().top;
 const inset=Math.min(.35,2*Math.max(0,canvas.clientHeight-navTop+10)/canvas.clientHeight);
 const pose=overviewPose(camera,perspectiveBox(),direction,inset);
 transition(pose.target,pose.position);
}
function focusRoom(id){
 const item=roomGroups.get(id);if(!item)return;
 if(activeFloor!==item.floorId)selectFloor(item.floorId);
 outline(item);overviewFraming=false;wheelDistance=null;
 const floor=window.buildingData.floors.find(f=>f.id===item.floorId);
 const info=layoutFloor(floor).get(id);
 const direction=new T.Vector3(info.doorPt.x-info.cx,0,info.doorPt.z-info.cz).normalize();
 direction.y=Math.tan(T.MathUtils.degToRad(portrait()?54:49));
 const {x0,x1,z0,z1}=info.rect;
 const box=new T.Box3(new T.Vector3(x0,0,z0),new T.Vector3(x1,2.75,z1));

 const nav=document.querySelector('#filters').getBoundingClientRect();
 const inset=Math.min(.35,2*Math.max(0,canvas.getBoundingClientRect().bottom-nav.top+10)/canvas.clientHeight);
 const pose=overviewPose(camera,box,direction,inset);
 transition(pose.target,pose.position);
}
function bindRoomLabel(el,id){
 const caption=document.createElement('span');
 caption.className='room-caption';caption.textContent=el.textContent;
 el.replaceChildren(caption);
 el.title='单击聚焦 · 双击打开工作区 · Enter 打开';
 el.dataset.room=id;
 el.onclick=e=>{
   tappedTerminal=null;
   if(e.detail===0){clicks.cancel();openWorkspace(id);}
   else clicks.press(id,e.clientX,e.clientY);
 };
}
function openWorkspace(id){
 const item=roomGroups.get(id);if(!item)return;
 cameraTransition=null;wheelDistance=null;
 if(window.intelligenceUI?.openRoom(item.room))return;
 showDepartmentWorkspace(item,{manageSeats,editBuilding,selectFloor});
}
let dayMode=localStorage.getItem('laserpen-environment-v1')!=='night';function lightingProfile(){daylight.set(dayMode,post)}
installEnvironmentChoice(()=>dayMode,day=>window.hq.theme(day));
const labelPoint=new T.Vector3();
function updateBuilding(dt){
 lightingProfile();
 for(const g of floorGroups.values()) if(g.visible) g.userData.updateShell?.(camera, dt, reducedMotion.matches);
 if(cameraTransition){
  const move=cameraTransition;
  move.elapsed+=dt;
  const t=Math.min(1,move.elapsed/move.duration),ease=t*t*(3-2*t);
  controls.target.lerpVectors(move.origin,move.target,ease);
  camera.position.lerpVectors(move.start,move.position,ease);
  if(t===1)cameraTransition=null;
 }
 const mobileLabels=portrait();
 const placed=[];
 const ordered=mobileLabels&&focusedRoom?[...labels].sort((a,b)=>Number(b.room?.id===focusedRoom)-Number(a.room?.id===focusedRoom)):labels;
 for(const l of ordered){
  const g=floorGroups.get(l.floorId);
  l.el.hidden=!l.room||activeFloor==='all'||!g?.visible;
  if(l.el.hidden)continue;
  const p=labelPoint.set(l.room.x,2.35,l.room.z).applyMatrix4(g.matrixWorld).project(camera);
  l.el.hidden=p.z>1||Math.abs(p.x)>.94||Math.abs(p.y)>.88;
  if(l.el.hidden)continue;
  const selected=String(l.room.id===focusedRoom);
  if(l.el.getAttribute('aria-pressed')!==selected)l.el.setAttribute('aria-pressed',selected);
  let x=(p.x*.5+.5)*canvas.clientWidth,y=(-p.y*.5+.5)*canvas.clientHeight;
  if(mobileLabels){
   const width=104,height=30;
   x=T.MathUtils.clamp(x,width/2+4,canvas.clientWidth-width/2-4);
   const candidate=[0,-32,32,-64,64].map(offset=>y+offset).find(cy=>
    cy>height&&cy<canvas.clientHeight-80&&placed.every(q=>Math.abs(q.x-x)>=width+4||Math.abs(q.y-cy)>=height+2));
   if(candidate===undefined){l.el.hidden=true;continue;}
   y=candidate;placed.push({x,y});
  }
  const left=Math.round(x)+'px',top=Math.round(y)+'px';
  if(l.el.style.left!==left)l.el.style.left=left;
  if(l.el.style.top!==top)l.el.style.top=top;
 }
}
function isLuxe(f){return f.renderStyle==='luxe'||(commandView==='luxe'&&f.renderStyle!=='legacy')}
function rebuildKeep(){rebuildFloors();for(const [i,f]of window.buildingData.floors.entries()){const g=floorGroups.get(f.id);g.visible=activeFloor==='all'||activeFloor===f.id;g.position.y=activeFloor==='all'?i*3.35:0}}
function editBuilding(id){if(id==='new')return newFloorDialog();const f=window.buildingData.floors.find(f=>f.id===id);if(f&&(isLuxe(f)||f.executiveRevision))return openEditor(id);legacyEditBuilding(id)}
function legacyEditBuilding(id){
let dialog=document.querySelector('#building-editor');if(!dialog){dialog=document.createElement('dialog');dialog.id='building-editor';document.body.append(dialog)}const data=window.buildingData;const f=data.floors.find(f=>f.id===id);dialog.innerHTML=`<form method="dialog"><div class="dialog-top"><h2>${f?'管理楼层':'新增楼层'}</h2><button>×</button></div></form><div id="building-fields"></div><p id="layout-error" role="status"></p>`;const box=dialog.querySelector('#building-fields');
const field=(title,value,type='text')=>{const l=document.createElement('label');l.textContent=title;const input=document.createElement('input');input.type=type;input.value=value;l.append(input);box.append(l);return input};
const name=field('楼层名称',f?.name||`${data.floors.length+1}F · 新楼层`),use=field('楼层用途',f?.use||'实验室');const button=(text,fn)=>{const b=document.createElement('button');b.textContent=text;b.onclick=()=>{try{fn();saveBuilding();navigation()}catch(e){dialog.querySelector('#layout-error').textContent=e.message}};box.append(b)};
button('保存楼层',()=>{if(!name.value.trim())throw Error('请输入名称');if(f){f.name=name.value.trim();f.use=use.value}else{const n={id:window.buildingUid(),name:name.value.trim(),use:use.value,width:21,depth:16,rooms:[]};data.floors.push(n);rebuildFloors();selectFloor(n.id)}dialog.close()});
if(f){const existing=document.createElement('select');existing.setAttribute('aria-label','选择办公室');for(const r of data.floors.flatMap(f=>f.rooms)){const o=document.createElement('option');o.value=r.id;o.textContent=r.name;existing.append(o)}box.append(existing);button('将所选办公室迁入本层',()=>{const source=data.floors.find(ff=>ff.rooms.some(r=>r.id===existing.value)),r=source.rooms.find(r=>r.id===existing.value);if(source===f)return;const slot=freeSlot(f,r.w,r.d);if(!slot)throw Error('本层空间不足，请先调整房间或新建楼层');source.rooms=source.rooms.filter(n=>n.id!==r.id);Object.assign(r,slot,{floorId:f.id});f.rooms.push(r);rebuildFloors();selectFloor(f.id);dialog.close()});
const rn=field('办公室名称','AI 实验室'),dept=document.createElement('select');dept.setAttribute('aria-label','办公室部门');for(const [i,n]of ['公共空间',...window.officeDepartments()].entries()){const o=document.createElement('option');o.value=i-1;o.textContent=n;dept.append(o)}box.append(dept);const purpose=document.createElement('select');purpose.setAttribute('aria-label','装修用途');for(const [v,n]of [['research','情报分析'],['trading','交易终端'],['engineering','研发实验'],['content','内容创作'],['infrastructure','基础设施'],['executive','管理办公'],['meeting','会议'],['lounge','休息'],['cafe','接待茶水']]){const o=document.createElement('option');o.value=v;o.textContent=n;purpose.append(o)}box.append(purpose);const capacity=field('工位容量',2,'number');const available=freeSlot(f,4,4)||{x:-4.7,z:-3.5};const x=field('位置 X',available.x,'number'),z=field('位置 Z',available.z,'number'),w=field('宽度',4,'number'),d=field('深度',4,'number');button('添加办公室',()=>{const r={id:window.buildingUid(),floorId:f.id,layout:purpose.value,furniture:[{id:window.buildingUid(),recipe:purpose.value,placement:'room-local'}],name:rn.value.trim(),dept:+dept.value<0?null:+dept.value,x:+x.value,z:+z.value,w:+w.value,d:+d.value,style:purpose.value,theme:purpose.value,shape:purpose.value==='content'?'open':'enclosed',capacity:Math.max(1,Math.min(12,+capacity.value)),equipment:[purpose.value]};validateRoom(f,r);f.rooms.push(r);rebuildFloors();selectFloor(f.id);dialog.close()});
for(const r of f.rooms){const line=document.createElement('p');line.textContent=r.name;box.append(line);const edit=document.createElement('button');edit.textContent='调整 '+r.name;edit.onclick=()=>{rn.value=r.name;x.value=r.x;z.value=r.z;w.value=r.w;d.value=r.d;const b=document.createElement('button');b.textContent='保存 '+r.name+' 的位置和大小';b.onclick=()=>{try{const next={...r,name:rn.value.trim(),x:+x.value,z:+z.value,w:+w.value,d:+d.value};validateRoom(f,next);if(r.polygon)next.polygon=r.polygon.map(([x,z])=>[x*next.w/r.w,z*next.d/r.d]);if(r.workstationOffsets)next.workstationOffsets=r.workstationOffsets.map(([x,z])=>[x*next.w/r.w,z*next.d/r.d]);Object.assign(r,next);saveBuilding();rebuildFloors();selectFloor(f.id);dialog.close()}catch(e){dialog.querySelector('#layout-error').textContent=e.message}};box.append(b)};box.append(edit);if(r.dept===null){const del=document.createElement('button');del.textContent='删除空办公室 '+r.name;del.onclick=()=>{f.rooms=f.rooms.filter(n=>n.id!==r.id);saveBuilding();rebuildFloors();selectFloor(f.id);dialog.close()};box.append(del)}}
button('改为精装渲染（使用新版编辑器；会改动本层数据）',()=>{f.renderStyle='luxe';rebuildFloors();selectFloor(f.id);dialog.close();openEditor(f.id)});button('删除空置楼层',()=>{if(f.rooms.length||[...agents.values()].some(a=>a.floorId===f.id))throw Error('只能删除没有办公室和成员的空楼层');data.floors=data.floors.filter(n=>n.id!==f.id);rebuildFloors();selectFloor(data.floors[0].id);dialog.close()});}dialog.showModal();}
function validateRoom(f,r){if(!r.name||![r.x,r.z,r.w,r.d].every(Number.isFinite)||r.w<4||r.d<4||Math.abs(r.x)+r.w/2>(f.width||21)/2-.4||Math.abs(r.z)+r.d/2>(f.depth||16)/2-.4)throw Error('房间须在楼板范围内，宽深至少 4 米');if(!['command'].includes(r.style)&&r.z-r.d/2<.45&&r.z+r.d/2>-.45)throw Error('请保留中央走廊 Z=-0.45 到 0.45');if(f.rooms.some(n=>n.id!==r.id&&Math.abs(n.x-r.x)<(n.w+r.w)/2+.15&&Math.abs(n.z-r.z)<(n.d+r.d)/2+.15))throw Error('房间与现有办公室重叠');const count=r.dept===null?0:Math.max(r.capacity||1,window.officeMembers().filter(m=>m.dept===r.dept).length);if(Math.floor((r.d-1)/2.4)*2<count)throw Error('房间不足以容纳现有成员工位')}
function freeSlot(f,w,d){for(const z of [-4.8,4.8,-2.6,2.6])for(const x of [-7.5,-2.5,2.5,7.5,0]){const r={id:'test',name:'test',x,z,w,d,dept:null};try{validateRoom(f,r);return {x,z}}catch{}}return null}

const addOffice=document.createElement('button');addOffice.textContent='＋新增办公室';addOffice.id='add-office';addOffice.classList.add('admin-only');addOffice.onclick=()=>chooseOfficeFloor();document.querySelector('.world-tools').prepend(addOffice);const labelsToggle=document.createElement('button');labelsToggle.textContent='隐藏标签';labelsToggle.onclick=()=>{document.querySelector('.scene').classList.toggle('no-labels');labelsToggle.textContent=document.querySelector('.scene').classList.contains('no-labels')?'显示标签':'隐藏标签'};document.querySelector('.zoom').prepend(labelsToggle);
const safety=document.createElement('button');safety.classList.add('admin-only');safety.dataset.check='layout';safety.textContent='数据保护检查';safety.onclick=()=>{const old=JSON.parse(localStorage.getItem('laserpen-before-2f-remake')||'null');const cur=JSON.stringify(window.buildingData.floors.find(f=>f.id==='floor-1'));const same=old&&JSON.stringify(old.floors.find(f=>f.id==='floor-1'))===cur;const approved=!same&&localStorage.getItem('laserpen-floor1-approved')===cur;let d=document.querySelector('#data-safety');if(!d){d=document.createElement('dialog');d.id='data-safety';document.body.append(d)}d.innerHTML='<h2>本轮数据保护检查</h2>';const p=document.createElement('p');const by=localStorage.getItem('laserpen-floor1-approved-by');const oldIds=(old?.floors.find(f=>f.id==='floor-1')?.rooms||[]).map(r=>r.id),curF=window.buildingData.floors.find(f=>f.id==='floor-1'),idsKept=oldIds.every(id=>curF?.rooms.some(r=>r.id===id));const allSt=[...floorGroups.values()].flatMap(g=>g.userData.stations||[]).map(s=>s.id),seatsOk=window.officeMembers().every(m=>allSt.includes(window.buildingData.assignments[m.id]));p.textContent='一层配置与迁移前逐字段一致：'+(same?'通过':approved&&idsKept?(by==='v8'?'通过（差异来自 v8 布局升级：只调整了房间位置/尺寸并新增房间，原房间与工位 ID 全部保留）':'通过（与迁移前不同之处均为你在房间编辑器中保存的修改）'):'未通过')+'；原房间 ID 保留：'+(idsKept?'是':'否')+'；成员工位有效：'+(seatsOk?'是':'否')+'；现有成员：'+window.officeMembers().length+' 人；实际楼层：'+window.buildingData.floors.length+' 层；原布局备份：'+(old?'存在':'不存在');d.append(p);const b=document.createElement('button');b.textContent='关闭';b.onclick=()=>d.close();d.append(b);d.showModal()};document.querySelector('.zoom').prepend(safety);
const routeCheck=document.createElement('button');routeCheck.classList.add('admin-only');routeCheck.dataset.check='route';routeCheck.textContent='检查工位通路';routeCheck.onclick=()=>{const results=[];for(const a of agents.values()){obstacles=floorGroups.get(a.floorId).userData.obstacles;const route=path(a.station,(roomGroups.get(a.roomId).corridor||roomGroups.get(a.roomId).room.corridor||{x:roomGroups.get(a.roomId).room.x,z:0}));results.push(a.m.name+': '+(route.length?'可达':'不可达'))}let out=document.querySelector('#route-audit');if(!out){out=document.createElement('dialog');out.id='route-audit';document.body.append(out)}out.innerHTML='<h2>走廊到工位 · 网格通路检查</h2>';const p=document.createElement('p');p.textContent=results.join('；');out.append(p);const b=document.createElement('button');b.textContent='关闭';b.onclick=()=>out.close();out.append(b);out.showModal()};document.querySelector('.zoom').prepend(routeCheck);
const quality=document.createElement('button');const qText=()=>quality.textContent=post?.enabled?'画质 · 高':'画质 · 标准';qText();quality.title='高：环境光遮蔽 + 灯带辉光（较耗显卡）；标准：基础渲染';quality.onclick=()=>{window.hqPost(!post?.enabled);qText()};document.querySelector('.zoom').prepend(quality);
const seatsButton=document.createElement('button');seatsButton.classList.add('admin-only');seatsButton.textContent='管理成员工位';seatsButton.onclick=manageSeats;document.querySelector('.aside-head').append(seatsButton);


function chooseOfficeFloor(){let dialog=document.querySelector('#office-floor-picker');if(!dialog){dialog=document.createElement('dialog');dialog.id='office-floor-picker';document.body.append(dialog)}dialog.innerHTML='<h2>新增办公室</h2><label>选择目标楼层<select aria-label="目标楼层"></select></label><button id="continue-office">继续配置办公室</button><button id="cancel-office">取消</button>';const select=dialog.querySelector('select');for(const f of window.buildingData.floors){const option=document.createElement('option');option.value=f.id;option.textContent=f.name;select.append(option)}select.value=activeFloor==='all'?window.buildingData.floors[0].id:activeFloor;dialog.querySelector('#continue-office').onclick=()=>{dialog.close();selectFloor(select.value);editBuilding(select.value);if(editorOpen())startNewRoom()};dialog.querySelector('#cancel-office').onclick=()=>dialog.close();dialog.showModal()}

const screensCache=new Map();
function display(parent,x,y,z,w,h,kind){
const key=kind;let mat=screensCache.get(key);if(!mat){const c=document.createElement('canvas');c.width=512;c.height=256;const a=c.getContext('2d');a.fillStyle='#101c2e';a.fillRect(0,0,512,256);a.font='bold 18px monospace';a.fillStyle='#92dbd1';a.fillText((UI.screens[kind]||'总部数据')+' / 演示',18,30);a.fillStyle='#263c53';a.fillRect(15,42,482,2);
if(kind==='market'){for(let i=0;i<28;i++){const v=125+Math.sin(i*.6)*40-i*1.2;a.strokeStyle=i%3?'#69d7b4':'#d78c98';a.beginPath();a.moveTo(27+i*17,v-20);a.lineTo(27+i*17,v+25);a.stroke();a.fillStyle=a.strokeStyle;a.fillRect(23+i*17,v,8,i%3?15:-15)}a.fillStyle='#84a0bb';a.fillText('风险监控 / 模拟数据',18,235)}
else if(kind==='code'){a.font='14px monospace';for(let i=0;i<11;i++){a.fillStyle=['#92b6e0','#c5b0e5','#7ed0ae'][i%3];a.fillText((i+1)+'  '+['任务处理流程 {','  等待任务队列;','  返回分析结果;','} // 本地演示'][i%4],18,65+i*16)}}
else if(kind==='editor'){a.fillStyle='#e1e1d3';a.fillRect(85,50,315,190);a.fillStyle='#405165';a.fillRect(105,68,170,12);for(let j=0;j<13;j++)a.fillRect(105,95+j*9,230-(j%3)*27,3)}
else if(kind==='resources'){for(let j=0;j<4;j++){a.fillStyle='#aabccf';a.fillText(['CPU','内存','磁盘','网络'][j],20,82+j*42);a.fillStyle='#263c53';a.fillRect(90,65+j*42,360,16);a.fillStyle='#79c6b4';a.fillRect(90,65+j*42,90+j*49,16)}}
else{for(let j=0;j<4;j++){a.fillStyle='#284056';a.fillRect(18,56+j*46,100,36);a.fillStyle='#aac5d4';a.fillRect(132,58+j*46,310-j*25,5);a.fillStyle='#617d96';a.fillRect(132,71+j*46,330,3);a.fillRect(132,80+j*46,290,3)}}const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;mat=new T.MeshStandardMaterial({map:tex,emissive:0xffffff,emissiveMap:tex,emissiveIntensity:.4,roughness:.5});screensCache.set(key,mat)}
cube(parent,x,y,z,w+.08,h+.08,.08,'#182a3c');const mesh=new T.Mesh(new T.PlaneGeometry(w,h),mat);mesh.position.set(x,y,z+.045);parent.add(mesh);return mesh;
}
function specializeDesk(r,x,z,i){const kind={trading:'market',engineering:'code',research:'news',content:'editor',infrastructure:'resources',executive:'resources'}[r.style]||'news';display(building,x,1.28,z-.214,.75,.42,kind);if(['trading','engineering'].includes(r.style)){display(building,x+.62,1.3,z-.17,.48,.42,kind);cube(building,x+.62,1.03,z-.17,.04,.25,.05,'#899eab')}
if(r.style==='executive'){cube(building,x,.86,z+.02,2.1,.05,1.03,'#756046');cube(building,x-.7,.96,z+.2,.28,.02,.22,'#d5c7a7')}
if(r.style==='infrastructure')cube(building,x+.64,.96,z+.18,.24,.08,.2,'#bd9e64');
}
function decorateRoom(r,g){
const panel=(kind,w=r.w-1,h=1)=>display(g,0,1.9,-r.d/2+.13,w,h,kind);
if(r.style==='trading'){panel('market',r.w-1,1.35);cube(g,r.w/2-.42,.65,.25,.45,1.3,.7,'#26394e');display(g,r.w/2-.42,1.48,.25,.45,.4,'resources')}
if(r.style==='research'){panel('news',r.w-1,.85);for(let i=0;i<3;i++){cube(g,-r.w/2+.28,.6+i*.38,.7,.42,.08,1.8,'#8c8070');for(let j=0;j<7;j++)cube(g,-r.w/2+.28,.76+i*.38,.05+j*.21,.25,.23,.13,['#9ba99e','#b69e78','#6d879c'][j%3])}}
if(r.style==='engineering'){cube(g,r.w/2-.13,1.45,0,.08,1.1,2,'#d1d5c8');for(let i=0;i<5;i++)cube(g,r.w/2-.075,1.1+i*.14,-.6+i*.2,.02,.04,.6,'#4e8f8d');cube(g,-r.w/2+.5,.65,.6,.7,1.3,1.2,'#344854');for(let j=0;j<3;j++){cube(g,-r.w/2+.5,1.4,.3+j*.3,.45,.15,.2,'#82ada5');cube(g,-r.w/2+.5,1.52,.3+j*.3,.12,.09,.1,'#c1a972')}}
if(r.style==='content'){panel('editor',2.6,1);const x=r.w/2-1.05,z=.2;cube(g,x,1.2,z,.08,2.2,.08,'#3a4554');cube(g,x,1.9,z,.6,.4,.35,'#263748');cube(g,x,1.9,z+.25,.24,.24,.2,'#7497a7');for(const dx of [-.7,.7]){cube(g,x+dx,1.1,1.1,.04,2,.04,'#4d5965');cube(g,x+dx,1.95,1.1,.42,.55,.12,'#e7ddc3')}cube(g,-1.1,.65,1.15,.06,.8,.06,'#536676');cube(g,-1.1,1.08,1.15,.15,.25,.15,'#283a48')}
if(r.style==='infrastructure'){for(const x of [-1.6,0,1.6]){const z=r.d/2-.5;obstacles.push({x:r.x+x,z:r.z+z,w:1.3,d:1.15});cube(g,x,1.05,z,.82,2.1,.7,'#1b2c3e');for(let j=0;j<8;j++){cube(g,x,.2+j*.24,z+.37,.68,.17,.04,'#40576a');cube(g,x+.25,.2+j*.24,z+.4,.04,.04,.015,'#6bdfbd')}}panel('resources',2,.7);for(let i=0;i<4;i++){cube(g,-r.w/2+.15,1.1+i*.22,.3,.15,.13,1,'#a9bac4')}cube(g,0,2.65,0,r.w-1,.18,.45,'#a3b2b8')}
if(r.style==='executive'){panel('resources',3.3,.85);cube(g,-r.w/2+.1,1.3,0,.12,1.8,r.d-.8,'#655949');for(let i=0;i<6;i++)cube(g,-r.w/2+.18,1.25,-1+i*.4,.08,1.4,.08,'#a18c68')}
if(r.style==='cafe'){cube(g,0,.55,1,r.w-1,1.1,.6,'#8e7d68');cube(g,-.8,1.3,1,.6,.4,.4,'#273c4b');cube(g,.8,1.2,1,.7,.2,.4,'#bdc9cb')}
if(r.style==='monitor')panel('resources',r.w-1,1.2);
}

function manageSeats(){let d=document.querySelector('#seat-editor');if(!d){d=document.createElement('dialog');d.id='seat-editor';document.body.append(d)}d.innerHTML='<h2>成员与工位</h2><p>工位按部门匹配，同部门可交换座位。</p>';for(const m of window.officeMembers()){const label=document.createElement('label');label.textContent=m.name+' · '+window.officeDepartments()[m.dept];const select=document.createElement('select');select.setAttribute('aria-label',m.name+'的工位');for(const st of [...floorGroups.values()].flatMap(g=>g.userData.stations).filter(s=>s.dept===m.dept)){const o=document.createElement('option');o.value=st.id;o.textContent=window.buildingData.floors.find(f=>f.id===st.floorId).name+' / '+roomGroups.get(st.roomId).room.name+' / '+(Number(st.id.split('-').at(-1))+1);select.append(o)}select.value=window.buildingData.assignments[m.id];select.onchange=()=>{const old=window.buildingData.assignments[m.id],other=Object.keys(window.buildingData.assignments).find(id=>id!==String(m.id)&&window.buildingData.assignments[id]===select.value);if(other)window.buildingData.assignments[other]=old;window.buildingData.assignments[m.id]=select.value;saveBuilding();rebuildFloors();selectFloor(activeFloor);d.close()};label.append(select);d.append(label)}const name=document.createElement('input');name.placeholder='新部门名称';name.setAttribute('aria-label','新部门名称');d.append(name);const add=document.createElement('button');add.textContent='创建新部门';add.onclick=()=>{try{window.createOfficeDepartment(name.value);d.close();chooseOfficeFloor()}catch(e){name.setCustomValidity(e.message);name.reportValidity()}};d.append(add);const close=document.createElement('button');close.textContent='关闭';close.onclick=()=>d.close();d.append(close);d.showModal()}


function glassPanel(g,x,z,w,d){const m=new T.Mesh(geo,new T.MeshPhysicalMaterial({color:'#a2c4cb',transparent:true,opacity:.17,roughness:.2,metalness:.12,depthWrite:false}));m.position.set(x,1.3,z);m.scale.set(w,2.6,d);g.add(m);cube(g,x,2.62,z,w+.03,.045,d+.03,'#a7b7bb');cube(g,x,.06,z,w+.03,.06,d+.03,'#7a8f99');for(const side of [-1,1])cube(g,x+(w>d?w*.5*side:0),1.3,z+(d>w?d*.5*side:0),.045,2.6,.045,'#8da4ae')}
function executiveDesk(x,z){obstacles.push({x,z,w:3.3,d:1.65});cube(building,x,.87,z,3,.16,1.25,'#705542');cube(building,x,.98,z,2.85,.04,1.15,'#a38b68');for(const dx of [-1.05,1.05])cube(building,x+dx,.43,z,.65,.85,1,'#3f4a4b');cube(building,x,.99,z+.25,1.15,.02,.45,'#354b48');display(building,x+.55,1.3,z-.3,.8,.42,'resources');cube(building,x-.9,1.02,z+.2,.25,.06,.3,'#c7bda4');const chair=new T.Group();chair.position.set(x,0,z+1);cube(chair,0,.52,0,.66,.15,.6,'#263d3d');cube(chair,0,1,.25,.68,.88,.18,'#324a48');for(const side of [-1,1])cube(chair,side*.38,.73,0,.1,.1,.55,'#9a8a6e');cube(chair,0,.25,0,.08,.5,.08,'#8e9d9d');building.add(chair);stations.push({x,z:z+1,deskZ:z,dept:0,chair})}
function architectureDetails(r,g){
if(['executive','lounge'].includes(r.style)){for(let i=0;i<r.w;i+=.25)cube(g,-r.w/2+i,1.5,-r.d/2+.07,.06,2.1,.09,'#7c6c55')}
if(r.style==='executive'){cube(g,-2,.35,1.2,.95,.65,.85,'#707d72');cube(g,1.8,.35,1.2,.95,.65,.85,'#707d72');cube(g,0,.4,1.3,1.2,.1,.65,'#b7a686')}
if(r.style==='assistant'){cube(g,-r.w/2+.15,.8,.4,.3,1.6,1.3,'#99a7a5');cube(g,-r.w/2+.33,1,.4,.035,.04,1,'#526f74')}
if(r.style==='monitor'){for(const x of [-2,0,2]){cube(g,x,.72,-.05,1.6,.16,.8,'#394f5e');display(g,x,1.1,-.22,1.1,.45,'resources');cube(g,x,.84,.15,.75,.04,.25,'#81979c');cube(g,x,.4,1,.5,.7,.55,'#314656')}cube(g,0,.15,.4,r.w-1,.03,2.6,'#344958')}
if(r.style==='meeting'){cube(g,0,.86,0,2.8,.04,.8,'#455b63');for(const x of [-.8,.8])cube(g,x,.94,0,.36,.1,.23,'#bbc5c2');cube(g,0,2.7,0,r.w-1,.08,.25,'#e3d9ba')}
if(r.style==='engineering'){cube(g,0,.86,.65,r.w-1,.09,.65,'#8d9a8c');cube(g,0,1,.65,.55,.2,.35,'#435c64');for(const x of [-1.3,1.3])cube(g,x,.45,1.2,.5,.7,.5,'#64797d')}
if(r.style==='research'){cube(g,r.w/2-.38,.65,.6,.48,1.3,1.3,'#697776')}
const lamp=cube(g,0,2.85,-.3,Math.min(r.w-1,3.5),.08,.18,'#d3d6c4');const glow=new T.PointLight(['executive','lounge'].includes(r.style)?0xffddb0:0xc3e4ef,3,5,2);glow.position.set(0,2.5,-.3);g.add(glow);
}


function executiveComposition(r,g){
if(r.style==='command'){
// Annular extruded countertop: genuine curved volume, not a row of office desks.
const shape=new T.Shape(),outer=2.5,inner=1.55,start=-1.15,end=1.15;for(let i=0;i<=40;i++){const a=start+(end-start)*i/40,x=Math.sin(a)*outer,z=Math.cos(a)*outer;i?shape.lineTo(x,z):shape.moveTo(x,z)}for(let i=40;i>=0;i--){const a=start+(end-start)*i/40;shape.lineTo(Math.sin(a)*inner,Math.cos(a)*inner)}shape.closePath();const mesh=new T.Mesh(new T.ExtrudeGeometry(shape,{depth:.18,bevelEnabled:true,bevelSegments:1,steps:1,bevelSize:.04,bevelThickness:.035}),material('#405969'));mesh.rotation.x=Math.PI/2;mesh.position.set(0,.96,.1);mesh.castShadow=true;mesh.receiveShadow=true;g.add(mesh);
for(const a of [-.9,-.45,0,.45,.9]){const seat=new T.Group();seat.position.set(Math.sin(a)*2.12,0,Math.cos(a)*2.12+.1);seat.rotation.y=-a;g.add(seat);cube(seat,0,.42,0,.14,.75,.25,'#283f51');display(seat,0,1.15,-.1,.7,.43,'resources');cube(seat,0,.88,.17,.6,.025,.17,'#9aaead');cube(seat,0,.43,.8,.52,.7,.55,'#294859')}
for(const [i,x]of [-1.8,0,1.8].entries()){const panel=display(g,x,2.03,-r.d/2+.2,1.65,1.6,i===1?'resources':'news');}
cube(g,0,.15,1.25,5.3,.035,4.4,'#263d4c');for(const x of [-2.1,2.1]){cube(g,x,.8,-2.6,.5,1.6,.8,'#243c4b');for(let j=0;j<5;j++)cube(g,x,.35+j*.23,-2.17,.3,.04,.02,'#69cbb3')}
cube(g,0,2.75,-4.7,5.2,.07,.16,'#b7d1d1');
}
if(r.style==='executive-lounge'){
cube(g,-2,.46,0,3.1,.55,.9,'#526d67');cube(g,-2,.9,-.4,3.1,.55,.15,'#657e73');for(const x of [-3.55,-.45])cube(g,x,.68,0,.15,.4,1,'#849184');cube(g,-2,.4,.85,1.5,.1,.65,'#b9a784');cube(g,-2,.15,.25,4,.02,2.6,'#5f655d');
cube(g,2.3,.74,0,2.5,.16,1.15,'#947a57');for(const x of [1.6,3])for(const z of [-1,1]){cube(g,x,.44,z,.55,.7,.5,'#53666a')}glassPanel(g,.15,0,.065,2.7);cube(g,2.3,2.8,0,2.3,.08,.2,'#e0d4b4');
}
if(r.style==='assistant'){cube(g,-r.w/2+.17,.6,1.1,.25,1.2,1,'#566e75');display(g,0,1.7,-r.d/2+.15,1.9,.45,'resources')}
}
initEditor({data:()=>window.buildingData,save:()=>{saveBuilding();localStorage.setItem('laserpen-floor1-approved-by','editor');localStorage.setItem('laserpen-floor1-approved',JSON.stringify(window.buildingData.floors.find(f=>f.id==='floor-1')||null))},rebuild:rebuildKeep,selectFloor,isLuxe,ensureLuxe:f=>{if(commandView!=='luxe')setCommandView('luxe')},get camera(){return camera},controls,canvas,floorGroup:id=>floorGroups.get(id),uid:()=>crypto.randomUUID(),departments:()=>window.officeDepartments(),navigation:()=>navigation(),agentsOn:id=>[...agents.values()].some(a=>a.floorId===id)});window.hqEditor={open:id=>editBuilding(id),moveRoomBy,close:closeEditor,screenOf:(x,z)=>{const g=floorGroups.get(activeFloor);const v=new T.Vector3(x,(g?.position.y||0)+.05,z).project(camera);const r=canvas.getBoundingClientRect();return {x:r.left+(v.x+1)/2*r.width,y:r.top+(1-v.y)/2*r.height}}};
initBuilding();window.dispatchEvent(new Event('hq-ready'));document.querySelector('#motion').textContent=UI.engine;requestFrame();
const compare=document.createElement('div');compare.classList.add('admin-only');compare.style.cssText='position:absolute;left:20px;top:70px;z-index:5;display:flex;gap:5px;align-items:center';compare.innerHTML='<button id="command-old">旧版</button><button id="command-v2">V2 指挥室</button><button id="command-business">02 商务样板</button><button id="command-luxe" title="1F + 2F 统一精装风格">精装版（全楼）</button><span id="command-load" style="font-size:10px;color:#8ac4b4">GLB 正在加载…</span>';document.querySelector('.scene').append(compare);
function markView(v){document.querySelector('#command-old').style.borderColor=v==='old'?'#64d7b8':'';document.querySelector('#command-v2').style.borderColor=v==='v2'?'#64d7b8':'';document.querySelector('#command-business').style.borderColor=v==='business02'?'#64d7b8':'';document.querySelector('#command-luxe').style.borderColor=v==='luxe'?'#64d7b8':'';document.querySelector('#command-load').textContent=v==='luxe'?'精装版 · 程序化组件 + PBR':v==='business02'?'02号 · 二层整体 GLB':v==='v2'?'已加载真实 GLB 模型':'原有程序几何体'}
markView(commandView);
function setCommandView(v){if(v!=='luxe'&&editorOpen())closeEditor();if(v==='v2'&&!commandAsset)return;if(v==='business02'&&!modernFloorAsset)return;commandView=v;localStorage.setItem('laserpen-command-view',v);rebuildFloors();for(const [i,f]of window.buildingData.floors.entries()){const g=floorGroups.get(f.id);g.visible=activeFloor==='all'||activeFloor===f.id;g.position.y=activeFloor==='all'?i*3.35:0}markView(v);return;document.querySelector('#command-old').style.borderColor=v==='old'?'#64d7b8':'';document.querySelector('#command-v2').style.borderColor=v==='v2'?'#64d7b8':'';document.querySelector('#command-business').style.borderColor=v==='business02'?'#64d7b8':'';document.querySelector('#command-load').textContent=v==='business02'?'02号 · 二层整体 GLB':v==='v2'?'已加载真实 GLB 模型':'原有程序几何体';}
const optionalAssets={
 v2:{url:'./assets/command-v2/command-room.glb',get:()=>commandAsset,set:value=>{commandAsset=value;}},
 business02:{url:'./assets/business02/business02-floor.glb',get:()=>modernFloorAsset,set:value=>{modernFloorAsset=value;}}
};
let viewRequest=0;
function chooseView(view){
 const request=++viewRequest,asset=optionalAssets[view];
 if(!asset||asset.get()){setCommandView(view);return;}
 document.querySelector('#command-load').textContent='正在加载场景模型…';
 new GLTFLoader().load(asset.url,gltf=>{asset.set(gltf.scene);if(request===viewRequest)setCommandView(view);},undefined,()=>{
  if(request===viewRequest)document.querySelector('#command-load').textContent='场景模型加载失败';
 });
}
for(const [id,view] of [['old','old'],['v2','v2'],['business','business02'],['luxe','luxe']])document.querySelector('#command-'+id).onclick=()=>chooseView(view);
if(optionalAssets[commandView])chooseView(commandView);
if(!compact&&localStorage.getItem('laserpen-post')==='on')window.hqPost(true);

// Keep editing tools available for agent-led maintenance.
window.hqSetEditing = enabled => { document.documentElement.classList.toggle("hq-editing", !!enabled); if (!enabled) closeEditor(); };
