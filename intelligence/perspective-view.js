import * as T from 'three';
// Fit every corner in perspective space. Positive depth is toward the camera.
export function fitPerspective(camera, target, direction, box) {
  const forward = direction.clone().normalize();
  const right = new T.Vector3().crossVectors(camera.up, forward).normalize();
  const up = new T.Vector3().crossVectors(forward, right).normalize();
  const tangent = Math.tan(camera.fov * Math.PI / 360) / camera.zoom;
  let distance = 8;
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    const corner = new T.Vector3(x, y, z).sub(target), depth = corner.dot(forward);
    distance = Math.max(distance, depth + Math.abs(corner.dot(right)) / (tangent * camera.aspect * .94), depth + Math.abs(corner.dot(up)) / (tangent * .82));
  }
  return target.clone().addScaledVector(forward, distance);
}

// At a given distance each corner admits an interval of camera offsets.
// Intersect the intervals to fit the office above the floor navigation.
export function overviewPose(camera, box, direction, bottomInset) {
  const axis = direction.clone().normalize();
  const right = new T.Vector3().crossVectors(camera.up, axis).normalize();
  const up = new T.Vector3().crossVectors(axis, right).normalize();
  const center = box.getCenter(new T.Vector3());
  const corners = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    const p = new T.Vector3(x,y,z).sub(center);
    corners.push([p.dot(right), p.dot(up), p.dot(axis)]);
  }
  const tan = Math.tan(T.MathUtils.degToRad(camera.fov/2)) / camera.zoom;
  function offsets(distance) {
    let left=-Infinity, right=Infinity, bottom=-Infinity, top=Infinity;
    for (const [x,y,z] of corners) {
      const h=(distance-z)*tan, w=h*camera.aspect;
      left=Math.max(left,x-.89*w); right=Math.min(right,x+.89*w);
      bottom=Math.max(bottom,y-.89*h); top=Math.min(top,y+(.89-bottomInset)*h);
    }
    return {fits:left<=right && bottom<=top,x:(left+right)/2,y:(bottom+top)/2};
  }
  let lo=Math.max(...corners.map(p=>p[2]))+camera.near;
  let hi=Math.max(lo+1,fitPerspective(camera,center,axis,box).distanceTo(center)*.6);
  while (!offsets(hi).fits) hi*=1.3;
  for(let i=0;i<22;i++){const mid=(lo+hi)/2;if(offsets(mid).fits)hi=mid;else lo=mid;}
  const shift=offsets(hi);
  const target=center.addScaledVector(right,shift.x).addScaledVector(up,shift.y);
  return {target,position:target.clone().addScaledVector(axis,hi)};
}
