import * as T from 'three';
const offset = new T.Vector3();
export function updateCameraLift(camera, controls, dt, reducedMotion) {
  offset.copy(camera.position).sub(controls.target);
  const radius = offset.length(), horizontal = Math.hypot(offset.x, offset.z);
  if (!radius || !horizontal) return;
  const elevation = Math.atan2(offset.y, horizontal), minimum = 22 * Math.PI / 180;
  if (elevation >= minimum - .0001) return;
  const next = T.MathUtils.lerp(elevation, minimum, reducedMotion ? 1 : 1 - Math.exp(-dt * 10));
  const ground = radius * Math.cos(next);
  offset.set(offset.x / horizontal * ground, radius * Math.sin(next), offset.z / horizontal * ground);
  camera.position.copy(controls.target).add(offset); camera.lookAt(controls.target);
}
