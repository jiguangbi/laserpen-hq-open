// Original model geometry. No downloaded models, commercial assets or external resources.
import * as T from 'three';
import {RoundedBoxGeometry} from '../../vendor/jsm/geometries/RoundedBoxGeometry.js';
import {mergeGeometries} from '../../vendor/utils/BufferGeometryUtils.js';
import {createBotanicalPlant} from './botany.js';
const cache=new Map();
const cached=(key,fn)=>{if(!cache.has(key))cache.set(key,fn());return cache.get(key)};
function rounded(w,h,d,r){return new RoundedBoxGeometry(w,h,d,4,r)}
function parts(){const buckets=new Map();return {add(geometry,material,position=[0,0,0],rotation=[0,0,0]){const g=geometry.index?geometry.toNonIndexed():geometry.clone();const matrix=new T.Matrix4().compose(new T.Vector3(...position),new T.Quaternion().setFromEuler(new T.Euler(...rotation)),new T.Vector3(1,1,1));g.applyMatrix4(matrix);if(!buckets.has(material))buckets.set(material,[]);buckets.get(material).push(g)},finish(){return [...buckets].map(([key,list])=>{const geometry=mergeGeometries(list);for(const g of list)g.dispose();geometry.computeBoundingSphere();return{key,geometry}})}}}
function tube(points,r=.012){return new T.TubeGeometry(new T.CatmullRomCurve3(points.map(v=>new T.Vector3(...v))),12,r,6,false)}
export function ergonomicChair(parent,x,z,rot,{exec=false,m='fabricGrey'}={},material){
 const catalog=cached('chair-'+exec,()=>{const p=parts(),h=exec?.67:.55;
  for(let i=0;i<5;i++){const a=i*Math.PI*2/5,s=Math.sin(a),c=Math.cos(a);p.add(tube([[0,.17,0],[s*.14,.12,c*.14],[s*.29,.07,c*.29]],.019),'metalSteel');
   p.add(new T.CylinderGeometry(.034,.034,.034,12), 'black',[s*.29,.042,c*.29],[Math.PI/2,0,a]);}
  p.add(new T.CylinderGeometry(.027,.032,.28,20),'metalSteel',[0,.27,0]);p.add(rounded(.27,.07,.26,.025),'metalDark',[0,.38,0]);
  p.add(rounded(.53,.075,.51,.035),'white',[0,.435,0]);p.add(rounded(.5,.075,.47,.034),'upholstery',[0,.475,.01]);
  const shell=rounded(.5,h,.062,.029),pos=shell.attributes.position;
  for(let i=0;i<pos.count;i++){const x=pos.getX(i),y=pos.getY(i);pos.setZ(i,pos.getZ(i)+.10*Math.pow(x/.25,2)-.045*Math.cos(y/h*Math.PI*2));}shell.computeVertexNormals();
  p.add(shell,'white',[0,.57+h/2,-.235],[-.11,0,0]);const cushion=shell.clone();cushion.scale(.91,.93,.65);p.add(cushion,'upholstery',[0,.57+h/2,-.198],[-.11,0,0]);
  for(const sign of [-1,1]){p.add(tube([[sign*.20,.4,-.19],[sign*.265,.59,-.16],[sign*.265,.68,.12]],.016),'metalSteel');p.add(rounded(.065,.035,.27,.016),'white',[sign*.265,.685,.015]);}
  p.add(tube([[0,.44,-.16],[0,.62,-.29],[0,.88,-.29]],.022),'white');
  if(exec){p.add(rounded(.3,.13,.07,.032),'upholstery',[0,1.30,-.28],[-.1,0,0]);p.add(tube([[0,1.08,-.28],[0,1.28,-.3]],.012),'metalSteel');}
  return p.finish();});
 const g=new T.Group();g.position.set(x,0,z);g.rotation.y=rot;parent.add(g);g.userData.model='ergonomic-chair-v1';
 for(const item of catalog){const mesh=new T.Mesh(item.geometry,material(item.key==='upholstery'?(m==='leatherBlack'?'fabricGrey':m):item.key));mesh.castShadow=mesh.receiveShadow=true;g.add(mesh);}return g;
}
// Preserve the existing plant placement contract; geometry and LOD live in the botanical asset module.
export function botanicalPlant(parent,x,z,options,material){return createBotanicalPlant(parent,x,z,options,material)}
