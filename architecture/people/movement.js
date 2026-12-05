// Coordinates are world metres on the floor. Occupancy includes the shoulders.
export const PERSON_RADIUS=.25;
export const PROP_CLEARANCE=.08;
const EPS=1e-7;
const distance2=(a,b)=>(a.x-b.x)**2+(a.z-b.z)**2;
function segmentDistance2(a,b,p){
 const x=b.x-a.x,z=b.z-a.z,length=x*x+z*z;
 const t=length?Math.max(0,Math.min(1,((p.x-a.x)*x+(p.z-a.z)*z)/length)):0;
 return (a.x+x*t-p.x)**2+(a.z+z*t-p.z)**2;
}
export function isOwnChair(o,seat){
 return seat&&o.w<=.65&&o.d<=.65&&distance2(o,seat)<.08**2;
}
function intersectsProp(a,b,o){
 let first=0,last=1;
 for(const [axis,span] of [['x',o.w],['z',o.d]]){
  const min=o[axis]-span/2-PROP_CLEARANCE,max=o[axis]+span/2+PROP_CLEARANCE;
  const d=b[axis]-a[axis];
  if(Math.abs(d)<EPS){if(a[axis]<=min||a[axis]>=max)return false;continue;}
  const enter=(min-a[axis])/d,exit=(max-a[axis])/d;
  first=Math.max(first,Math.min(enter,exit));last=Math.min(last,Math.max(enter,exit));
  if(first>=last)return false;
 }
 return true;
}
export function canWalk(a,b,obstacles,peers,seat){
 const {x=9.6,z=7.1}=obstacles.bounds??{};
 if(Math.abs(b.x)>x||Math.abs(b.z)>z)return false;
 for(const o of obstacles){
  if(isOwnChair(o,seat))continue;
  if(intersectsProp(a,b,o))return false;
 }
 for(const p of peers){
  const required=PERSON_RADIUS+(p.radius??PERSON_RADIUS);
  const current=distance2(a,p);
  // A legacy overlapping starting position may only move away.
  if(current+EPS<required*required){
   if(distance2(b,p)<=current+EPS||segmentDistance2(a,b,p)+EPS<current)return false;
  }else if(segmentDistance2(a,b,p)+EPS<required*required)return false;
 }
 return true;
}
export function walkStep(from,target,amount,obstacles,peers,seat){
 const dx=target.x-from.x,dz=target.z-from.z,length=Math.hypot(dx,dz);
 if(length<EPS)return {x:from.x,z:from.z};
 const step=Math.min(length,amount);
 const direct={x:from.x+dx*step/length,z:from.z+dz*step/length};
 if(canWalk(from,direct,obstacles,peers,seat))return direct;
 // A wall is never a cue to steer through an unplanned neighboring room.
 if(!canWalk(from,direct,obstacles,[],seat)||length<.18)return null;
 const heading=Math.atan2(dz,dx);
 for(const angle of [.65,1.12,Math.PI/2,1.85,2.35,-.65,-1.12,-Math.PI/2,-1.85,Math.PI]){
  const next={x:from.x+Math.cos(heading+angle)*step,z:from.z+Math.sin(heading+angle)*step};
  if(canWalk(from,next,obstacles,peers,seat))return next;
 }
 return null;
}
