// One fitted directional depth map, shared by the office and nearby landscape.
// Scheduled inside the existing render loop: dynamic actors are never stuck on the startup shadow.
import * as T from 'three';
export function createSunShadows(scene,renderer,sun,compact,campus){
 const trees=campus.children.filter(n=>n.userData.outdoor),bounds=new T.Box3(),point=new T.Vector3(),previous=new T.Vector3(NaN,NaN,NaN),previousTarget=new T.Vector3(NaN,NaN,NaN);
 const resolution=Math.min(renderer.capabilities.maxTextureSize,compact?2048:4096);
 sun.shadow.mapSize.set(resolution,resolution);sun.shadow.normalBias=.018;sun.shadow.bias=-.00008;sun.shadow.radius=2;
 let dirty=true,last=0,updates=0,fitCount=0;
 function fit(){
  const target=sun.target.getWorldPosition(new T.Vector3()),direction=sun.position.clone().sub(target).normalize();sun.position.copy(target).addScaledVector(direction,120);sun.updateMatrixWorld(true);sun.target.updateMatrixWorld(true);
  bounds.set(new T.Vector3(-14,-.7,-9),new T.Vector3(14,4.5,9));
  if(campus.visible)for(const tree of trees){const box=new T.Box3().setFromObject(tree);bounds.union(box);for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){const t=Math.max(0,y+.66)/Math.max(.2,direction.y);bounds.expandByPoint(new T.Vector3(x-direction.x*t,-.66,z-direction.z*t));}}
  sun.shadow.updateMatrices(sun);const lightBounds=new T.Box3();for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z])lightBounds.expandByPoint(point.set(x,y,z).applyMatrix4(sun.shadow.camera.matrixWorldInverse));
  const c=sun.shadow.camera,pad=2,halfX=(lightBounds.max.x-lightBounds.min.x)/2+pad,halfY=(lightBounds.max.y-lightBounds.min.y)/2+pad;
  const snap=(v,extent)=>Math.round(v/(extent*2/resolution))*(extent*2/resolution),cx=snap((lightBounds.min.x+lightBounds.max.x)/2,halfX),cy=snap((lightBounds.min.y+lightBounds.max.y)/2,halfY);
  Object.assign(c,{left:cx-halfX,right:cx+halfX,bottom:cy-halfY,top:cy+halfY,near:Math.max(.1,-lightBounds.max.z-pad),far:-lightBounds.min.z+pad});c.updateProjectionMatrix();sun.shadow.updateMatrices(sun);
  previous.copy(sun.position);previousTarget.copy(sun.target.position);fitCount++;dirty=true;
 }
 return{invalidate(){dirty=true;previous.set(NaN,NaN,NaN)},update(now,dynamic,lodChanged){
  if(!previous.equals(sun.position)||!previousTarget.equals(sun.target.position))fit();
  if(lodChanged)dirty=true;
  if(dirty||(dynamic&&now-last>=(compact?166:83))){renderer.shadowMap.needsUpdate=true;last=now;updates++;dirty=false;}
 },diagnostics(){const c=sun.shadow.camera;return{resolution,range:{left:c.left,right:c.right,top:c.top,bottom:c.bottom,near:c.near,far:c.far},bounds:{min:bounds.min.toArray(),max:bounds.max.toArray()},intervalMs:compact?166:83,updates,fitCount};}};
}
