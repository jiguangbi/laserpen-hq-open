import * as T from 'three';
// This composition owns only 2F. Coordinates, bounds, stations and obstacles share world units.
export function executivePlan(){return {id:'floor-2',name:'2F 总经办',use:'行政与战略指挥',width:18,depth:13,executiveRevision:1,rooms:[
{id:'room-ceo',floorId:'floor-2',name:'CEO办公室',dept:0,memberIndex:0,capacity:1,style:'executive',shape:'polygon',x:-5,z:2,w:7.2,d:6.4,corridor:{x:-.6,z:1.5}},
{id:'room-assistant',floorId:'floor-2',name:'Grok Bot · 管理助理',dept:0,memberIndex:1,capacity:1,style:'assistant',shape:'alcove',x:-5,z:-3.9,w:7.2,d:3.6,corridor:{x:-.6,z:-1.2}},
{id:'room-command',floorId:'floor-2',name:'总部指挥中心',dept:null,style:'command',shape:'radial',x:3.8,z:-2.3,w:8.2,d:7},
{id:'room-lounge',floorId:'floor-2',name:'管理会议与会客区',dept:null,style:'executive-lounge',shape:'glass-lounge',x:3.7,z:3.7,w:8.2,d:4.2}]}}
export function buildExecutive(group,f,{cube,material,display,plant,glassPanel,commandGLB,modernFloor,luxe,renderer}){
if(modernFloor){const model=modernFloor.clone(true);model.name='BUSINESS02_COMPLETE_FLOOR_GLB';model.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;for(const m of (Array.isArray(o.material)?o.material:[o.material])){if(m.transparent)m.depthWrite=false}}});group.add(model);for(const [x,z]of [[-5,.2],[-5,-4.1],[3.9,-1],[4,4]]){const light=new T.PointLight(0xffdeb5,10,7,2);light.position.set(x,2.5,z);group.add(light)}const ss=[{id:'room-ceo-workstation-0',x:-5,z:1.35,deskZ:.2,dept:0,roomId:'room-ceo',rest:{x:-2.8,z:.2}},{id:'room-assistant-workstation-0',x:-4.8,z:-3.15,deskZ:-4.1,dept:0,roomId:'room-assistant',rest:{x:-2,z:-2.8}}].map(st=>({...st,floorId:f.id,group,chair:new T.Group()}));const obs=[];obs.bounds={x:8.5,z:5.9};obs.push({x:-5,z:.2,w:4.05,d:1.85},{x:-4.8,z:-4.1,w:2.8,d:1.5});const rr=new Map();for(const r of f.rooms){const g=new T.Group();g.position.set(r.x,0,r.z);group.add(g);rr.set(r.id,{group:g,floorId:f.id,room:r})}return {stations:ss,obstacles:obs,rooms:rr}}
const stations=[],obstacles=[],rooms=new Map();obstacles.bounds={x:8.5,z:5.9};
function floor(parent,points,y,color,thickness=.08){const shape=new T.Shape();points.forEach(([x,z],i)=>i?shape.lineTo(x,-z):shape.moveTo(x,-z));shape.closePath();const m=new T.Mesh(new T.ExtrudeGeometry(shape,{depth:thickness,bevelEnabled:false}),material(color));m.rotation.x=-Math.PI/2;m.position.y=y;m.castShadow=true;m.receiveShadow=true;parent.add(m);return m}
function block(x,z,w,d,h,c){cube(group,x,h/2,z,w,h,d,c);obstacles.push({x,z,w:w+.45,d:d+.45})}
function wall(ax,az,bx,bz,h,c){const dx=bx-ax,dz=bz-az,l=Math.hypot(dx,dz);const m=cube(group,(ax+bx)/2,h/2,(az+bz)/2,l,h,.18,c);m.rotation.y=-Math.atan2(dz,dx);obstacles.push({x:(ax+bx)/2,z:(az+bz)/2,w:Math.abs(dx)+.4,d:Math.abs(dz)+.4})}
function seat(parent,x,z,c='#3c5552',rotation=0){const g=new T.Group();g.position.set(x,0,z);g.rotation.y=rotation;parent.add(g);cube(g,0,.48,0,.66,.17,.62,c);cube(g,0,.96,.27,.67,.85,.18,c);for(const dx of [-.37,.37])cube(g,dx,.72,0,.09,.1,.53,'#a58e65');cube(g,0,.24,0,.08,.48,.08,'#829496');for(const rot of [0,Math.PI/2]){const m=cube(g,0,.05,0,.72,.07,.08,'#344955');m.rotation.y=rot}return g}
const outline=[[-9,-6.3],[8.2,-6.3],[9,-5.5],[9,3.9],[6.8,6.2],[-7.2,6.2],[-9,4.4]];floor(group,outline,-.05,'#64757d',.5);floor(group,outline,.015,'#8e9796',.06);
// Rear envelope: asymmetric archive wall and a command screen canopy.
wall(-8.9,-6.15,7.9,-6.15,2.65,'#253e52');wall(-8.9,-6.15,-8.9,-2,2.05,'#425766');for(let x=-8.5;x<8;x+=1.1){cube(group,x,1.5,-6.02,.95,2.15,.05,'#1f344b');cube(group,x,2.65,-5.93,1,.06,.12,'#a0b6bd')}
for(const [x,z]of [[-8.7,-6],[8.2,-5.8],[-7.1,5.8],[6.8,5.8]])cube(group,x,1.45,z,.24,2.9,.24,'#8b9fa8');
// CEO suite is front-left with a bevelled entrance, not a back-row workstation.
const ceo=f.rooms.find(r=>r.id==='room-ceo');floor(group,[[-8.5,-.7],[-2.8,-.7],[-1.4,.5],[-1.4,4.3],[-2.7,5.4],[-7.4,5.4],[-8.5,4.3]],.12,'#927553');
for(let x=-8.25;x<-2.8;x+=.25)cube(group,x,.17,2.1,.014,.01,5.55,'#b39b76');wall(-8.5,-.7,-2.8,-.7,2.35,'#4d453e');wall(-2.8,-.7,-1.4,.5,1.5,'#726959');
// Glass entry on suite's right edge has a true 1.5-unit opening toward the spine.
glassPanel(group,-1.4,3.3,.07,2.0);obstacles.push({x:-1.4,z:3.3,w:.5,d:2.3});cube(group,-1.4,2.2,1.4,.065,.065,1.8,'#a3b7b7');cube(group,-1.4,1.1,.55,.065,2.2,.065,'#a3b7b7');
for(let i=0;i<19;i++)cube(group,-8.2+i*.29,1.45,-.58,.07,2.0,.1,'#ac9470');
// Custom floating-wing executive desk, return cabinet and personal terminal.
block(-5,1,3.6,1.2,.78,'#3d4544');cube(group,-5,.87,1,3.85,.16,1.5,'#ac9064');cube(group,-5,.97,1,2.4,.025,.78,'#344d47');cube(group,-6.72,.61,1.65,.62,1.15,2.4,'#65523f');display(group,-4.35,1.27,.66,.95,.47,'resources');cube(group,-6.15,1,1.17,.34,.05,.4,'#ded4b7');const chair=seat(group,-5,2.18,'#233f38');stations.push({id:'room-ceo-workstation-0',x:-5,z:2.18,deskZ:1,dept:0,chair,floorId:f.id,roomId:ceo.id,group,rest:{x:-2.5,z:1.5}});
floor(group,[[-7.8,2.9],[-2.8,2.9],[-2.8,5],[-7.8,5]],.175,'#525b52',.025);for(const [x,rot]of [[-6.8,.3],[-3.5,-.3]])seat(group,x,3.8,'#8a9382',rot);cube(group,-5.1,.4,4.1,1.6,.12,.7,'#c2b08d');
for(let j=0;j<4;j++){cube(group,-8.15,.35+j*.5,1.5,.48,.065,2.2,'#4f4b43');for(let k=0;k<8;k++)cube(group,-8.1,.54+j*.5,.65+k*.24,.3,.3,.14,['#aeb5a5','#9d886b','#647e88'][k%3])}
// Assistant's sculpted corner console sits beside archive shelves, separate from CEO suite.
const as=f.rooms.find(r=>r.id==='room-assistant');floor(group,[[-8.4,-5.8],[-1.3,-5.8],[-1.3,-2.1],[-8.4,-2.1]],.09,'#798c8c');block(-4.8,-4.1,2.3,.75,.76,'#354d59');cube(group,-4.8,.85,-4.1,2.6,.13,.95,'#9caaa4');cube(group,-6,.85,-3.65,.7,.13,1.6,'#9caaa4');display(group,-4.8,1.23,-4.35,1.2,.45,'resources');const ac=seat(group,-4.8,-3.15,'#46636b');stations.push({id:'room-assistant-workstation-0',x:-4.8,z:-3.15,deskZ:-4.1,dept:0,chair:ac,floorId:f.id,roomId:as.id,group,rest:{x:-1.5,z:-1.2}});
for(let i=0;i<4;i++)cube(group,-7.8+i*.7,.65,-5.45,.6,1.2,.5,'#67766f');
if(commandGLB){const asset=commandGLB.clone(true);asset.name='V2_GLTF_COMMAND_ROOM';asset.position.set(3.8,.14,-2.3);asset.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;const materials=Array.isArray(o.material)?o.material:[o.material];for(const m of materials)if(m.transparent)m.depthWrite=false}});group.add(asset)}else{
// Command theatre: stepped plinth, continuous horseshoe desk and angled screen wall.
floor(group,[[.2,-5.8],[7.9,-5.8],[8.5,-5.2],[8.5,.1],[6.9,1.7],[1.6,1.7],[.2,.3]],.17,'#263e52');floor(group,[[.6,-5.45],[7.6,-5.45],[7.6,-3.7],[.6,-3.7]],.31,'#385269');
const center={x:4.3,z:-1.9};const shape=new T.Shape();for(let i=0;i<=50;i++){const a=-2.18+i*4.36/50;const x=Math.sin(a)*2.8,z=Math.cos(a)*2.2;i?shape.lineTo(x,z):shape.moveTo(x,z)}for(let i=50;i>=0;i--){const a=-2.18+i*4.36/50;shape.lineTo(Math.sin(a)*1.85,Math.cos(a)*1.38)}shape.closePath();const mesh=new T.Mesh(new T.ExtrudeGeometry(shape,{depth:.25,bevelEnabled:true,bevelSize:.04,bevelThickness:.03,bevelSegments:1,steps:1}),material('#566f7a'));mesh.rotation.x=Math.PI/2;mesh.position.set(center.x,1.05,center.z);mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);
for(const a of [-1.65,-.85,0,.85,1.65]){const pod=new T.Group();pod.position.set(center.x+Math.sin(a)*2.3,.17,center.z+Math.cos(a)*1.8);pod.rotation.y=-a;group.add(pod);display(pod,0,1.18,-.1,.84,.46,'resources');cube(pod,0,.91,.19,.65,.035,.2,'#b4c1bb');cube(pod,0,.45,0,.18,.8,.2,'#283e4e');seat(pod,0,.85,'#314957')}
for(const [x,angle,kind]of [[1.7,.22,'news'],[4.2,0,'resources'],[6.7,-.22,'news']]){const bank=new T.Group();bank.position.set(x,.28,-5.4);bank.rotation.y=angle;group.add(bank);display(bank,0,1.85,0,2.35,1.55,kind);display(bank,0,.68,.1,2.35,.4,'resources');cube(bank,0,2.78,0,2.5,.07,.35,'#b5c8c6')}
for(const x of [.8,7.8]){block(x,-3.2,.55,.7,1.45,'#213b4b');for(let j=0;j<6;j++)cube(group,x,.28+j*.18,-2.83,.34,.04,.025,'#7acbb2')}
}
// Meeting and hospitality bay: long chamfered table, complete chairs, low sofas and independent lighting.
floor(group,[[-.5,2.35],[7.8,2.35],[7.8,4.4],[6.5,5.8],[-.5,5.8]],.105,'#9a8b74');glassPanel(group,-.55,4.2,.065,3);glassPanel(group,3.3,2.25,4.6,.065);
const tablePoints=[[-1.7,-.55],[1.7,-.55],[1.9,-.3],[1.9,.3],[1.7,.55],[-1.7,.55],[-1.9,.3],[-1.9,-.3]].map(([x,z])=>[x+4.5,z+4]);floor(group,tablePoints,.88,'#aa906a',.14);for(const x of [3.3,5.7])for(const z of [3,5])seat(group,x,z,'#657779',z<4?Math.PI:0);cube(group,4.5,.97,4,.8,.04,.42,'#344e58');display(group,7.8,1.55,2.42,1.4,.75,'news');
cube(group,1,.48,4.5,1.8,.55,.8,'#6f8174');cube(group,1,.9,4.85,1.8,.5,.13,'#8c9a86');cube(group,1,.4,3.6,1.25,.1,.5,'#c3b594');
for(const [x,z,w,c]of [[-5,1,3.5,0xffdfb1],[4.3,-2,5,0xc0e0e9],[4.5,4,3.5,0xffe1bb]]){cube(group,x,2.9,z,w,.07,.13,'#d0d5c3');const light=new T.PointLight(c,4,5.5,2);light.position.set(x,2.6,z);group.add(light)}
for(const [x,z]of [[-8.1,-1.4],[-1,1.6],[7.5,1.6],[-7.8,4.8]])plant(x,z);
for(const r of f.rooms){const rg=new T.Group();rg.position.set(r.x,0,r.z);group.add(rg);rooms.set(r.id,{group:rg,floorId:f.id,room:r})}
return {stations,obstacles,rooms};
}
