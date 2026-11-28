import { GeometryData, Vertex, Edge } from '../types';

function isPointExplicitlyMentioned(vId: string, promptText: string): boolean {
  const id = vId.toUpperCase();
  if (id === 'O' || id === 'S' || id === "O'") return true;
  
  // Look for exact word matches like " A ", " A,", " A.", "đỉnh A", "điểm A", "SA", "OA"
  const regex = new RegExp(`(?:\\b|[^a-zA-Z0-9])${id}(?:\\b|[^a-zA-Z0-9])`, 'i');
  return regex.test(promptText);
}

export function enrichGeometryWithCircles(data: GeometryData, promptText: string): GeometryData {
  const result: GeometryData = {
    ...data,
    vertices: [...data.vertices],
    edges: [...data.edges],
    circles: data.circles ? [...data.circles] : []
  };

  const combinedText = `${promptText} ${data.title || ''} ${data.description || ''}`.toLowerCase();

  const isCone = combinedText.includes('nón') || combinedText.includes('cone');
  const isCylinder = combinedText.includes('trụ') || combinedText.includes('cylinder');
  const isCircle = combinedText.includes('đường tròn') || combinedText.includes('tròn') || combinedText.includes('tâm o') || combinedText.includes('đa giác') || combinedText.includes('kiệt sức') || combinedText.includes('nội tiếp') || combinedText.includes('chu vi') || combinedText.includes('diện tích');

  if (isCone) {
    // 1. Filter out unmentioned base vertices (like A, B, C, D) if not explicitly mentioned in prompt
    result.vertices = result.vertices.filter(v => {
      const id = v.id.toUpperCase();
      if (id === 'O' || id === 'S') return true;
      return isPointExplicitlyMentioned(v.id, promptText);
    });

    // 2. Remove perimeter polygon ring edges connecting base points (e.g. AB, BC, CD, DA)
    const validVertexIds = new Set(result.vertices.map(v => v.id));
    const vO = result.vertices.find(v => v.id.toUpperCase() === 'O') || { y: 0 };

    result.edges = result.edges.filter(e => {
      if (!validVertexIds.has(e.from) || !validVertexIds.has(e.to)) return false;
      const v1 = result.vertices.find(v => v.id === e.from);
      const v2 = result.vertices.find(v => v.id === e.to);
      if (v1 && v2) {
        const isBase1 = Math.abs(v1.y - vO.y) < 0.2 && v1.id.toUpperCase() !== 'O';
        const isBase2 = Math.abs(v2.y - vO.y) < 0.2 && v2.id.toUpperCase() !== 'O';
        if (isBase1 && isBase2) {
          return false; // Remove polygon ring edges around circular base
        }
      }
      return true;
    });

    // 3. Ensure base circle is ALWAYS present in circles array
    const existingBaseCircle = result.circles.find(c => c.id === 'c-cone-base' || c.plane === 'XZ');
    if (!existingBaseCircle) {
      const vOVal = result.vertices.find(v => v.id.toUpperCase() === 'O') || { x: 0, y: 0, z: 0 };
      const vA = data.vertices.find(v => v.id.toUpperCase() !== 'O' && v.id.toUpperCase() !== 'S');
      let radius = 3;
      if (vA) {
        const dx = vA.x - vOVal.x;
        const dz = vA.z - vOVal.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (dist > 0.2) radius = Math.round(dist * 100) / 100;
      }
      result.circles.push({
        id: 'c-cone-base',
        center: { x: vOVal.x, y: vOVal.y, z: vOVal.z },
        radius,
        plane: 'XZ',
        style: 'solid',
        color: '#38bdf8',
        label: `Đường tròn đáy (O; ${radius})`,
      });
    }
  } else if (isCylinder) {
    const vO = result.vertices.find(v => v.id.toUpperCase() === 'O') || { y: 0 };
    const vOPrime = result.vertices.find(v => v.id.toUpperCase().includes("O'")) || { y: 4 };

    // Filter unmentioned base points if not explicitly asked
    result.vertices = result.vertices.filter(v => {
      const id = v.id.toUpperCase();
      if (id === 'O' || id === "O'") return true;
      return isPointExplicitlyMentioned(v.id, promptText);
    });

    const validVertexIds = new Set(result.vertices.map(v => v.id));
    result.edges = result.edges.filter(e => {
      if (!validVertexIds.has(e.from) || !validVertexIds.has(e.to)) return false;
      const v1 = result.vertices.find(v => v.id === e.from);
      const v2 = result.vertices.find(v => v.id === e.to);
      if (v1 && v2) {
        const isBottom1 = Math.abs(v1.y - vO.y) < 0.2 && v1.id.toUpperCase() !== 'O';
        const isBottom2 = Math.abs(v2.y - vO.y) < 0.2 && v2.id.toUpperCase() !== 'O';
        if (isBottom1 && isBottom2) return false;

        const isTop1 = Math.abs(v1.y - vOPrime.y) < 0.2 && !v1.id.toUpperCase().includes("O'");
        const isTop2 = Math.abs(v2.y - vOPrime.y) < 0.2 && !v2.id.toUpperCase().includes("O'");
        if (isTop1 && isTop2) return false;
      }
      return true;
    });

    if (result.circles.length === 0) {
      const vOVal = result.vertices.find(v => v.id.toUpperCase() === 'O') || { x: 0, y: 0, z: 0 };
      const vOPrimeVal = result.vertices.find(v => v.id.toUpperCase().includes("O'"));
      const vA = data.vertices.find(v => v.id.toUpperCase() === 'A');
      let radius = 2.5;
      if (vA) {
        const dx = vA.x - vOVal.x;
        const dz = vA.z - vOVal.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (dist > 0.2) radius = Math.round(dist * 100) / 100;
      }
      result.circles.push({
        id: 'c-cyl-base1',
        center: { x: vOVal.x, y: vOVal.y, z: vOVal.z },
        radius,
        plane: 'XZ',
        style: 'solid',
        color: '#38bdf8',
        label: 'Đáy dưới (O)',
      });
      if (vOPrimeVal) {
        result.circles.push({
          id: 'c-cyl-base2',
          center: { x: vOPrimeVal.x, y: vOPrimeVal.y, z: vOPrimeVal.z },
          radius,
          plane: 'XZ',
          style: 'solid',
          color: '#38bdf8',
          label: "Đáy trên (O')",
        });
      }
    }
  } else if (isCircle) {
    if (result.circles.length === 0) {
      const vO = result.vertices.find(v => v.id.toUpperCase() === 'O') || { x: 0, y: 0, z: 0 };
      const vA = data.vertices.find(v => v.id.toUpperCase() !== 'O');
      let radius = 3;
      if (vA) {
        const dx = vA.x - vO.x;
        const dy = vA.y - vO.y;
        const dz = vA.z - vO.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist > 0.2) radius = Math.round(dist * 100) / 100;
      }
      result.circles.push({
        id: 'c-circle-main',
        center: { x: vO.x, y: vO.y, z: vO.z },
        radius,
        plane: result.dimension === '2D' ? 'XY' : 'XZ',
        style: 'solid',
        color: '#38bdf8',
        label: `Đường tròn (O; ${radius})`,
      });
    }
  }

  return result;
}

