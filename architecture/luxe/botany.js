// Original botanical meshes/textures. Closed curved leaves attached to tapered branching shoots.
// No billboards, foliage cards, downloaded assets or additional animation loop.
import * as T from 'three';
import {mergeGeometries} from '../../vendor/utils/BufferGeometryUtils.js';
const cache=new Map();
function memo(key,fn){if(!cache.has(key))cache.set(key,fn());return cache.get(key)}
const Y=new T.Vector3(0,1,0),world=new T.Vector3();
function leafGeometry(length,width,detail){return memo(`leaf-${length}-${width}-${detail}`,()=>{
 const rows=detail===0?8:detail===1?4:2,cols=detail===0?4:detail===1?2:1,positions=[],uv=[],indices=[];
 // Thickness is subpixel at the two distant LODs. A curved double-sided
 // blade keeps the same leaf outline there without rendering its rim twice.
 const layers = detail === 0 ? [1,-1] : [1];
 for(const side of layers)for(let r=0;r<=rows;r++)for(let c=0;c<=cols;c++){
  const t=r/rows,u=c/cols*2-1,shape=Math.pow(Math.max(.001,Math.sin(Math.PI*t)),.72)*(1+.05*Math.sin(t*35));
  positions.push(u*width*.5*shape,t*length,Math.sin(t*Math.PI)*length*.10+u*u*width*.13+side*.0012*length);
  uv.push(c/cols,t);
 }
 const stride=cols+1,layer=(rows+1)*stride;
 for(let side=0;side<layers.length;side++)for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
  const a=side*layer+r*stride+c,b=a+1,d=a+stride,e=d+1;
  if(!side)indices.push(a,b,d,b,e,d);else indices.push(a,d,b,b,d,e);
 }
 if (layers.length === 2) {
 const edge=[];for(let c=0;c<=cols;c++)edge.push(c);for(let r=1;r<=rows;r++)edge.push(r*stride+cols);for(let c=cols-1;c>=0;c--)edge.push(rows*stride+c);for(let r=rows-1;r>0;r--)edge.push(r*stride);
 for(let i=0;i<edge.length;i++){const a=edge[i],b=edge[(i+1)%edge.length];indices.push(a,a+layer,b,b,a+layer,b+layer);}
 }
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();return g;
 });}
function leafMaps(){return memo('leaf-maps',()=>{
 const c=document.createElement('canvas');c.width=256;c.height=512;const a=c.getContext('2d'),g=a.createLinearGradient(0,0,256,0);g.addColorStop(0,'#50723d');g.addColorStop(.45,'#7f9b5a');g.addColorStop(.5,'#99ae70');g.addColorStop(.55,'#7f9b5a');g.addColorStop(1,'#496b38');a.fillStyle=g;a.fillRect(0,0,256,512);
 a.strokeStyle='#a7b681';a.lineWidth=2;a.beginPath();a.moveTo(128,0);a.bezierCurveTo(132,170,122,350,128,512);a.stroke();
 for(let y=38;y<490;y+=29)for(const s of [-1,1]){a.strokeStyle='rgba(187,199,147,.38)';a.lineWidth=1.2;a.beginPath();a.moveTo(128,y);a.quadraticCurveTo(128+s*47,y+22,128+s*121,y+48);a.stroke();}
 const color=new T.CanvasTexture(c);color.colorSpace=T.SRGBColorSpace;color.anisotropy=8;
 const relief=c.cloneNode();relief.width=256;relief.height=512;const r=relief.getContext('2d');r.fillStyle='#909090';r.fillRect(0,0,256,512);r.strokeStyle='#bbbbbb';r.lineWidth=3;r.beginPath();r.moveTo(128,0);r.lineTo(128,512);r.stroke();for(let y=38;y<490;y+=29)for(const s of [-1,1]){r.lineWidth=1;r.strokeStyle='#a5a5a5';r.beginPath();r.moveTo(128,y);r.quadraticCurveTo(128+s*47,y+22,128+s*121,y+48);r.stroke();}
 const bump=new T.CanvasTexture(relief);bump.anisotropy=8;return{color,bump};
 });}
