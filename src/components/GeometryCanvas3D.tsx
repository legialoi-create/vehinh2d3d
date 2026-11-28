import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GeometryData, Vertex, Circle } from '../types';
import { Eye, RotateCcw, Box, Layers, Maximize2, Sparkles, Camera } from 'lucide-react';
import { generateCircularPath, calculatePolygonSides } from '../utils/geometryHelpers';

interface GeometryCanvas3DProps {
  geometry: GeometryData;
  selectedVertexId?: string | null;
  onSelectVertex?: (vertex: Vertex | null) => void;
}

export const GeometryCanvas3D: React.FC<GeometryCanvas3DProps> = ({
  geometry,
  selectedVertexId,
  onSelectVertex,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  const [showFaces, setShowFaces] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [screenCoords, setScreenCoords] = useState<{ id: string; x: number; y: number }[]>([]);

  // Function to capture PNG screenshot
  const takeScreenshot = () => {
    if (!rendererRef.current || !sceneRef.current || !cameraRef.current) return;
    rendererRef.current.render(sceneRef.current, cameraRef.current);
    const dataUrl = rendererRef.current.domElement.toDataURL('image/png');
    const link = document.createElement('a');
    link.download = `${geometry.title.replace(/\s+/g, '_')}_3D.png`;
    link.href = dataUrl;
    link.click();
  };

  // Set camera predefined angle
  const setCameraView = (view: 'iso' | 'top' | 'front' | 'right') => {
    if (!cameraRef.current || !controlsRef.current) return;
    const cam = cameraRef.current;
    const controls = controlsRef.current;

    // Calculate center of vertices
    let cx = 0, cy = 0, cz = 0;
    if (geometry.vertices.length > 0) {
      geometry.vertices.forEach(v => { cx += v.x; cy += v.y; cz += v.z; });
      cx /= geometry.vertices.length;
      cy /= geometry.vertices.length;
      cz /= geometry.vertices.length;
    }

    controls.target.set(cx, cy, cz);

    if (view === 'iso') {
      cam.position.set(cx + 8, cy + 8, cz + 10);
    } else if (view === 'top') {
      cam.position.set(cx, cy + 14, cz + 0.001);
    } else if (view === 'front') {
      cam.position.set(cx, cy, cz + 14);
    } else if (view === 'right') {
      cam.position.set(cx + 14, cy, cz);
    }

    controls.update();
  };

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const width = mount.clientWidth;
    const height = mount.clientHeight;

    // Scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a); // Deep slate background
    sceneRef.current = scene;

    // Camera
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    camera.position.set(7, 7, 9);
    cameraRef.current = camera;

    // Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    mount.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controlsRef.current = controls;

    // Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
    scene.add(ambientLight);

    const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.2);
    dirLight1.position.set(10, 15, 10);
    scene.add(dirLight1);

    const dirLight2 = new THREE.DirectionalLight(0x38bdf8, 0.5);
    dirLight2.position.set(-10, -10, -10);
    scene.add(dirLight2);

    // Grid & Axis
    const gridHelper = new THREE.GridHelper(20, 20, 0x3b82f6, 0x1e293b);
    gridHelper.position.y = 0;
    gridHelper.name = 'grid';
    gridHelper.visible = showGrid;
    scene.add(gridHelper);

    // Group for geometry objects
    const geomGroup = new THREE.Group();
    geomGroup.name = 'geometry';
    scene.add(geomGroup);

    // Vertex map for easy position access
    const vMap = new Map<string, THREE.Vector3>();
    geometry.vertices.forEach(v => {
      vMap.set(v.id, new THREE.Vector3(v.x, v.y, v.z));
    });

    // 1. Draw Vertices (Spheres)
    geometry.vertices.forEach(v => {
      // Hide internal, sample, or explicitly hidden perimeter points
      if (v.hidden || v.id.startsWith('_') || v.id.startsWith('circle-pt-') || v.id.toLowerCase().includes('sample')) {
        return;
      }
      const isSelected = v.id === selectedVertexId;
      const sphereGeo = new THREE.SphereGeometry(isSelected ? 0.22 : 0.14, 16, 16);
      const sphereMat = new THREE.MeshStandardMaterial({
        color: isSelected ? 0xef4444 : 0x38bdf8,
        emissive: isSelected ? 0x991b1b : 0x0284c7,
        roughness: 0.2,
        metalness: 0.5,
      });
      const sphere = new THREE.Mesh(sphereGeo, sphereMat);
      sphere.position.set(v.x, v.y, v.z);
      sphere.userData = { vertexId: v.id };
      geomGroup.add(sphere);
    });

    // 2. Draw Edges (Solid / Dashed)
    geometry.edges.forEach(edge => {
      const vFrom = vMap.get(edge.from);
      const vTo = vMap.get(edge.to);
      if (!vFrom || !vTo) return;

      const points = [vFrom, vTo];
      const lineGeo = new THREE.BufferGeometry().setFromPoints(points);

      if (edge.style === 'dashed') {
        const lineMat = new THREE.LineDashedMaterial({
          color: 0x94a3b8, // Light grey for dashed back edges
          dashSize: 0.3,
          gapSize: 0.2,
          linewidth: 2,
        });
        const line = new THREE.Line(lineGeo, lineMat);
        line.computeLineDistances();
        geomGroup.add(line);
      } else {
        const lineMat = new THREE.LineBasicMaterial({
          color: 0x60a5fa, // Bright cyan-blue for solid edges
          linewidth: 3,
        });
        const line = new THREE.Line(lineGeo, lineMat);
        geomGroup.add(line);
      }
    });

    // 3. Draw Polygon Faces (Translucent Mesh)
    if (showFaces && geometry.faces && geometry.faces.length > 0) {
      geometry.faces.forEach(face => {
        if (face.vertices.length < 3) return;

        const faceCoords: THREE.Vector3[] = [];
        face.vertices.forEach(vId => {
          const pt = vMap.get(vId);
          if (pt) faceCoords.push(pt);
        });

        if (faceCoords.length < 3) return;

        // Triangulate fan from vertex 0
        const shapeGeometry = new THREE.BufferGeometry();
        const positions: number[] = [];

        for (let i = 1; i < faceCoords.length - 1; i++) {
          positions.push(faceCoords[0].x, faceCoords[0].y, faceCoords[0].z);
          positions.push(faceCoords[i].x, faceCoords[i].y, faceCoords[i].z);
          positions.push(faceCoords[i + 1].x, faceCoords[i + 1].y, faceCoords[i + 1].z);
        }

        shapeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        shapeGeometry.computeVertexNormals();

        const colorHex = face.color ? parseInt(face.color.replace('#', '0x'), 16) : 0x3b82f6;
        const faceMat = new THREE.MeshStandardMaterial({
          color: colorHex,
          transparent: true,
          opacity: face.opacity || 0.2,
          side: THREE.DoubleSide,
          depthWrite: false,
        });

        const mesh = new THREE.Mesh(shapeGeometry, faceMat);
        geomGroup.add(mesh);
      });
    }

    // 4. Gather & Draw Circles / Base Objects (Đường tròn, Đáy hình nón/trụ)
    const allCircles: Circle[] = [];

    // Explicit circles array in GeometryData
    if (Array.isArray(geometry.circles)) {
      geometry.circles.forEach((c: any) => {
        if (c && (c.center || c.radius)) {
          const center = c.center || { x: c.x || 0, y: c.y || 0, z: c.z || 0 };
          const radius = c.radius || c.r || 3;
          allCircles.push({
            id: c.id || `circle-${allCircles.length}`,
            type: c.type || 'circle',
            center,
            radius,
            plane: c.plane || (geometry.dimension === '2D' ? 'XY' : 'XZ'),
            style: c.style || 'solid',
            color: c.color,
            label: c.label,
          });
        }
      });
    }

    // Support 'objects' or 'faces' in raw JSON with type 'circle' or 'base'
    const rawData = geometry as any;
    if (Array.isArray(rawData.objects)) {
      rawData.objects.forEach((obj: any) => {
        if (obj && (obj.type === 'circle' || obj.type === 'base' || obj.shape === 'circle' || obj.shape === 'base')) {
          const center = obj.center || { x: obj.x || 0, y: obj.y || 0, z: obj.z || 0 };
          const radius = obj.radius || obj.r || 3;
          allCircles.push({
            id: obj.id || `circle-obj-${allCircles.length}`,
            type: obj.type || 'circle',
            center,
            radius,
            plane: obj.plane || (geometry.dimension === '2D' ? 'XY' : 'XZ'),
            style: obj.style || 'solid',
            color: obj.color,
            label: obj.label,
          });
        }
      });
    }

    if (Array.isArray(geometry.faces)) {
      geometry.faces.forEach((face: any) => {
        if (face && (face.type === 'circle' || face.type === 'base' || face.shape === 'circle' || face.shape === 'base')) {
          if (face.center && face.radius) {
            allCircles.push({
              id: face.id || `base-face-${allCircles.length}`,
              type: face.type || 'base',
              center: face.center,
              radius: face.radius,
              plane: face.plane || 'XZ',
              style: 'solid',
              color: face.color,
            });
          }
        }
      });
    }

    // Auto-ensure circular base objects for Cones, Cylinders, and Spheres if not already present
    const combinedDesc = `${geometry.title} ${geometry.description || ''}`.toLowerCase();
    const hasSO = geometry.vertices.some(v => v.id.toUpperCase() === 'S') && geometry.vertices.some(v => v.id.toUpperCase() === 'O');
    const hasOPrime = geometry.vertices.some(v => v.id.toUpperCase().includes("O'"));
    
    const isConeMesh = combinedDesc.includes('nón') || combinedDesc.includes('cone') || (hasSO && geometry.dimension === '3D');
    const isCylinderMesh = combinedDesc.includes('trụ') || combinedDesc.includes('cylinder') || (hasOPrime && geometry.dimension === '3D');
    const isSphereMesh = combinedDesc.includes('cầu') || combinedDesc.includes('sphere');

    if (isConeMesh) {
      const vO = geometry.vertices.find(v => v.id.toUpperCase() === 'O') || { x: 0, y: 0, z: 0 };
      const vA = geometry.vertices.find(v => v.id.toUpperCase() === 'A' || (v.id.toUpperCase() !== 'O' && v.id.toUpperCase() !== 'S'));
      let r = 3;
      if (vO && vA) {
        const dist = Math.hypot(vA.x - vO.x, vA.z - vO.z);
        if (dist > 0.1) r = dist;
      }
      if (!allCircles.some(c => Math.abs(c.center.y - vO.y) < 0.1)) {
        allCircles.push({
          id: 'cone-base-circle',
          type: 'base',
          center: { x: vO.x, y: vO.y, z: vO.z },
          radius: r,
          plane: 'XZ',
          style: 'solid',
          label: 'Đáy hình nón'
        });
      }
    }

    if (isCylinderMesh) {
      const vO = geometry.vertices.find(v => v.id.toUpperCase() === 'O') || { x: 0, y: 0, z: 0 };
      const vOPrime = geometry.vertices.find(v => v.id.toUpperCase().includes("O'")) || { x: 0, y: 4.5, z: 0 };
      const vA = geometry.vertices.find(v => v.id.toUpperCase() === 'A');
      let r = 2.5;
      if (vO && vA) {
        const dist = Math.hypot(vA.x - vO.x, vA.z - vO.z);
        if (dist > 0.1) r = dist;
      }
      if (!allCircles.some(c => Math.abs(c.center.y - vO.y) < 0.1)) {
        allCircles.push({
          id: 'cyl-base-bottom',
          type: 'base',
          center: { x: vO.x, y: vO.y, z: vO.z },
          radius: r,
          plane: 'XZ',
          style: 'solid',
          label: 'Đáy dưới'
        });
      }
      if (!allCircles.some(c => Math.abs(c.center.y - vOPrime.y) < 0.1)) {
        allCircles.push({
          id: 'cyl-base-top',
          type: 'base',
          center: { x: vOPrime.x, y: vOPrime.y, z: vOPrime.z },
          radius: r,
          plane: 'XZ',
          style: 'solid',
          label: 'Đáy trên'
        });
      }
    }

    if (isSphereMesh && !allCircles.some(c => c.id === 'sphere-equator')) {
      const vO = geometry.vertices.find(v => v.id.toUpperCase() === 'O') || { x: 0, y: 0, z: 0 };
      allCircles.push({
        id: 'sphere-equator',
        type: 'base',
        center: { x: vO.x, y: vO.y, z: vO.z },
        radius: 3,
        plane: 'XZ',
        style: 'solid',
        label: 'Xích đạo'
      });
      allCircles.push({
        id: 'sphere-meridian',
        type: 'base',
        center: { x: vO.x, y: vO.y, z: vO.z },
        radius: 3,
        plane: 'XY',
        style: 'dashed',
        label: 'Kinh tuyến'
      });
    }

    // Render all circle & base objects accurately as crisp 3D lines & 3D torus loops
    if (allCircles.length > 0) {
      allCircles.forEach(circle => {
        const colorHex = circle.color ? parseInt(circle.color.replace('#', '0x'), 16) : 0x38bdf8;
        const plane = circle.plane || (geometry.dimension === '2D' ? 'XY' : 'XZ');
        const cx = circle.center.x;
        const cy = circle.center.y;
        const cz = circle.center.z;
        const radius = circle.radius;
        const n = calculatePolygonSides(radius);
        const lineY = cy + 0.015;

        const isDashed = circle.style === 'dashed';

        // A. Render 3D Base Circles (plane === 'XZ' in 3D dimension)
        if (plane === 'XZ' && geometry.dimension === '3D') {
          const halfN = Math.floor(n / 2);
          const loopCenter = { x: cx, y: lineY, z: cz };

          // 1. Back Arc (z < cz, angles PI to 2*PI) -> 3D Volumetric Dashed Tube + 3D Line
          const backPoints = generateCircularPath(loopCenter, radius, halfN, 'XZ', Math.PI, Math.PI * 2);
          const backGeo = new THREE.BufferGeometry().setFromPoints(backPoints);
          const backMat = new THREE.LineDashedMaterial({
            color: colorHex,
            dashSize: 0.25,
            gapSize: 0.15,
            depthWrite: false,
          });
          const backLine = new THREE.Line(backGeo, backMat);
          backLine.computeLineDistances();
          backLine.renderOrder = 10;
          geomGroup.add(backLine);

          // 1b. Volumetric 3D Dashed Tube Segments for Back Arc (Guarantees back arc is clearly visible in 3D on high-DPI screens)
          const numBackDashes = 14;
          const dashStep = Math.PI / numBackDashes;
          const dashArcLength = dashStep * 0.58; // 58% dash tube, 42% gap

          for (let i = 0; i < numBackDashes; i++) {
            const startAng = Math.PI + i * dashStep;
            const tubeGeo = new THREE.TorusGeometry(radius, 0.038, 8, 12, dashArcLength);
            const tubeMat = new THREE.MeshBasicMaterial({
              color: colorHex,
              transparent: true,
              opacity: 0.75,
              depthWrite: false,
            });
            const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
            tubeMesh.position.set(cx, lineY, cz);
            tubeMesh.rotation.x = Math.PI / 2;
            tubeMesh.rotation.z = startAng;
            tubeMesh.renderOrder = 10;
            geomGroup.add(tubeMesh);
          }

          // 2. Front Arc (z >= cz, angles 0 to PI) -> Solid Bright Line + Crisp Solid 3D Torus Tube
          const frontPoints = generateCircularPath(loopCenter, radius, halfN, 'XZ', 0, Math.PI);
          const frontGeo = new THREE.BufferGeometry().setFromPoints(frontPoints);
          const frontMat = new THREE.LineBasicMaterial({
            color: isDashed ? colorHex : 0x38bdf8,
            linewidth: 3,
            depthWrite: false,
          });
          const frontLine = new THREE.Line(frontGeo, frontMat);
          frontLine.renderOrder = 10;
          geomGroup.add(frontLine);

          // 2b. Solid 3D Torus Tube for Front Arc
          const frontTubeGeo = new THREE.TorusGeometry(radius, 0.05, 12, 64, Math.PI);
          const frontTubeMat = new THREE.MeshStandardMaterial({
            color: colorHex,
            roughness: 0.1,
            metalness: 0.2,
            emissive: colorHex,
            emissiveIntensity: 0.5,
            transparent: true,
            opacity: 0.95,
            depthWrite: false,
          });
          const frontTubeMesh = new THREE.Mesh(frontTubeGeo, frontTubeMat);
          frontTubeMesh.position.set(cx, lineY, cz);
          frontTubeMesh.rotation.x = Math.PI / 2;
          frontTubeMesh.renderOrder = 10;
          geomGroup.add(frontTubeMesh);

          // 3. Complete 360° Subtle Guide Ring (guarantees full circle contour is always seen)
          const guideGeo = new THREE.TorusGeometry(radius, 0.02, 8, 64, Math.PI * 2);
          const guideMat = new THREE.MeshBasicMaterial({
            color: colorHex,
            transparent: true,
            opacity: 0.4,
            depthWrite: false,
          });
          const guideMesh = new THREE.Mesh(guideGeo, guideMat);
          guideMesh.position.set(cx, lineY, cz);
          guideMesh.rotation.x = Math.PI / 2;
          guideMesh.renderOrder = 9;
          geomGroup.add(guideMesh);
        } else {
          // B. Render 2D Circles or non-XZ Circles as full loop
          const loopCenter = { x: cx, y: lineY, z: cz };
          const fullPoints = generateCircularPath(loopCenter, radius, n, plane as 'XZ' | 'XY' | 'YZ');
          const fullGeo = new THREE.BufferGeometry().setFromPoints(fullPoints);

          let fullMat: THREE.Material;
          if (isDashed) {
            fullMat = new THREE.LineDashedMaterial({
              color: colorHex,
              dashSize: 0.25,
              gapSize: 0.15,
              depthWrite: false,
            });
          } else {
            fullMat = new THREE.LineBasicMaterial({
              color: colorHex,
              linewidth: 3,
              depthWrite: false,
            });
          }

          const fullLine = new THREE.LineLoop(fullGeo, fullMat);
          if (isDashed) fullLine.computeLineDistances();
          fullLine.renderOrder = 10;
          geomGroup.add(fullLine);

          // 3D Torus tube for 2D/full circles
          const tubeGeo = new THREE.TorusGeometry(radius, 0.045, 12, n, Math.PI * 2);
          const tubeMat = new THREE.MeshStandardMaterial({
            color: colorHex,
            roughness: 0.1,
            emissive: colorHex,
            emissiveIntensity: 0.4,
            transparent: true,
            opacity: 0.85,
            depthWrite: false,
          });
          const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
          tubeMesh.position.set(cx, lineY, cz);
          if (plane === 'XZ') tubeMesh.rotation.x = Math.PI / 2;
          else if (plane === 'YZ') tubeMesh.rotation.y = Math.PI / 2;
          tubeMesh.renderOrder = 10;
          geomGroup.add(tubeMesh);
        }

        // C. Translucent Circle Disk interior (for solid base feeling)
        const diskGeo = new THREE.CircleGeometry(radius, n);
        const diskMat = new THREE.MeshBasicMaterial({
          color: colorHex,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
        });
        const diskMesh = new THREE.Mesh(diskGeo, diskMat);
        diskMesh.position.set(cx, cy, cz);
        diskMesh.renderOrder = 1;
        if (plane === 'XZ') {
          diskMesh.rotation.x = Math.PI / 2;
        } else if (plane === 'YZ') {
          diskMesh.rotation.y = Math.PI / 2;
        }
        geomGroup.add(diskMesh);
      });
    }

    // 5. Draw 3D Lateral Surfaces for Revolution Solids (Hình nón, Hình trụ, Hình cầu)
    if (isSphereMesh) {
      const vO = geometry.vertices.find(v => v.id.toUpperCase() === 'O') || { x: 0, y: 0, z: 0 };
      const baseCircle = allCircles.find(c => c.radius) || { radius: 3 };
      const radius = baseCircle.radius || 3;
      const n = calculatePolygonSides(radius);

      const sphereMeshGeo = new THREE.SphereGeometry(radius, n, Math.round(n / 2));
      const sphereMeshMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
        depthWrite: false,
        roughness: 0.2,
        metalness: 0.1,
      });
      const sphereMesh = new THREE.Mesh(sphereMeshGeo, sphereMeshMat);
      sphereMesh.position.set(vO.x, vO.y, vO.z);
      geomGroup.add(sphereMesh);
    } else if (isConeMesh) {
      const vS = geometry.vertices.find(v => v.id.toUpperCase() === 'S') || { x: 0, y: 4, z: 0 };
      const vO = geometry.vertices.find(v => v.id.toUpperCase() === 'O') || { x: 0, y: 0, z: 0 };
      const baseCircle = allCircles.find(c => c.radius) || { radius: 3 };
      let radius = baseCircle.radius || 3;

      const vBasePoints = geometry.vertices.filter(v => v.id.toUpperCase() !== 'S' && v.id.toUpperCase() !== 'O');
      if (vBasePoints.length > 0) {
        const dists = vBasePoints.map(v => Math.hypot(v.x - vO.x, v.z - vO.z)).filter(d => d > 0.2);
        if (dists.length > 0) radius = Math.max(...dists);
      }

      const height = Math.abs(vS.y - vO.y) || 4;
      const n = calculatePolygonSides(radius);

      const coneGeo = new THREE.ConeGeometry(radius, height, n, 1, true);
      const coneMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
        depthWrite: false,
        roughness: 0.2,
        metalness: 0.1,
      });
      const coneMesh = new THREE.Mesh(coneGeo, coneMat);
      const midY = (vS.y + vO.y) / 2;
      coneMesh.position.set(vO.x, midY, vO.z);
      if (vS.y < vO.y) {
        coneMesh.rotation.x = Math.PI;
      }
      geomGroup.add(coneMesh);

      // Check if generator edges (SA, SB...) exist in geometry.edges
      const hasGeneratorEdges = geometry.edges.some(e =>
        (e.from.toUpperCase() === 'S' || e.to.toUpperCase() === 'S') &&
        (e.from.toUpperCase() !== 'O' && e.to.toUpperCase() !== 'O')
      );

      // Draw boundary profile generator lines if NO explicit generator edges exist
      if (!hasGeneratorEdges) {
        const genMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, linewidth: 2 });
        const leftGenGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(vO.x - radius, vO.y, vO.z),
          new THREE.Vector3(vS.x, vS.y, vS.z),
        ]);
        geomGroup.add(new THREE.Line(leftGenGeo, genMat));

        const rightGenGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(vO.x + radius, vO.y, vO.z),
          new THREE.Vector3(vS.x, vS.y, vS.z),
        ]);
        geomGroup.add(new THREE.Line(rightGenGeo, genMat));
      }
    } else if (isCylinderMesh) {
      const vO = geometry.vertices.find(v => v.id.toUpperCase() === 'O') || { x: 0, y: 0, z: 0 };
      const vOPrime = geometry.vertices.find(v => v.id.toUpperCase().includes("O'")) || { x: 0, y: 4.5, z: 0 };
      const baseCircle = allCircles.find(c => c.radius) || { radius: 2.5 };
      let radius = baseCircle.radius || 2.5;

      const height = Math.abs(vOPrime.y - vO.y) || 4.5;
      const n = calculatePolygonSides(radius);

      const cylGeo = new THREE.CylinderGeometry(radius, radius, height, n, 1, true);
      const cylMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
        depthWrite: false,
        roughness: 0.2,
      });
      const cylMesh = new THREE.Mesh(cylGeo, cylMat);
      const midY = (vO.y + vOPrime.y) / 2;
      cylMesh.position.set(vO.x, midY, vO.z);
      geomGroup.add(cylMesh);

      // Check if generator edges exist in geometry.edges
      const hasCylinderGenerators = geometry.edges.some(e => {
        const v1 = geometry.vertices.find(v => v.id === e.from);
        const v2 = geometry.vertices.find(v => v.id === e.to);
        if (!v1 || !v2) return false;
        return Math.abs(Math.abs(v1.y - v2.y) - height) < 0.2 && v1.id.toUpperCase() !== 'O' && v2.id.toUpperCase() !== "O'";
      });

      if (!hasCylinderGenerators) {
        const genMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, linewidth: 2 });
        const leftGenGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(vO.x - radius, vO.y, vO.z),
          new THREE.Vector3(vO.x - radius, vOPrime.y, vO.z),
        ]);
        geomGroup.add(new THREE.Line(leftGenGeo, genMat));

        const rightGenGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(vO.x + radius, vO.y, vO.z),
          new THREE.Vector3(vO.x + radius, vOPrime.y, vO.z),
        ]);
        geomGroup.add(new THREE.Line(rightGenGeo, genMat));
      }
    }

    // Set initial target center
    setCameraView('iso');

    // Animation Loop & Screen Coordinate Updater for HTML Labels
    let animationFrameId: number;
    const animate = () => {
      animationFrameId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);

      // Project 3D vertices to 2D screen positions for labels
      if (mountRef.current && cameraRef.current) {
        const rect = mountRef.current.getBoundingClientRect();
        const coords: { id: string; x: number; y: number }[] = [];

        geometry.vertices.forEach(v => {
          if (v.hidden || v.id.startsWith('_') || v.id.startsWith('circle-pt-') || v.id.toLowerCase().includes('sample')) {
            return;
          }
          const p = new THREE.Vector3(v.x, v.y, v.z);
          p.project(cameraRef.current!);
          // Convert to normalized coordinates [-1, 1] to screen px
          const x = (p.x * 0.5 + 0.5) * rect.width;
          const y = (-p.y * 0.5 + 0.5) * rect.height;
          // Only show if in front of camera
          if (p.z < 1) {
            coords.push({ id: v.id, x, y });
          }
        });

        setScreenCoords(coords);
      }
    };

    animate();

    // Resize handler
    const handleResize = () => {
      if (!mountRef.current || !rendererRef.current || !cameraRef.current) return;
      const w = mountRef.current.clientWidth;
      const h = mountRef.current.clientHeight;
      cameraRef.current.aspect = w / h;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(w, h);
    };

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(animationFrameId);
      if (rendererRef.current && rendererRef.current.domElement) {
        mount.removeChild(rendererRef.current.domElement);
      }
      rendererRef.current?.dispose();
    };
  }, [geometry, showFaces, showGrid]);

  return (
    <div className="relative w-full h-full min-h-[450px] bg-slate-900 rounded-2xl overflow-hidden shadow-2xl border border-slate-800 flex flex-col">
      {/* 3D Canvas Mount Point */}
      <div ref={mountRef} className="w-full h-full flex-1 cursor-grab active:cursor-grabbing relative">
        {/* HTML Vertex Labels Overlay */}
        {showLabels &&
          screenCoords.map(sc => {
            const isSelected = sc.id === selectedVertexId;
            return (
              <button
                key={sc.id}
                onClick={() => {
                  const found = geometry.vertices.find(v => v.id === sc.id);
                  onSelectVertex?.(found || null);
                }}
                style={{
                  left: `${sc.x}px`,
                  top: `${sc.y}px`,
                  transform: 'translate(-50%, -120%)',
                }}
                className={`absolute pointer-events-auto px-2 py-0.5 rounded-full text-xs font-bold font-mono transition-all duration-150 shadow-md flex items-center gap-1 ${
                  isSelected
                    ? 'bg-rose-500 text-white ring-2 ring-rose-300 scale-110 z-20'
                    : 'bg-slate-800/90 text-sky-300 border border-sky-500/30 hover:bg-sky-500 hover:text-white z-10'
                }`}
              >
                <span>{sc.id}</span>
              </button>
            );
          })}
      </div>

      {/* Canvas Top Bar Badge */}
      <div className="absolute top-4 left-4 z-20 pointer-events-none flex items-center gap-2">
        <div className="bg-slate-900/80 backdrop-blur-md border border-slate-700/80 text-slate-200 px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-2 shadow-lg">
          <Sparkles className="w-4 h-4 text-sky-400" />
          <span className="font-semibold text-sky-300">{geometry.title}</span>
          <span className="px-1.5 py-0.2 rounded bg-slate-800 text-[10px] text-slate-400 uppercase font-mono">
            {geometry.dimension}
          </span>
        </div>
      </div>

      {/* Floating View Controls Bar */}
      <div className="absolute bottom-4 left-1/2 transform -translate-x-1/2 z-20 bg-slate-900/85 backdrop-blur-md border border-slate-700/80 px-3 py-2 rounded-xl shadow-xl flex items-center gap-2 text-xs">
        <button
          onClick={() => setCameraView('iso')}
          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium flex items-center gap-1 transition"
          title="Góc nhìn 3D"
        >
          <Box className="w-3.5 h-3.5 text-sky-400" /> 3D
        </button>
        <button
          onClick={() => setCameraView('top')}
          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium transition"
          title="Nhìn từ trên (Đáy)"
        >
          Đáy
        </button>
        <button
          onClick={() => setCameraView('front')}
          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium transition"
          title="Nhìn chính diện"
        >
          Mặt
        </button>

        <div className="h-4 w-px bg-slate-700 mx-1" />

        <button
          onClick={() => setShowFaces(!showFaces)}
          className={`p-1.5 rounded-lg border transition ${
            showFaces
              ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
              : 'bg-slate-800 border-slate-700 text-slate-400'
          }`}
          title="Bật/tắt Tô màu mặt"
        >
          <Layers className="w-4 h-4" />
        </button>

        <button
          onClick={() => setShowLabels(!showLabels)}
          className={`p-1.5 rounded-lg border transition ${
            showLabels
              ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
              : 'bg-slate-800 border-slate-700 text-slate-400'
          }`}
          title="Bật/tắt Tên đỉnh"
        >
          <Eye className="w-4 h-4" />
        </button>

        <button
          onClick={() => setShowGrid(!showGrid)}
          className={`px-2 py-1 rounded-lg border text-[11px] font-mono transition ${
            showGrid
              ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
              : 'bg-slate-800 border-slate-700 text-slate-400'
          }`}
          title="Bật/tắt Lưới tọa độ"
        >
          Grid
        </button>

        <div className="h-4 w-px bg-slate-700 mx-1" />

        <button
          onClick={takeScreenshot}
          className="p-1.5 rounded-lg bg-emerald-600/30 hover:bg-emerald-600/50 border border-emerald-500/50 text-emerald-300 font-medium flex items-center gap-1 transition"
          title="Chụp ảnh màn hình 3D (PNG)"
        >
          <Camera className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