export function tryGenerateFallbackGeometry(promptText: string): GeometryData | null {
  const lower = promptText.toLowerCase();

  // 0. Cone / Nón
  if (lower.includes('nón')) {
    let radius = 3;
    const rMatch = promptText.match(/(?:r|bán kính)\s*(?:=|là)?\s*(\d+(?:\.\d+)?)/i);
    if (rMatch) radius = parseFloat(rMatch[1]) || 3;

    let height = 4;
    const hMatch = promptText.match(/(?:h|chiều cao|cao)\s*(?:=|là)?\s*(\d+(?:\.\d+)?)/i);
    if (hMatch) height = parseFloat(hMatch[1]) || 4;

    const hasPointA = isPointExplicitlyMentioned('A', promptText);
    const hasPointB = isPointExplicitlyMentioned('B', promptText);

    const vertices: Vertex[] = [
      { id: 'O', x: 0, y: 0, z: 0 },
      { id: 'S', x: 0, y: height, z: 0 },
    ];
    const edges: Edge[] = [
      { from: 'S', to: 'O', style: 'dashed', label: `h=${height}` },
    ];

    if (hasPointA) {
      vertices.push({ id: 'A', x: radius, y: 0, z: 0 });
      edges.push({ from: 'O', to: 'A', style: 'dashed', label: `R=${radius}` });
      edges.push({ from: 'S', to: 'A', style: 'solid', label: 'SA' });
    }
    if (hasPointB) {
      // Place B at angle on XZ base plane for a distinct 3D perspective
      const bx = Math.round(-radius * 0.5 * 100) / 100;
      const bz = Math.round(radius * 0.866 * 100) / 100;
      vertices.push({ id: 'B', x: bx, y: 0, z: bz });
      edges.push({ from: 'O', to: 'B', style: 'dashed' });
      edges.push({ from: 'S', to: 'B', style: 'solid', label: 'SB' });
    }

    return {
      dimension: '3D',
      title: 'Khối nón tròn xoay',
      description: `Khối nón đỉnh S(0,${height},0), tâm đường tròn đáy O(0,0,0) bán kính R=${radius}, chiều cao SO=${height}.`,
      vertices,
      edges,
      circles: [
        { id: 'c-cone', center: { x: 0, y: 0, z: 0 }, radius, plane: 'XZ', style: 'solid', label: `Đường tròn đáy (O; R=${radius})` }
      ]
    };
  }

  // 0. Cylinder / Trụ
  if (lower.includes('trụ')) {
    let radius = 2.5;
    const rMatch = promptText.match(/(?:r|bán kính)\s*(?:=|là)?\s*(\d+(?:\.\d+)?)/i);
    if (rMatch) radius = parseFloat(rMatch[1]) || 2.5;

    let height = 4;
    const hMatch = promptText.match(/(?:h|chiều cao|cao)\s*(?:=|là)?\s*(\d+(?:\.\d+)?)/i);
    if (hMatch) height = parseFloat(hMatch[1]) || 4;

    const hasPointA = isPointExplicitlyMentioned('A', promptText);

    const vertices: Vertex[] = [
      { id: 'O', x: 0, y: 0, z: 0 },
      { id: "O'", x: 0, y: height, z: 0 },
    ];
    const edges: Edge[] = [
      { from: 'O', to: "O'", style: 'dashed', label: `h=${height}` },
    ];

    if (hasPointA) {
      vertices.push({ id: 'A', x: radius, y: 0, z: 0 });
      vertices.push({ id: "A'", x: radius, y: height, z: 0 });
      edges.push({ from: 'O', to: 'A', style: 'dashed', label: `R=${radius}` });
      edges.push({ from: 'A', to: "A'", style: 'solid', label: 'Đường sinh' });
    }

    return {
      dimension: '3D',
      title: 'Khối trụ tròn xoay',
      description: `Khối trụ với tâm đáy dưới O, tâm đáy trên O', bán kính R=${radius}, chiều cao h=${height}.`,
      vertices,
      edges,
      circles: [
        { id: 'c-bottom', center: { x: 0, y: 0, z: 0 }, radius, plane: 'XZ', style: 'solid', label: `Đáy dưới (O; ${radius})` },
        { id: 'c-top', center: { x: 0, y: height, z: 0 }, radius, plane: 'XZ', style: 'solid', label: `Đáy trên (O'; ${radius})` }
      ]
    };
  }

  // 0. Method of Exhaustion / Đa giác đều nội tiếp đường tròn
  if (lower.includes('kiệt sức') || lower.includes('vô cùng') || lower.includes('nhân đôi') || lower.includes('đa giác đều')) {
    const R = 3;
    const vertices: Vertex[] = [{ id: 'O', x: 0, y: 0, z: 0 }];
    const edges: Edge[] = [];
    const n = 6; // Hexagon
    const labels = ['A', 'B', 'C', 'D', 'E', 'F'];

    for (let i = 0; i < n; i++) {
      const angle = (i * 2 * Math.PI) / n - Math.PI / 2;
      const x = Math.round(R * Math.cos(angle) * 100) / 100;
      const y = Math.round(R * Math.sin(angle) * 100) / 100;
      const id = labels[i] || `P${i + 1}`;
      vertices.push({ id, x, y, z: 0 });
    }

    for (let i = 0; i < n; i++) {
      const vFrom = labels[i];
      const vTo = labels[(i + 1) % n];
      edges.push({ from: vFrom, to: vTo, style: 'solid' });
      edges.push({ from: 'O', to: vFrom, style: 'dashed', label: i === 0 ? `R=${R}` : undefined });
    }

    return {
      dimension: '2D',
      title: 'Phương pháp Kiệt sức - Đa giác đều nội tiếp Đường tròn',
      description: `Đường tròn (O; R=${R}) và lục giác đều ABCDEF nội tiếp. Khi số cạnh n → ∞, chu vi P_n → 2πR và diện tích S_n → πR².`,
      vertices,
      edges,
      circles: [
        { id: 'c-exhaustion-base', center: { x: 0, y: 0, z: 0 }, radius: R, plane: 'XY', style: 'solid', color: '#38bdf8', label: `Đường tròn ngoại tiếp (O; R=${R})` }
      ]
    };
  }

  // 0. Sphere / Cầu
  if (lower.includes('cầu') || lower.includes('sphere')) {
    let radius = 3;
    const rMatch = promptText.match(/(?:r|bán kính)\s*(?:=|là)?\s*(\d+(?:\.\d+)?)/i);
    if (rMatch) radius = parseFloat(rMatch[1]) || 3;

    return {
      dimension: '3D',
      title: 'Mặt cầu / Khối cầu tâm O',
      description: `Mặt cầu tâm O(0,0,0) bán kính R=${radius}.`,
      vertices: [
        { id: 'O', x: 0, y: 0, z: 0 },
        { id: 'A', x: radius, y: 0, z: 0 },
      ],
      edges: [
        { from: 'O', to: 'A', style: 'dashed', label: `R=${radius}` },
      ],
      circles: [
        { id: 'c-equator', center: { x: 0, y: 0, z: 0 }, radius, plane: 'XZ', style: 'solid', label: `Đường tròn xích đạo (O; R=${radius})` },
        { id: 'c-meridian', center: { x: 0, y: 0, z: 0 }, radius, plane: 'XY', style: 'dashed', label: `Đường tròn kinh tuyến` }
      ]
    };
  }

  // 0. Circle / Đường tròn tâm O
  if (lower.includes('đường tròn') || lower.includes('tròn') || lower.includes('tâm o')) {
    return {
      dimension: '2D',
      title: 'Đường tròn tâm O và Tam giác ABC (Chế độ Phân tích Tự động)',
      description: 'Đường tròn (O; R=3) và các đỉnh A, B, C nội tiếp trên mặt phẳng XY.',
      vertices: [
        { id: 'O', x: 0, y: 0, z: 0 },
        { id: 'A', x: 0, y: 3, z: 0 },
        { id: 'B', x: 2.6, y: -1.5, z: 0 },
        { id: 'C', x: -2.6, y: -1.5, z: 0 },
      ],
      edges: [
        { from: 'A', to: 'B', style: 'solid' },
        { from: 'B', to: 'C', style: 'solid' },
        { from: 'C', to: 'A', style: 'solid' },
        { from: 'O', to: 'A', style: 'dashed', label: 'R' },
        { from: 'O', to: 'B', style: 'dashed' },
        { from: 'O', to: 'C', style: 'dashed' },
      ],
      circles: [
        { id: 'c-main', center: { x: 0, y: 0, z: 0 }, radius: 3, plane: 'XY', style: 'solid', label: 'Đường tròn (O)' }
      ]
    };
  }

  // 1. Pyramid S.ABCD
  if (lower.includes('s.abcd') || (lower.includes('chóp') && lower.includes('abcd'))) {
    return {
      dimension: '3D',
      title: 'Hình chóp S.ABCD (Chế độ Phân tích Tự động)',
      description: 'Hình chóp S.ABCD đáy hình vuông ABCD nằm trên mặt phẳng XZ (y=0). Cạnh SA vuông góc với đáy.',
      vertices: [
        { id: 'A', x: -2, y: 0, z: 2 },
        { id: 'B', x: 2, y: 0, z: 2 },
        { id: 'C', x: 2, y: 0, z: -2 },
        { id: 'D', x: -2, y: 0, z: -2 },
        { id: 'S', x: -2, y: 5, z: 2 },
      ],
      edges: [
        { from: 'A', to: 'B', style: 'solid', label: 'a' },
        { from: 'B', to: 'C', style: 'solid' },
        { from: 'C', to: 'D', style: 'solid' },
        { from: 'D', to: 'A', style: 'dashed' },
        { from: 'S', to: 'A', style: 'dashed', label: 'h' },
        { from: 'S', to: 'B', style: 'solid' },
        { from: 'S', to: 'C', style: 'solid' },
        { from: 'S', to: 'D', style: 'solid' },
      ],
      faces: [
        { vertices: ['A', 'B', 'C', 'D'], color: '#3b82f6', opacity: 0.15 },
        { vertices: ['S', 'A', 'B'], color: '#10b981', opacity: 0.2 },
        { vertices: ['S', 'B', 'C'], color: '#f59e0b', opacity: 0.2 },
        { vertices: ['S', 'C', 'D'], color: '#8b5cf6', opacity: 0.15 },
        { vertices: ['S', 'D', 'A'], color: '#ec4899', opacity: 0.15 },
      ]
    };
  }

  // 2. Tetrahedron or Pyramid S.ABC
  if (lower.includes('s.abc') || lower.includes('tứ diện') || (lower.includes('chóp') && lower.includes('abc'))) {
    return {
      dimension: '3D',
      title: 'Hình chóp tam giác S.ABC (Chế độ Phân tích Tự động)',
      description: 'Hình chóp tam giác với đáy ABC thuộc mặt phẳng XZ, đỉnh S ở trên.',
      vertices: [
        { id: 'A', x: -2, y: 0, z: 1.5 },
        { id: 'B', x: 2, y: 0, z: 1.5 },
        { id: 'C', x: 0, y: 0, z: -2 },
        { id: 'S', x: 0, y: 4.5, z: 0 },
      ],
      edges: [
        { from: 'A', to: 'B', style: 'solid' },
        { from: 'B', to: 'C', style: 'solid' },
        { from: 'C', to: 'A', style: 'dashed' },
        { from: 'S', to: 'A', style: 'solid' },
        { from: 'S', to: 'B', style: 'solid' },
        { from: 'S', to: 'C', style: 'solid' },
      ],
      faces: [
        { vertices: ['A', 'B', 'C'], color: '#6366f1', opacity: 0.15 },
        { vertices: ['S', 'A', 'B'], color: '#06b6d4', opacity: 0.2 },
        { vertices: ['S', 'B', 'C'], color: '#10b981', opacity: 0.2 },
        { vertices: ['S', 'C', 'A'], color: '#f59e0b', opacity: 0.2 },
      ]
    };
  }

  // 3. Cube or Parallelopiped
  if (lower.includes('lập phương') || lower.includes('hộp chữ nhật') || lower.includes("a'b'c'd'")) {
    return {
      dimension: '3D',
      title: 'Hình lập phương ABCD.A\'B\'C\'D\' (Chế độ Phân tích Tự động)',
      description: 'Hình lập phương với 8 đỉnh, đáy ABCD và đáy trên A\'B\'C\'D\'.',
      vertices: [
        { id: 'A', x: -2, y: 0, z: 2 },
        { id: 'B', x: 2, y: 0, z: 2 },
        { id: 'C', x: 2, y: 0, z: -2 },
        { id: 'D', x: -2, y: 0, z: -2 },
        { id: "A'", x: -2, y: 4, z: 2 },
        { id: "B'", x: 2, y: 4, z: 2 },
        { id: "C'", x: 2, y: 4, z: -2 },
        { id: "D'", x: -2, y: 4, z: -2 },
      ],
      edges: [
        { from: 'A', to: 'B', style: 'solid' },
        { from: 'B', to: 'C', style: 'solid' },
        { from: 'C', to: 'D', style: 'solid' },
        { from: 'D', to: 'A', style: 'dashed' },
        { from: "A'", to: "B'", style: 'solid' },
        { from: "B'", to: "C'", style: 'solid' },
        { from: "C'", to: "D'", style: 'solid' },
        { from: "D'", to: "A'", style: 'solid' },
        { from: 'A', to: "A'", style: 'dashed' },
        { from: 'B', to: "B'", style: 'solid' },
        { from: 'C', to: "C'", style: 'solid' },
        { from: 'D', to: "D'", style: 'solid' },
      ],
      faces: [
        { vertices: ['A', 'B', 'C', 'D'], color: '#3b82f6', opacity: 0.15 },
        { vertices: ["A'", "B'", "C'", "D'"], color: '#3b82f6', opacity: 0.15 },
      ]
    };
  }

  // 4. Prism ABC.A'B'C'
  if (lower.includes('lăng trụ') || lower.includes("a'b'c'")) {
    return {
      dimension: '3D',
      title: 'Lăng trụ ABC.A\'B\'C\' (Chế độ Phân tích Tự động)',
      description: 'Lăng trụ đứng tam giác với hai đáy ABC và A\'B\'C\'.',
      vertices: [
        { id: 'A', x: -1.5, y: 0, z: 1 },
        { id: 'B', x: 1.5, y: 0, z: 1 },
        { id: 'C', x: -1.5, y: 0, z: -2.5 },
        { id: "A'", x: -1.5, y: 4.5, z: 1 },
        { id: "B'", x: 1.5, y: 4.5, z: 1 },
        { id: "C'", x: -1.5, y: 4.5, z: -2.5 },
      ],
      edges: [
        { from: 'A', to: 'B', style: 'solid' },
        { from: 'B', to: 'C', style: 'solid' },
        { from: 'C', to: 'A', style: 'dashed' },
        { from: "A'", to: "B'", style: 'solid' },
        { from: "B'", to: "C'", style: 'solid' },
        { from: "C'", to: "A'", style: 'solid' },
        { from: 'A', to: "A'", style: 'dashed' },
        { from: 'B', to: "B'", style: 'solid' },
        { from: 'C', to: "C'", style: 'solid' },
      ],
      faces: [
        { vertices: ['A', 'B', 'C'], color: '#6366f1', opacity: 0.15 },
        { vertices: ["A'", "B'", "C'"], color: '#6366f1', opacity: 0.15 },
      ]
    };
  }

  // 5. 2D Triangle
  if (lower.includes('tam giác')) {
    return {
      dimension: '2D',
      title: 'Tam giác ABC (Chế độ Phân tích Tự động)',
      description: 'Tam giác ABC phẳng trên mặt phẳng XY.',
      vertices: [
        { id: 'A', x: -2, y: -1.5, z: 0 },
        { id: 'B', x: 2, y: -1.5, z: 0 },
        { id: 'C', x: -0.5, y: 2.5, z: 0 },
      ],
      edges: [
        { from: 'A', to: 'B', style: 'solid' },
        { from: 'B', to: 'C', style: 'solid' },
        { from: 'C', to: 'A', style: 'solid' },
      ],
      faces: [
        { vertices: ['A', 'B', 'C'], color: '#3b82f6', opacity: 0.15 }
      ]
    };
  }

  return null;
}
