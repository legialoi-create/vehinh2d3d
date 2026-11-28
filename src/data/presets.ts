import { PresetSample } from '../types';

export const PRESET_SAMPLES: PresetSample[] = [
  {
    id: 'pyramid-sabcd',
    title: 'Hình chóp S.ABCD (SA ⊥ Đáy)',
    category: '3D - Hình Chóp',
    prompt: 'Hình chóp S.ABCD có đáy ABCD là hình vuông cạnh 4, SA vuông góc với mặt phẳng đáy ABCD, chiều cao SA = 5. Vẽ hình và đường cao AH vuông góc với SB.',
    data: {
      dimension: '3D',
      title: 'Hình chóp S.ABCD (SA ⊥ (ABCD))',
      description: 'Đáy ABCD nằm trên mặt phẳng XZ. SA vuông góc đáy tại A. Đỉnh S ở phía trên. AH là đường cao trong tam giác SAB.',
      vertices: [
        { id: 'A', x: -2, y: 0, z: 2 },
        { id: 'B', x: 2, y: 0, z: 2 },
        { id: 'C', x: 2, y: 0, z: -2 },
        { id: 'D', x: -2, y: 0, z: -2 },
        { id: 'S', x: -2, y: 5, z: 2 },
        { id: 'H', x: -2, y: 3.05, z: 2 } // H thuộc SB sao cho AH ⊥ SB
      ],
      edges: [
        { from: 'A', to: 'B', style: 'solid', label: 'a=4' },
        { from: 'B', to: 'C', style: 'solid' },
        { from: 'C', to: 'D', style: 'solid' },
        { from: 'D', to: 'A', style: 'dashed' },
        { from: 'S', to: 'A', style: 'dashed', label: 'h=5' },
        { from: 'S', to: 'B', style: 'solid' },
        { from: 'S', to: 'C', style: 'solid' },
        { from: 'S', to: 'D', style: 'solid' },
        { from: 'A', to: 'H', style: 'dashed', label: 'AH ⊥ SB' }
      ],
      faces: [
        { vertices: ['A', 'B', 'C', 'D'], color: '#3b82f6', opacity: 0.15 },
        { vertices: ['S', 'A', 'B'], color: '#10b981', opacity: 0.2 },
        { vertices: ['S', 'B', 'C'], color: '#f59e0b', opacity: 0.2 },
        { vertices: ['S', 'C', 'D'], color: '#8b5cf6', opacity: 0.15 },
        { vertices: ['S', 'D', 'A'], color: '#ec4899', opacity: 0.15 }
      ]
    }
  },
  {
    id: 'tetrahedron-abcd',
    title: 'Tứ diện đều ABCD',
    category: '3D - Hình Chóp',
    prompt: 'Tứ diện đều ABCD có tất cả các cạnh bằng 4. M là trung điểm của BC.',
    data: {
      dimension: '3D',
      title: 'Tứ diện đều ABCD',
      description: 'Tứ diện có 4 mặt là các tam giác đều bằng nhau. Đáy ABC nằm trên mặt phẳng XZ, A ở đỉnh chóp.',
      vertices: [
        { id: 'A', x: 0, y: 3.26, z: 0 },
        { id: 'B', x: 0, y: 0, z: 2.31 },
        { id: 'C', x: 2, y: 0, z: -1.15 },
        { id: 'D', x: -2, y: 0, z: -1.15 },
        { id: 'M', x: 1, y: 0, z: 0.58 }
      ],
      edges: [
        { from: 'B', to: 'C', style: 'solid', label: '4' },
        { from: 'C', to: 'D', style: 'solid' },
        { from: 'D', to: 'B', style: 'dashed' },
        { from: 'A', to: 'B', style: 'solid' },
        { from: 'A', to: 'C', style: 'solid' },
        { from: 'A', to: 'D', style: 'solid' },
        { from: 'A', to: 'M', style: 'dashed', label: 'Trung tuyến AM' }
      ],
      faces: [
        { vertices: ['B', 'C', 'D'], color: '#6366f1', opacity: 0.15 },
        { vertices: ['A', 'B', 'C'], color: '#06b6d4', opacity: 0.2 },
        { vertices: ['A', 'C', 'D'], color: '#10b981', opacity: 0.2 },
        { vertices: ['A', 'D', 'B'], color: '#f59e0b', opacity: 0.2 }
      ]
    }
  },
  {
    id: 'cube-abcd',
    title: 'Hình lập phương ABCD.A\'B\'C\'D\'',
    category: '3D - Lăng Trụ & Đa Diện',
    prompt: 'Hình lập phương ABCD.A\'B\'C\'D\' cạnh bằng 4. Vẽ đường chéo A\'C.',
    data: {
      dimension: '3D',
      title: 'Hình lập phương ABCD.A\'B\'C\'D\'',
      description: 'Khối lập phương với 8 đỉnh, 12 cạnh bằng nhau, đáy ABCD bên dưới và A\'B\'C\'D\' bên trên.',
      vertices: [
        { id: 'A', x: -2, y: 0, z: 2 },
        { id: 'B', x: 2, y: 0, z: 2 },
        { id: 'C', x: 2, y: 0, z: -2 },
        { id: 'D', x: -2, y: 0, z: -2 },
        { id: 'A\'', x: -2, y: 4, z: 2 },
        { id: 'B\'', x: 2, y: 4, z: 2 },
        { id: 'C\'', x: 2, y: 4, z: -2 },
        { id: 'D\'', x: -2, y: 4, z: -2 }
      ],
      edges: [
        { from: 'A', to: 'B', style: 'solid' },
        { from: 'B', to: 'C', style: 'solid' },
        { from: 'C', to: 'D', style: 'solid' },
        { from: 'D', to: 'A', style: 'dashed' },
        { from: 'A\'', to: 'B\'', style: 'solid' },
        { from: 'B\'', to: 'C\'', style: 'solid' },
        { from: 'C\'', to: 'D\'', style: 'solid' },
        { from: 'D\'', to: 'A\'', style: 'solid' },
        { from: 'A', to: 'A\'', style: 'dashed' },
        { from: 'B', to: 'B\'', style: 'solid' },
        { from: 'C', to: 'C\'', style: 'solid' },
        { from: 'D', to: 'D\'', style: 'solid' },
        { from: 'A\'', to: 'C', style: 'dashed', label: 'Đường chéo A\'C' }
      ],
      faces: [
        { vertices: ['A', 'B', 'C', 'D'], color: '#3b82f6', opacity: 0.15 },
        { vertices: ['A\'', 'B\'', 'C\'', 'D\''], color: '#3b82f6', opacity: 0.15 },
        { vertices: ['A', 'B', 'B\'', 'A\''], color: '#10b981', opacity: 0.15 },
        { vertices: ['B', 'C', 'C\'', 'B\''], color: '#f59e0b', opacity: 0.15 },
        { vertices: ['C', 'D', 'D\'', 'C\''], color: '#8b5cf6', opacity: 0.15 },
        { vertices: ['D', 'A', 'A\'', 'D\''], color: '#ec4899', opacity: 0.15 }
      ]
    }
  },
  {
    id: 'prism-abc',
    title: 'Hình lăng trụ đứng ABC.A\'B\'C\'',
    category: '3D - Lăng Trụ & Đa Diện',
    prompt: 'Hình lăng trụ đứng ABC.A\'B\'C\' có đáy ABC là tam giác vuông tại A, AB=3, AC=4, AA\'=5.',
    data: {
      dimension: '3D',
      title: 'Lăng trụ đứng ABC.A\'B\'C\'',
      description: 'Lăng trụ tam giác đứng với đáy dưới ABC và đáy trên A\'B\'C\', các cạnh bên vuông góc với đáy.',
      vertices: [
        { id: 'A', x: -1.5, y: 0, z: 1 },
        { id: 'B', x: 1.5, y: 0, z: 1 },
        { id: 'C', x: -1.5, y: 0, z: -3 },
        { id: 'A\'', x: -1.5, y: 5, z: 1 },
        { id: 'B\'', x: 1.5, y: 5, z: 1 },
        { id: 'C\'', x: -1.5, y: 5, z: -3 }
      ],
      edges: [
        { from: 'A', to: 'B', style: 'solid', label: '3' },
        { from: 'B', to: 'C', style: 'solid' },
        { from: 'C', to: 'A', style: 'dashed', label: '4' },
        { from: 'A\'', to: 'B\'', style: 'solid' },
        { from: 'B\'', to: 'C\'', style: 'solid' },
        { from: 'C\'', to: 'A\'', style: 'solid' },
        { from: 'A', to: 'A\'', style: 'dashed', label: 'h=5' },
        { from: 'B', to: 'B\'', style: 'solid' },
        { from: 'C', to: 'C\'', style: 'solid' }
      ],
      faces: [
        { vertices: ['A', 'B', 'C'], color: '#6366f1', opacity: 0.15 },
        { vertices: ['A\'', 'B\'', 'C\''], color: '#6366f1', opacity: 0.15 },
        { vertices: ['A', 'B', 'B\'', 'A\''], color: '#10b981', opacity: 0.15 },
        { vertices: ['B', 'C', 'C\'', 'B\''], color: '#f59e0b', opacity: 0.15 },
        { vertices: ['C', 'A', 'A\'', 'C\''], color: '#8b5cf6', opacity: 0.15 }
      ]
    }
  },
  {
    id: 'cone-so',
    title: 'Khối nón tròn xoay (Đáy tâm O, bán kính R=3, chiều cao SO=4)',
    category: '3D - Khối Tròn Xoay',
    prompt: 'Khối nón tròn xoay có bán kính đáy R = 3, chiều cao SO = 4. O là tâm đường tròn đáy.',
    data: {
      dimension: '3D',
      title: 'Khối nón tròn xoay (Tâm O, Đỉnh S)',
      description: 'Đường tròn đáy tâm O nằm trên mặt phẳng XZ (Y=0), bán kính R=3. Đỉnh S nằm trên trục đứng Y cách O khoảng h=4. A, B là hai điểm trên đường tròn đáy.',
      vertices: [
        { id: 'O', x: 0, y: 0, z: 0 },
        { id: 'S', x: 0, y: 4, z: 0 },
        { id: 'A', x: 3, y: 0, z: 0 },
        { id: 'B', x: -3, y: 0, z: 0 },
      ],
      edges: [
        { from: 'S', to: 'O', style: 'dashed', label: 'h=4' },
        { from: 'O', to: 'A', style: 'dashed', label: 'R=3' },
        { from: 'S', to: 'A', style: 'solid', label: 'Đường sinh l' },
        { from: 'S', to: 'B', style: 'solid' },
      ],
      circles: [
        { id: 'c-base', center: { x: 0, y: 0, z: 0 }, radius: 3, plane: 'XZ', style: 'solid', label: 'Đường tròn (O; 3)' }
      ]
    }
  },
  {
    id: 'cylinder-oo',
    title: 'Khối trụ tròn xoay (Đường tròn đáy O và O\')',
    category: '3D - Khối Tròn Xoay',
    prompt: 'Khối trụ tròn xoay có bán kính đáy R = 2.5, chiều cao OO\' = 4.5. O và O\' là tâm hai đường tròn đáy.',
    data: {
      dimension: '3D',
      title: 'Khối trụ tròn xoay (Hai đáy tâm O, O\')',
      description: 'Đáy dưới tâm O (Y=0) và đáy trên tâm O\' (Y=4.5). Cạnh sinh AA\' nối hai đường tròn đáy.',
      vertices: [
        { id: 'O', x: 0, y: 0, z: 0 },
        { id: 'O\'', x: 0, y: 4.5, z: 0 },
        { id: 'A', x: 2.5, y: 0, z: 0 },
        { id: 'A\'', x: 2.5, y: 4.5, z: 0 },
        { id: 'B', x: -2.5, y: 0, z: 0 },
        { id: 'B\'', x: -2.5, y: 4.5, z: 0 },
      ],
      edges: [
        { from: 'O', to: 'O\'', style: 'dashed', label: 'h=4.5' },
        { from: 'O', to: 'A', style: 'dashed', label: 'R=2.5' },
        { from: 'A', to: 'A\'', style: 'solid', label: 'Đường sinh' },
        { from: 'B', to: 'B\'', style: 'solid' },
      ],
      circles: [
        { id: 'c-bottom', center: { x: 0, y: 0, z: 0 }, radius: 2.5, plane: 'XZ', style: 'solid', label: 'Đáy dưới (O)' },
        { id: 'c-top', center: { x: 0, y: 4.5, z: 0 }, radius: 2.5, plane: 'XZ', style: 'solid', label: 'Đáy trên (O\')' }
      ]
    }
  },
  {
    id: 'sphere-o',
    title: 'Khối cầu tâm O (Bán kính R=3)',
    category: '3D - Khối Tròn Xoay',
    prompt: 'Khối cầu / Mặt cầu có tâm O(0,0,0) và bán kính R = 3. Đường tròn xích đạo nằm trên mặt phẳng XZ.',
    data: {
      dimension: '3D',
      title: 'Mặt cầu tâm O (Bán kính R=3)',
      description: 'Khối cầu 3D với đường tròn xích đạo (mặt phẳng XZ) và đường tròn kinh tuyến (mặt phẳng XY).',
      vertices: [
        { id: 'O', x: 0, y: 0, z: 0 },
        { id: 'A', x: 3, y: 0, z: 0 },
      ],
      edges: [
        { from: 'O', to: 'A', style: 'dashed', label: 'R=3' },
      ],
      circles: [
        { id: 'c-equator', center: { x: 0, y: 0, z: 0 }, radius: 3, plane: 'XZ', style: 'solid', label: 'Xích đạo (O; R=3)' },
        { id: 'c-meridian', center: { x: 0, y: 0, z: 0 }, radius: 3, plane: 'XY', style: 'dashed', label: 'Kinh tuyến' }
      ]
    }
  },
  {
    id: 'circle-o-2d',
    title: 'Đường tròn tâm O và Tam giác ABC nội tiếp',
    category: '2D - Phẳng',
    prompt: 'Đường tròn tâm O bán kính R = 3cm. Tam giác ABC nội tiếp đường tròn tâm O với A, B, C nằm trên đường tròn.',
    data: {
      dimension: '2D',
      title: 'Đường tròn (O) & Tam giác ABC nội tiếp',
      description: 'Đường tròn tâm O(0,0) bán kính R=3 trên mặt phẳng 2D XY. Các đỉnh A, B, C nằm trên đường tròn.',
      vertices: [
        { id: 'O', x: 0, y: 0, z: 0 },
        { id: 'A', x: 0, y: 3, z: 0 },
        { id: 'B', x: 2.598, y: -1.5, z: 0 },
        { id: 'C', x: -2.598, y: -1.5, z: 0 },
      ],
      edges: [
        { from: 'A', to: 'B', style: 'solid' },
        { from: 'B', to: 'C', style: 'solid' },
        { from: 'C', to: 'A', style: 'solid' },
        { from: 'O', to: 'A', style: 'dashed', label: 'R=3' },
        { from: 'O', to: 'B', style: 'dashed' },
        { from: 'O', to: 'C', style: 'dashed' },
      ],
      circles: [
        { id: 'c-main', center: { x: 0, y: 0, z: 0 }, radius: 3, plane: 'XY', style: 'solid', label: 'Đường tròn (O; 3cm)' }
      ]
    }
  },
  {
    id: 'triangle-2d-height',
    title: 'Tam giác ABC vuông tại A có đường cao AH',
    category: '2D - Phẳng',
    prompt: 'Tam giác ABC vuông tại A có AB = 3cm, AC = 4cm. Kẻ đường cao AH và đường trung tuyến AM.',
    data: {
      dimension: '2D',
      title: 'Tam giác ABC vuông tại A',
      description: 'Hình học 2D nằm trên mặt phẳng XY. A là góc vuông tại gốc (0,0), B trên trục X, C trên trục Y.',
      vertices: [
        { id: 'A', x: -2, y: -1.5, z: 0 },
        { id: 'B', x: 2, y: -1.5, z: 0 },
        { id: 'C', x: -2, y: 2.5, z: 0 },
        { id: 'H', x: -0.56, y: -0.06, z: 0 },
        { id: 'M', x: 0, y: 0.5, z: 0 }
      ],
      edges: [
        { from: 'A', to: 'B', style: 'solid', label: '3cm' },
        { from: 'A', to: 'C', style: 'solid', label: '4cm' },
        { from: 'B', to: 'C', style: 'solid', label: 'BC=5cm' },
        { from: 'A', to: 'H', style: 'solid', label: 'Đường cao AH' },
        { from: 'A', to: 'M', style: 'dashed', label: 'Trung tuyến AM' }
      ],
      faces: [
        { vertices: ['A', 'B', 'C'], color: '#3b82f6', opacity: 0.15 }
      ]
    }
  }
];