function foliageMaterial(closed){return memo('foliage-material-'+closed,()=>{const maps=leafMaps();return new T.MeshPhysicalMaterial({map:maps.color,bumpMap:maps.bump,bumpScale:.001,roughness:.7,metalness:0,clearcoat:.12,clearcoatRoughness:.6,side:closed?T.FrontSide:T.DoubleSide,shadowSide:closed?T.FrontSide:T.DoubleSide,envMapIntensity:.18});});}
function trunkMaterial(){return memo('trunk-material',()=>{const c=document.createElement('canvas');c.width=256;c.height=512;const a=c.getContext('2d'),im=a.createImageData(256,512);let seed=61;for(let y=0;y<512;y++)for(let x=0;x<256;x++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const ridge=Math.sin(x*.24+Math.sin(y*.015+x*.012)*1.5)*10+Math.sin(x*.71+y*.009)*5,noise=((seed>>>24)/255-.5)*9,i=(y*256+x)*4;im.data[i]=110+ridge+noise;im.data[i+1]=98+ridge+noise;im.data[i+2]=77+ridge+noise;im.data[i+3]=255;}a.putImageData(im,0,0);const map=new T.CanvasTexture(c);map.wrapS=map.wrapT=T.RepeatWrapping;map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;return new T.MeshStandardMaterial({map,bumpMap:map,bumpScale:.006,roughness:.95,metalness:0,envMapIntensity:.08});});}
function branchGeometry(points,r0,r1,segments=8,sides=8){
 const curve=new T.CatmullRomCurve3(points),frames=curve.computeFrenetFrames(segments,false),p=[],uv=[],ix=[];
 for(let j=0;j<=segments;j++){const t=j/segments,v=curve.getPointAt(t),radius=T.MathUtils.lerp(r0,r1,t);
  for(let k=0;k<=sides;k++){const a=k/sides*Math.PI*2,r=radius*(1+.045*Math.sin(a*5+t*17));p.push(v.x+r*(Math.cos(a)*frames.normals[j].x+Math.sin(a)*frames.binormals[j].x),v.y+r*(Math.cos(a)*frames.normals[j].y+Math.sin(a)*frames.binormals[j].y),v.z+r*(Math.cos(a)*frames.normals[j].z+Math.sin(a)*frames.binormals[j].z));uv.push(k/sides,t*4);}
 }
 for(let j=0;j<segments;j++)for(let k=0;k<sides;k++){const a=j*(sides+1)+k,b=a+sides+1;ix.push(a,a+1,b,a+1,b+1,b);}
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(ix);g.computeVertexNormals();return g.toNonIndexed();
}
export function createBotanicalPlant(parent,x,z,{size=1,kind='broad',seed=1,outdoor=false}={},material){
 const root=new T.Group();root.position.set(x,0,z);root.scale.setScalar(size);root.userData.plant=true;root.userData.outdoor=outdoor;parent.add(root);
 let state=seed>>>0;const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296};
 const geometries=[],shoots=[],base=outdoor?0:.4,tree=outdoor||kind==='tall';
 const branch=(a,b,r0,r1,bend=.02)=>{const mid=a.clone().lerp(b,.48).add(new T.Vector3((random()-.5)*bend,bend,(random()-.5)*bend));geometries.push(branchGeometry([a,mid,b],r0,r1,r0>.02?12:6,r0>.02?10:6));};
 if(!outdoor){const pot=new T.Mesh(memo('pot',()=>new T.LatheGeometry([[.12,0],[.15,.015],[.20,.37],[.205,.41],[.193,.425],[.183,.41],[.175,.36]].map(v=>new T.Vector2(...v)),40)),material('potWhite'));pot.castShadow=pot.receiveShadow=true;root.add(pot);const soil=new T.Mesh(memo('soil',()=>new T.CylinderGeometry(.176,.176,.015,32)),material('soil'));soil.position.y=.385;root.add(soil);}
 if(tree){
  const lean=(random()-.5)*.14,height=outdoor?1.85+random()*.26:1.55+random()*.18;
  const trunk=[new T.Vector3(0,base,0),new T.Vector3(lean*.4,base+.5,.025),new T.Vector3(lean,base+height*.72,-.025)];geometries.push(branchGeometry(trunk,outdoor?.055:.026,.012,16,12));
  const leader=new T.Vector3(lean*.8,base+height,.02);branch(trunk[2],leader,.012,.001,.04);
  for(let n=0;n<(outdoor?20:8);n++){const t=n/(outdoor?20:8),a=n*2.39996,p=trunk[2].clone().lerp(leader,t),q=p.clone().add(new T.Vector3(Math.sin(a)*(.12+random()*.18),.03+random()*.08,Math.cos(a)*(.12+random()*.18)));branch(p,q,.003,.0005,.01);shoots.push([p,q]);}
  const count=5+(seed%3),spread=outdoor?.58+random()*.10:.4;
  for(let i=0;i<count;i++){
   const a=i*2.39996+random()*.4,start=trunk[0].clone().lerp(trunk[2],.48+i/count*.36),tip=new T.Vector3(Math.sin(a)*spread,base+height*(.75+random()*.19),Math.cos(a)*spread*(.75+random()*.4));branch(start,tip,.019,.003,.05);
   for(let t=0;t<4;t++){const angle=a+(t-1.5)*.65,from=tip.clone().add(new T.Vector3(0,-.035*t,0)),to=from.clone().add(new T.Vector3(Math.sin(angle)*(.12+random()*.10),.03+random()*.10,Math.cos(angle)*(.12+random()*.10)));branch(from,to,.0025,.0005,.01);shoots.push([from,to]);}
   for(let j=0;j<4;j++){
    const t=.38+j*.16,a2=a+(j%2?1:-1)*(.5+random()*.55),p=start.clone().lerp(tip,t),q=p.clone().add(new T.Vector3(Math.sin(a2)*(.20+random()*.12),.05+random()*.17,Math.cos(a2)*(.20+random()*.12)));branch(p,q,.006,.0018,.025);shoots.push([p.clone().lerp(q,.65),q]);
    for(let k=0;k<5;k++){const p2=p.clone().lerp(q,.2+k*.17),a3=a2+(k%2?-1:1)*(.45+random()*1.1),q2=p2.clone().add(new T.Vector3(Math.sin(a3)*(.14+random()*.13),-.04+random()*.18,Math.cos(a3)*(.14+random()*.13)));branch(p2,q2,.0023,.0006,.006);shoots.push([p2,q2]);}
   }
  }
  if(outdoor)for(let i=0;i<5;i++){const a=i*1.256;branch(new T.Vector3(Math.sin(a)*.12,.005,Math.cos(a)*.12),new T.Vector3(0,.22,0),.012,.02,0);}
 }else{
  for(let i=0;i<12;i++){const a=i*2.4,h=.58+random()*.58,p=new T.Vector3(0,base,0),q=new T.Vector3(Math.sin(a)*.16,h,Math.cos(a)*.16);branch(p,q,.006,.002,.02);shoots.push([q.clone().add(new T.Vector3(0,-.02,0)),q.clone().add(new T.Vector3(Math.sin(a)*.20,.16,Math.cos(a)*.20))]);}
 }
 const wood=mergeGeometries(geometries);for(const g of geometries)g.dispose();const bark=new T.Mesh(wood,tree?trunkMaterial():material('leaf3'));bark.castShadow=bark.receiveShadow=true;root.add(bark);
 const leaves=[];const perShoot=outdoor?38:tree?8:3;
 for(const [a,b]of shoots)for(let i=0;i<perShoot;i++){
  const t=.08+.9*(i+.25+random()*.5)/perShoot,stem=a.clone().lerp(b,t),along=b.clone().sub(a).normalize(),side=new T.Vector3(-along.z,.13,along.x).normalize().multiplyScalar(i%2?1:-1);
  const direction=side.multiplyScalar(.55+random()*.5).addScaledVector(along,.15+random()*.65).add(new T.Vector3(0,.17+random()*.28,0)).normalize();
  const width=new T.Vector3().crossVectors(direction,Y).normalize(),normal=new T.Vector3().crossVectors(width,direction).normalize(),basis=new T.Matrix4().makeBasis(width,direction,normal),q=new T.Quaternion().setFromRotationMatrix(basis);q.multiply(new T.Quaternion().setFromAxisAngle(Y,(random()-.5)*.9));
  // Leaves grow from shoots; no free-floating, randomly crossed cards. World leaf length stays botanical.
  const scale = .8 + random() * .4;
  const color = new T.Color().setHSL(.21+random()*.035,.22+random()*.11,.44+random()*.12);
  if (outdoor) {
    // New growth at the tip is lighter than the mature leaves near the stem.
    color.offsetHSL(-.012*t, .05, -.08 + .13*t);
  }
  leaves.push({stem,q,scale,color});
 }
 const lengths=outdoor?[.050,.029]:tree?[.095,.035]:[.35,.16],levels=[];
 for(let level=0;level<(tree?3:2);level++){
  const skip=[1,2,4][level],selected=leaves.filter((_,i)=>i%skip===0),geo=leafGeometry(...lengths,level),mesh=new T.InstancedMesh(geo,foliageMaterial(level===0),selected.length),matrix=new T.Matrix4();
  for(const [i,l]of selected.entries()){matrix.compose(l.stem,l.q,new T.Vector3().setScalar(l.scale*(outdoor?Math.sqrt(skip):level===2?1.6:level===1?1.16:1)));mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,l.color);}mesh.castShadow=mesh.receiveShadow=true;mesh.computeBoundingSphere();mesh.visible=level===0;mesh.name='botanical-leaves-lod-'+level;root.add(mesh);levels.push(mesh);
 }
 let current=0;
 root.userData.botany={seed,model:'hierarchical-closed-leaves-v2',outdoor,branchTriangles:wood.attributes.position.count/3,levels:levels.map((m,i)=>({level:i,leaves:m.count,triangles:m.geometry.index.count/3*m.count,geometry:m.geometry.uuid})),current:0};
 root.userData.updateLOD=camera=>{root.getWorldPosition(world);const distance=camera.position.distanceTo(world),coarse=matchMedia('(pointer:coarse)').matches;let next=distance<(outdoor?18:7)?0:distance<(outdoor?36:25)?1:levels.length-1;if(coarse&&outdoor&&distance>14)next=Math.max(next,1);if(next===current)return false;const boundary=Math.min(next,current)===0?(outdoor?18:7):(outdoor?36:25);if(!coarse&&Math.abs(distance-boundary)<boundary*.08)return false;levels[current].visible=false;levels[next].visible=true;current=next;root.userData.botany.current=current;return true;};
 return root;
}
