export interface Vertex {
  id: string;
  x: number;
  y: number;
  z: number;
  label?: string;
  color?: string;
  hidden?: boolean;
}

export interface Edge {
  from: string;
  to: string;
  style?: 'solid' | 'dashed';
  color?: string;
  label?: string;
}

export interface Face {
  vertices: string[];
  color?: string;
  opacity?: number;
}

export interface Circle {
  id?: string;
  type?: 'circle' | 'base' | string;
  center: { x: number; y: number; z: number };
  radius: number;
  plane?: 'XY' | 'XZ' | 'YZ';
  style?: 'solid' | 'dashed';
  color?: string;
  label?: string;
}

export interface GeometryData {
  dimension: '2D' | '3D';
  title: string;
  description: string;
  vertices: Vertex[];
  edges: Edge[];
  faces?: Face[];
  circles?: Circle[];
  objects?: any[];
}

export interface PresetSample {
  id: string;
  title: string;
  category: '3D - Hình Chóp' | '3D - Lăng Trụ & Đa Diện' | '3D - Khối Tròn Xoay' | '2D - Phẳng';
  prompt: string;
  data: GeometryData;
}
