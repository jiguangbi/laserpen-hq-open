// Original physical landscape surfaces, generated once and shared by all courtyard meshes.
import * as T from 'three';
const textures=new Map();
export function landscapeTexture(kind){if(textures.has(kind))return textures.get(kind);const c=document.createElement('canvas');c.width=c.height=512;const ctx=c.getContext('2d'),im=ctx.createImageData(512,512);let seed=279;
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
 const fields=[4,8,16].map(n=>({n,v:Float32Array.from({length:n*n},random)}));
 const noise=(x,y)=>{let v=0,w=.6;for(const f of fields){const fx=x*f.n,fy=y*f.n,ix=Math.floor(fx),iy=Math.floor(fy),a=fx-ix,b=fy-iy,s=a*a*(3-2*a),t=b*b*(3-2*b),get=(i,j)=>f.v[(j%f.n)*f.n+i%f.n];v+=((get(ix,iy)*(1-s)+get(ix+1,iy)*s)*(1-t)+(get(ix,iy+1)*(1-s)+get(ix+1,iy+1)*s)*t)*w;w*=.5;}return v;};
 const grass = kind === 'grass';
 const base = grass?[100,120,74]:[182,177,164];
 const variation = grass?[69,37,20]:[12,11,10];
 for (let y=0; y<512; y++) for (let x=0; x<512; x++) {
   const field = noise(x/512,y/512)-.5;
   const grain = (random()-.5)*(grass?18:9);

   // Variations in moisture shift turf between ochre and green.

   const i = (y*512+x)*4;
   for(let k=0;k<3;k++) im.data[i+k]=base[k]+field*variation[k]+grain;
   im.data[i+3]=255;
 }
 ctx.putImageData(im,0,0);
 if(kind==='grass'){for(let i=0;i<28000;i++){const x=random()*512,y=random()*512;ctx.strokeStyle=random()<.5?'rgba(165,180,107,.22)':'rgba(47,70,28,.2)';ctx.lineWidth=.4+random()*.5;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-1+random()*2,y-1-random()*3);ctx.stroke();}}
 else{ctx.strokeStyle='rgba(90,92,81,.22)';ctx.lineWidth=2;ctx.strokeRect(1,1,510,510);ctx.strokeStyle='rgba(235,233,219,.22)';ctx.lineWidth=1;ctx.strokeRect(3,3,506,506);}
 const map=new T.CanvasTexture(c);map.wrapS=map.wrapT=T.RepeatWrapping;map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;textures.set(kind,map);return map;
}
export function pavingMaterial(width,depth){const map=landscapeTexture('paver').clone();map.repeat.set(width/2,depth/2);return new T.MeshStandardMaterial({map,bumpMap:map,bumpScale:.009,color:'#eee9dc',roughness:.78,metalness:0});}
export function courtyardBuilding(parent,x,z,w,d,h,environment){
 const group=new T.Group();group.position.set(x,-.66,z);group.name='courtyard-pavilion';parent.add(group);
 const concrete=new T.MeshStandardMaterial({color:'#c8c9bd',roughness:.77}),metal=new T.MeshStandardMaterial({color:'#87918e',roughness:.36,metalness:.65}),glass=new T.MeshStandardMaterial({color:'#507982',roughness:.23,metalness:.32,envMap:environment,envMapIntensity:.4}),recess=new T.MeshStandardMaterial({color:'#505c5b',roughness:.85});
 const bins=new Map(),box=(m,s,p)=>{if(!bins.has(m))bins.set(m,[]);bins.get(m).push({s,p});};
 box(recess,[w-.45,h-.3,d-.45],[0,h/2,0]);
 const floors=Math.max(2,Math.round(h/3));
 for(let l=0;l<=floors;l++)box(concrete,[w+.3,.2,d+.3],[0,l*h/floors,0]);
 for(const sign of [-1,1]){
  for(let l=0;l<floors;l++){
   for(let n=0;n<Math.ceil(w/1.6);n++){const cell=w/Math.ceil(w/1.6),px=-w/2+cell*(n+.5);box(glass,[cell-.09,h/floors-.38,.06],[px,(l+.5)*h/floors,sign*d/2]);box(metal,[.055,h/floors-.12,.15],[px-cell/2,(l+.5)*h/floors,sign*(d/2+.025)]);}
   for(let n=0;n<Math.ceil(d/1.8);n++){const cell=d/Math.ceil(d/1.8),pz=-d/2+cell*(n+.5);box(glass,[.06,h/floors-.38,cell-.09],[sign*w/2,(l+.5)*h/floors,pz]);box(metal,[.15,h/floors-.12,.055],[sign*(w/2+.025),(l+.5)*h/floors,pz-cell/2]);}
  }
  box(concrete,[w+.3,.45,.18],[0,h+.23,sign*(d/2+.06)]);box(concrete,[.18,.45,d+.3],[sign*(w/2+.06),h+.23,0]);
 }
 box(metal,[6,.12,2.8],[0,2.5,d/2+1]);for(const sign of [-1,1])box(metal,[.10,2.4,.1],[sign*2.7,1.2,d/2+2]);
 box(concrete,[w*.35,.8,d*.23],[-w*.16,h+.4,-d*.17]);box(metal,[w*.36,.06,d*.24],[-w*.16,h+.82,-d*.17]);
 const geometry=new T.BoxGeometry(1,1,1),matrix=new T.Matrix4();for(const [mat,items]of bins){const mesh=new T.InstancedMesh(geometry,mat,items.length);for(const [i,item]of items.entries()){matrix.compose(new T.Vector3(...item.p),new T.Quaternion(),new T.Vector3(...item.s));mesh.setMatrixAt(i,matrix);}mesh.receiveShadow=true;mesh.computeBoundingSphere();group.add(mesh);}return group;
}
