import * as THREE from 'three';

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

/**
 * Calculates an array of THREE.Vector3 points for a circle given a center, radius,
 * number of segments, plane, and optional start/end angles.
 *
 * Standardizes how circular bases and rotation paths are rendered across different 3D geometries.
 */
export function generateCircularPath(
  center: Point3D,
  radius: number,
  segments: number = 128,
  plane: 'XZ' | 'XY' | 'YZ' = 'XZ',
  startAngle: number = 0,
  endAngle: number = Math.PI * 2
): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  const angleSpan = endAngle - startAngle;

  for (let i = 0; i <= segments; i++) {
    const t = startAngle + (i / segments) * angleSpan;
    let x = center.x;
    let y = center.y;
    let z = center.z;

    if (plane === 'XZ') {
      x += radius * Math.cos(t);
      z += radius * Math.sin(t);
    } else if (plane === 'XY') {
      x += radius * Math.cos(t);
      y += radius * Math.sin(t);
    } else if (plane === 'YZ') {
      y += radius * Math.cos(t);
      z += radius * Math.sin(t);
    }

    points.push(new THREE.Vector3(x, y, z));
  }

  return points;
}

/**
 * Calculates recommended n-gon side count for smooth circular rendering based on radius.
 */
export function calculatePolygonSides(radius: number): number {
  const computed = Math.round(Math.abs(radius) * 48);
  return Math.max(128, Math.min(360, computed));
}
