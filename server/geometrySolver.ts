/**
 * Deterministic Analytical Geometry Constraint Solver.
 *
 * Ensures exact coordinates for line-line intersections, midpoints,
 * perpendicular feet (altitudes), angle-bisector intersections, and
 * collinear points — eliminating LLM floating-point approximation drift
 * (especially in 2D plane geometry).
 */

export interface GeoVertex {
  id: string;
  x: number;
  y: number;
  z?: number;
}

export interface GeoEdge {
  from: string;
  to: string;
  style?: string;
  label?: string;
  ticks?: number;
  parallelGroup?: number;
}

export interface GeoAngle {
  vertex: string;
  from: string;
  to: string;
  type?: string;
  marks?: number;
  label?: string;
  color?: string;
}

export interface GeoConstraint {
  type:
    | "intersection"
    | "midpoint"
    | "foot"
    | "bisector_intersection"
    | "collinear_ratio";
  point: string;
  line1?: [string, string];
  line2?: [string, string];
  of?: [string, string];
  from?: string;
  to?: string;
  line?: [string, string];
  vertex?: string;
  ray1?: string;
  ray2?: string;
  t?: number;
  _source?: "explicit" | "text";
}

export interface GeoData {
  dimension?: string;
  title?: string;
  extractedPrompt?: string;
  description?: string;
  vertices?: GeoVertex[];
  edges?: GeoEdge[];
  angles?: GeoAngle[];
  faces?: any[];
  circles?: any[];
  solids?: any[];
  constraints?: GeoConstraint[];
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function roundCoord(val: number): number {
  if (!Number.isFinite(val)) return 0;
  const r = Math.round(val * 10000) / 10000;
  return Object.is(r, -0) ? 0 : r;
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function dist2(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function len3(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

function norm3(v: Vec3): Vec3 | null {
  const l = len3(v);
  if (l < 1e-9) return null;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

/**
 * Exact intersection of infinite lines (A, B) and (C, D) in 2D (XY plane).
 * Returns { point, t, u } where point = A + t*(B-A) = C + u*(D-C), or null if parallel.
 */
function intersectLines2D(
  a: Vec3,
  b: Vec3,
  c: Vec3,
  d: Vec3
): { point: Vec3; t: number; u: number } | null {
  const dx1 = b.x - a.x;
  const dy1 = b.y - a.y;
  const dx2 = d.x - c.x;
  const dy2 = d.y - c.y;

  const len1 = Math.hypot(dx1, dy1);
  const len2 = Math.hypot(dx2, dy2);
  if (len1 < 1e-8 || len2 < 1e-8) return null;

  const denom = dx1 * dy2 - dy1 * dx2;
  // Reject parallel or nearly parallel lines (sin(angle) < ~0.005 rad)
  if (Math.abs(denom) < 5e-3 * len1 * len2) return null;

  const t = ((c.x - a.x) * dy2 - (c.y - a.y) * dx2) / denom;
  const u = ((c.x - a.x) * dy1 - (c.y - a.y) * dx1) / denom;

  return {
    point: {
      x: a.x + t * dx1,
      y: a.y + t * dy1,
      z: 0,
    },
    t,
    u,
  };
}

/**
 * Exact intersection (or closest midpoint for coplanar lines) of lines (A, B) and (C, D) in 3D.
 */
function intersectLines3D(
  a: Vec3,
  b: Vec3,
  c: Vec3,
  d: Vec3
): { point: Vec3; t: number; u: number; gap: number } | null {
  const uVec = sub3(b, a);
  const vVec = sub3(d, c);
  const w0 = sub3(a, c);

  const aDot = dot3(uVec, uVec);
  const bDot = dot3(uVec, vVec);
  const cDot = dot3(vVec, vVec);
  const dDot = dot3(uVec, w0);
  const eDot = dot3(vVec, w0);

  if (aDot < 1e-10 || cDot < 1e-10) return null;

  const denom = aDot * cDot - bDot * bDot;
  if (denom < 1e-4 * aDot * cDot) return null; // Parallel lines

  const t = (bDot * eDot - cDot * dDot) / denom;
  const u = (aDot * eDot - bDot * dDot) / denom;

  const p1: Vec3 = {
    x: a.x + t * uVec.x,
    y: a.y + t * uVec.y,
    z: a.z + t * uVec.z,
  };
  const p2: Vec3 = {
    x: c.x + u * vVec.x,
    y: c.y + u * vVec.y,
    z: c.z + u * vVec.z,
  };
  const gap = dist3(p1, p2);

  return {
    point: {
      x: (p1.x + p2.x) * 0.5,
      y: (p1.y + p2.y) * 0.5,
      z: (p1.z + p2.z) * 0.5,
    },
    t,
    u,
    gap,
  };
}

function projectPointOntoLine(p: Vec3, a: Vec3, b: Vec3, is2D: boolean): Vec3 | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = is2D ? 0 : b.z - a.z;
  const lenSq = dx * dx + dy * dy + dz * dz;
  if (lenSq < 1e-10) return null;
  const t =
    ((p.x - a.x) * dx + (p.y - a.y) * dy + (is2D ? 0 : (p.z - a.z) * dz)) /
    lenSq;
  return {
    x: a.x + t * dx,
    y: a.y + t * dy,
    z: is2D ? 0 : a.z + t * dz,
  };
}

function computeBoundingBox(vertices: GeoVertex[]): {
  center: Vec3;
  diag: number;
} {
  if (vertices.length === 0) {
    return { center: { x: 0, y: 0, z: 0 }, diag: 10 };
  }
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (const v of vertices) {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
    const z = v.z || 0;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const diag = Math.max(
    1,
    Math.hypot(maxX - minX, maxY - minY, maxZ - minZ)
  );
  return {
    center: {
      x: (minX + maxX) * 0.5,
      y: (minY + maxY) * 0.5,
      z: (minZ + maxZ) * 0.5,
    },
    diag,
  };
}

/**
 * Splits a segment token (e.g. "AC", "A'B", "M1N") into two known vertex IDs.
 */
function splitSegmentToken(
  token: string,
  knownIds: Set<string>,
  sortedIds: string[]
): [string, string] | null {
  const clean = token.trim();
  if (!clean) return null;
  for (const id1 of sortedIds) {
    if (clean.startsWith(id1)) {
      const rest = clean.slice(id1.length);
      if (rest && knownIds.has(rest) && id1 !== rest) {
        return [id1, rest];
      }
    }
  }
  return null;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Extracts geometric constraints (midpoints, perpendicular feet, line intersections)
 * directly from Vietnamese / English problem text & description as a deterministic fallback.
 */
function extractConstraintsFromText(
  text: string,
  knownIds: Set<string>
): GeoConstraint[] {
  if (!text || knownIds.size < 3) return [];

  // Sort longest IDs first (e.g. "A'", "A1" before "A")
  const sortedIds = Array.from(knownIds)
    .filter((id) => /^[A-Za-z][A-Za-z0-9'_]*$/.test(id) && id.length <= 4)
    .sort((a, b) => b.length - a.length);

  if (sortedIds.length < 3) return [];

  const vPattern = `(?:${sortedIds.map(escapeRegex).join("|")})`;
  // A segment token is two vertex IDs concatenated directly (e.g. AC, A'B)
  const segPattern = `(?:${vPattern}${vPattern})`;
  const boundL = `(?<![A-Za-z0-9'_])`;
  const boundR = `(?![A-Za-z0-9'_])`;

  const extracted: GeoConstraint[] = [];
  const seenKey = new Set<string>();

  const pushUnique = (c: GeoConstraint) => {
    const key = `${c.type}:${c.point}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    extracted.push(c);
  };

  // 1. Midpoints:
  // "M là trung điểm (của) (đoạn/cạnh) BC" or "trung điểm M của BC"
  const midRegex1 = new RegExp(
    `${boundL}(${vPattern})${boundR}\\s+là\\s+trung\\s+điểm\\s+(?:của\\s+)?(?:(?:đoạn\\s+thẳng|đoạn|cạnh)\\s+)?${boundL}(${segPattern})${boundR}`,
    "gi"
  );
  for (const m of text.matchAll(midRegex1)) {
    const p = m[1];
    const seg = splitSegmentToken(m[2], knownIds, sortedIds);
    if (knownIds.has(p) && seg && seg[0] !== p && seg[1] !== p) {
      pushUnique({ type: "midpoint", point: p, of: seg, _source: "text" });
    }
  }

  const midRegex2 = new RegExp(
    `trung\\s+điểm\\s+${boundL}(${vPattern})${boundR}\\s+(?:của\\s+)?(?:(?:đoạn\\s+thẳng|đoạn|cạnh)\\s+)?${boundL}(${segPattern})${boundR}`,
    "gi"
  );
  for (const m of text.matchAll(midRegex2)) {
    const p = m[1];
    const seg = splitSegmentToken(m[2], knownIds, sortedIds);
    if (knownIds.has(p) && seg && seg[0] !== p && seg[1] !== p) {
      pushUnique({ type: "midpoint", point: p, of: seg, _source: "text" });
    }
  }

  // "M, N lần lượt là trung điểm (của) AB và AC"
  const midPairRegex = new RegExp(
    `${boundL}(${vPattern})${boundR}\\s*(?:,|và)\\s*${boundL}(${vPattern})${boundR}\\s+lần\\s+lượt\\s+là\\s+trung\\s+điểm\\s+(?:của\\s+)?(?:(?:các\\s+cạnh|cạnh|đoạn)\\s+)?${boundL}(${segPattern})${boundR}\\s*(?:,|và)\\s*${boundL}(${segPattern})${boundR}`,
    "gi"
  );
  for (const m of text.matchAll(midPairRegex)) {
    const p1 = m[1];
    const p2 = m[2];
    const s1 = splitSegmentToken(m[3], knownIds, sortedIds);
    const s2 = splitSegmentToken(m[4], knownIds, sortedIds);
    if (knownIds.has(p1) && s1 && s1[0] !== p1 && s1[1] !== p1) {
      pushUnique({ type: "midpoint", point: p1, of: s1, _source: "text" });
    }
    if (knownIds.has(p2) && s2 && s2[0] !== p2 && s2[1] !== p2) {
      pushUnique({ type: "midpoint", point: p2, of: s2, _source: "text" });
    }
  }

  // 2. Perpendicular feet / altitudes:
  // "đường cao AH (H ∈ BC)" or "kẻ AH ⊥ BC (H ∈ BC)" or "kẻ AH vuông góc với BC tại H"
  const footRegex1 = new RegExp(
    `(?:đường\\s+cao|kẻ|hạ|vẽ)\\s+${boundL}(${segPattern})${boundR}\\s*(?:⊥|vuông\\s+góc\\s*(?:với)?)\\s*${boundL}(${segPattern})${boundR}(?:\\s*(?:tại|ở)\\s*${boundL}(${vPattern})${boundR})?`,
    "gi"
  );
  for (const m of text.matchAll(footRegex1)) {
    const segAlt = splitSegmentToken(m[1], knownIds, sortedIds);
    const segBase = splitSegmentToken(m[2], knownIds, sortedIds);
    const explicitFoot = m[3];
    if (segAlt && segBase) {
      const [u, v] = segAlt;
      const [b1, b2] = segBase;
      if (explicitFoot && (explicitFoot === v || explicitFoot === u)) {
        const from = explicitFoot === v ? u : v;
        if (explicitFoot !== b1 && explicitFoot !== b2) {
          pushUnique({
            type: "foot",
            point: explicitFoot,
            from,
            line: segBase,
            _source: "text",
          });
        }
      } else if (v !== b1 && v !== b2 && u !== b1 && u !== b2) {
        // Default Vietnamese convention: "kẻ AH ⊥ BC" -> H (second letter) is the foot
        pushUnique({
          type: "foot",
          point: v,
          from: u,
          line: segBase,
          _source: "text",
        });
      }
    }
  }

  const footRegex2 = new RegExp(
    `đường\\s+cao\\s+${boundL}(${segPattern})${boundR}\\s*\\(\\s*${boundL}(${vPattern})${boundR}\\s*(?:∈|thuộc)\\s*${boundL}(${segPattern})${boundR}\\s*\\)`,
    "gi"
  );
  for (const m of text.matchAll(footRegex2)) {
    const segAlt = splitSegmentToken(m[1], knownIds, sortedIds);
    const footId = m[2];
    const segBase = splitSegmentToken(m[3], knownIds, sortedIds);
    if (segAlt && segBase && (segAlt[0] === footId || segAlt[1] === footId)) {
      const from = segAlt[0] === footId ? segAlt[1] : segAlt[0];
      if (footId !== segBase[0] && footId !== segBase[1]) {
        pushUnique({
          type: "foot",
          point: footId,
          from,
          line: segBase,
          _source: "text",
        });
      }
    }
  }

  // 3. Line-line intersections:
  const addIntersection = (pRaw: string, s1Raw: string, s2Raw: string) => {
    const p = pRaw.trim();
    if (!knownIds.has(p)) return;
    const s1 = splitSegmentToken(s1Raw, knownIds, sortedIds);
    const s2 = splitSegmentToken(s2Raw, knownIds, sortedIds);
    if (!s1 || !s2) return;
    // Reject self-reference or two segments already sharing a vertex
    if (s1[0] === p || s1[1] === p || s2[0] === p || s2[1] === p) return;
    if (s1[0] === s2[0] || s1[0] === s2[1] || s1[1] === s2[0] || s1[1] === s2[1]) {
      return;
    }
    pushUnique({
      type: "intersection",
      point: p,
      line1: s1,
      line2: s2,
      _source: "text",
    });
  };

  const lineNoun =
    "(?:(?:hai\\s+)?(?:đường\\s+thẳng|đoạn\\s+thẳng|đường\\s+chéo|đường\\s+cao|đường\\s+trung\\s+tuyến|trung\\s+tuyến|đường\\s+phân\\s+giác|phân\\s+giác|cạnh|tia|đường)\\s+)?";

  // Pattern A: "AC cắt BD tại O" / "AC giao với BD ở O"
  const interRegexA = new RegExp(
    `${boundL}(${segPattern})${boundR}\\s*(?:cắt|giao(?:\\s+với)?)\\s*${lineNoun}${boundL}(${segPattern})${boundR}\\s*(?:tại|ở)\\s*(?:điểm\\s+)?${boundL}(${vPattern})${boundR}`,
    "gi"
  );
  for (const m of text.matchAll(interRegexA)) {
    addIntersection(m[3], m[1], m[2]);
  }

  // Pattern B: "AC và BD cắt nhau tại O" / "AC, BD giao nhau tại O"
  const interRegexB = new RegExp(
    `${boundL}(${segPattern})${boundR}\\s*(?:và|,)\\s*${lineNoun}${boundL}(${segPattern})${boundR}\\s*(?:cắt\\s+nhau|giao\\s+nhau)\\s*(?:tại|ở)\\s*(?:điểm\\s+)?${boundL}(${vPattern})${boundR}`,
    "gi"
  );
  for (const m of text.matchAll(interRegexB)) {
    addIntersection(m[3], m[1], m[2]);
  }

  // Pattern C: "giao điểm O của AC và BD"
  const interRegexC = new RegExp(
    `giao\\s+điểm\\s+${boundL}(${vPattern})${boundR}\\s+của\\s+${lineNoun}${boundL}(${segPattern})${boundR}\\s*(?:và|,)\\s*${lineNoun}${boundL}(${segPattern})${boundR}`,
    "gi"
  );
  for (const m of text.matchAll(interRegexC)) {
    addIntersection(m[1], m[2], m[3]);
  }

  // Pattern D: "O là giao điểm của AC và BD" / "O = AC ∩ BD"
  const interRegexD = new RegExp(
    `${boundL}(${vPattern})${boundR}\\s*(?:là\\s+giao\\s+điểm\\s+(?:của\\s+)?|=\\s*)${lineNoun}${boundL}(${segPattern})${boundR}\\s*(?:và|∩)\\s*${lineNoun}${boundL}(${segPattern})${boundR}`,
    "gi"
  );
  for (const m of text.matchAll(interRegexD)) {
    addIntersection(m[1], m[2], m[3]);
  }

  // Pattern E: "giao điểm của AC và BD là O"
  const interRegexE = new RegExp(
    `giao\\s+điểm\\s+của\\s+${lineNoun}${boundL}(${segPattern})${boundR}\\s*(?:và|,)\\s*${lineNoun}${boundL}(${segPattern})${boundR}\\s*(?:là|=)\\s*(?:điểm\\s+)?${boundL}(${vPattern})${boundR}`,
    "gi"
  );
  for (const m of text.matchAll(interRegexE)) {
    addIntersection(m[3], m[1], m[2]);
  }

  // Pattern F (English): "AC intersects BD at O" / "intersection O of AC and BD"
  const interRegexEn1 = new RegExp(
    `${boundL}(${segPattern})${boundR}\\s+intersect(?:s|ing)?\\s+${boundL}(${segPattern})${boundR}\\s+at\\s+(?:point\\s+)?${boundL}(${vPattern})${boundR}`,
    "gi"
  );
  for (const m of text.matchAll(interRegexEn1)) {
    addIntersection(m[3], m[1], m[2]);
  }

  return extracted;
}

function hasEdge(edges: GeoEdge[], a: string, b: string): boolean {
  return edges.some(
    (e) => (e.from === a && e.to === b) || (e.from === b && e.to === a)
  );
}

/**
 * Resolves and snaps geometric constraints on parsed geometry JSON so that
 * 2D (and coplanar 3D) line intersections, midpoints, altitudes, and angle
 * bisectors are 100% mathematically exact.
 */
export function solveGeometryConstraints(
  data: GeoData,
  problemText = ""
): GeoData {
  if (!data || !Array.isArray(data.vertices) || data.vertices.length === 0) {
    return data;
  }

  const is2D = data.dimension === "2D";
  const vertices = data.vertices;
  const edges: GeoEdge[] = Array.isArray(data.edges) ? data.edges : [];
  const angles: GeoAngle[] = Array.isArray(data.angles) ? data.angles : [];

  const vMap = new Map<string, GeoVertex>();
  for (const v of vertices) {
    if (!v || typeof v.id !== "string") continue;
    v.x = Number(v.x) || 0;
    v.y = Number(v.y) || 0;
    v.z = is2D ? 0 : Number(v.z) || 0;
    vMap.set(v.id, v);
  }

  const knownIds = new Set<string>(vMap.keys());
  const { center: bboxCenter, diag: bboxDiag } = computeBoundingBox(vertices);
  const maxAllowedRadius = Math.max(35, bboxDiag * 6);

  // Merge explicit constraints from AI with text-extracted constraints (explicit takes priority)
  const explicitConstraints: GeoConstraint[] = Array.isArray(data.constraints)
    ? data.constraints
        .filter((c) => c && typeof c.type === "string" && typeof c.point === "string")
        .map((c) => ({ ...c, _source: "explicit" as const }))
    : [];

  const combinedText = [
    problemText,
    typeof data.extractedPrompt === "string" ? data.extractedPrompt : "",
    typeof data.title === "string" ? data.title : "",
    typeof data.description === "string" ? data.description : "",
  ]
    .filter(Boolean)
    .join("\n");

  const textConstraints = extractConstraintsFromText(combinedText, knownIds);
  const explicitPoints = new Set(explicitConstraints.map((c) => c.point));

  const allConstraints: GeoConstraint[] = [
    ...explicitConstraints,
    ...textConstraints.filter((c) => !explicitPoints.has(c.point)),
  ];

  // Order constraints gently: midpoints & collinear ratios first, then feet & bisectors, then intersections
  const typePriority: Record<string, number> = {
    midpoint: 1,
    collinear_ratio: 1,
    foot: 2,
    bisector_intersection: 2,
    intersection: 3,
  };
  allConstraints.sort(
    (a, b) => (typePriority[a.type] || 9) - (typePriority[b.type] || 9)
  );

  const solvedPoints = new Set<string>();
  const solvedIntersections: Array<{
    point: string;
    line1: [string, string];
    line2: [string, string];
    t: number;
    u: number;
  }> = [];

  const toVec3 = (v: GeoVertex): Vec3 => ({
    x: v.x,
    y: v.y,
    z: is2D ? 0 : v.z || 0,
  });

  const applyPoint = (target: GeoVertex, next: Vec3): boolean => {
    if (!Number.isFinite(next.x) || !Number.isFinite(next.y) || !Number.isFinite(next.z)) {
      return false;
    }
    if (dist3(next, bboxCenter) > maxAllowedRadius) {
      return false;
    }
    target.x = roundCoord(next.x);
    target.y = roundCoord(next.y);
    target.z = is2D ? 0 : roundCoord(next.z);
    return true;
  };

  // Run up to 3 passes so chained constructions (e.g. M = mid(BC), N = mid(AC), G = AM ∩ BN) converge cleanly
  for (let pass = 0; pass < 3; pass++) {
    let anyChanged = false;

    for (const c of allConstraints) {
      const target = vMap.get(c.point);
      if (!target) continue;

      if (c.type === "midpoint" && Array.isArray(c.of) && c.of.length === 2) {
        const a = vMap.get(c.of[0]);
        const b = vMap.get(c.of[1]);
        if (!a || !b || a.id === target.id || b.id === target.id) continue;
        const next: Vec3 = {
          x: (a.x + b.x) * 0.5,
          y: (a.y + b.y) * 0.5,
          z: is2D ? 0 : ((a.z || 0) + (b.z || 0)) * 0.5,
        };
        if (dist3(toVec3(target), next) > 1e-4) anyChanged = true;
        if (applyPoint(target, next)) solvedPoints.add(target.id);
      } else if (
        c.type === "collinear_ratio" &&
        typeof c.from === "string" &&
        typeof c.to === "string" &&
        typeof c.t === "number" &&
        Number.isFinite(c.t)
      ) {
        const a = vMap.get(c.from);
        const b = vMap.get(c.to);
        if (!a || !b || a.id === target.id || b.id === target.id) continue;
        const next: Vec3 = {
          x: a.x + c.t * (b.x - a.x),
          y: a.y + c.t * (b.y - a.y),
          z: is2D ? 0 : (a.z || 0) + c.t * ((b.z || 0) - (a.z || 0)),
        };
        if (dist3(toVec3(target), next) > 1e-4) anyChanged = true;
        if (applyPoint(target, next)) solvedPoints.add(target.id);
      } else if (
        c.type === "foot" &&
        typeof c.from === "string" &&
        Array.isArray(c.line) &&
        c.line.length === 2
      ) {
        const fromV = vMap.get(c.from);
        const l1 = vMap.get(c.line[0]);
        const l2 = vMap.get(c.line[1]);
        if (!fromV || !l1 || !l2) continue;
        if (l1.id === target.id || l2.id === target.id) continue;
        const foot = projectPointOntoLine(
          toVec3(fromV),
          toVec3(l1),
          toVec3(l2),
          is2D
        );
        if (!foot) continue;
        if (dist3(toVec3(target), foot) > 1e-4) anyChanged = true;
        if (applyPoint(target, foot)) solvedPoints.add(target.id);
      } else if (
        c.type === "bisector_intersection" &&
        typeof c.vertex === "string" &&
        typeof c.ray1 === "string" &&
        typeof c.ray2 === "string" &&
        Array.isArray(c.line) &&
        c.line.length === 2
      ) {
        const vtx = vMap.get(c.vertex);
        const r1 = vMap.get(c.ray1);
        const r2 = vMap.get(c.ray2);
        const l1 = vMap.get(c.line[0]);
        const l2 = vMap.get(c.line[1]);
        if (!vtx || !r1 || !r2 || !l1 || !l2) continue;
        const u1 = norm3(sub3(toVec3(r1), toVec3(vtx)));
        const u2 = norm3(sub3(toVec3(r2), toVec3(vtx)));
        if (!u1 || !u2) continue;
        const bisDir: Vec3 = {
          x: u1.x + u2.x,
          y: u1.y + u2.y,
          z: is2D ? 0 : u1.z + u2.z,
        };
        if (len3(bisDir) < 1e-6) continue;
        const vtxPos = toVec3(vtx);
        const bisEnd: Vec3 = {
          x: vtxPos.x + bisDir.x,
          y: vtxPos.y + bisDir.y,
          z: is2D ? 0 : vtxPos.z + bisDir.z,
        };
        const hit = is2D
          ? intersectLines2D(vtxPos, bisEnd, toVec3(l1), toVec3(l2))
          : intersectLines3D(vtxPos, bisEnd, toVec3(l1), toVec3(l2));
        if (!hit) continue;
        if (!is2D && "gap" in hit && typeof hit.gap === "number" && hit.gap > 0.5) continue;
        if (dist3(toVec3(target), hit.point) > 1e-4) anyChanged = true;
        if (applyPoint(target, hit.point)) solvedPoints.add(target.id);
      } else if (
        c.type === "intersection" &&
        Array.isArray(c.line1) &&
        c.line1.length === 2 &&
        Array.isArray(c.line2) &&
        c.line2.length === 2
      ) {
        const a = vMap.get(c.line1[0]);
        const b = vMap.get(c.line1[1]);
        const cV = vMap.get(c.line2[0]);
        const d = vMap.get(c.line2[1]);
        if (!a || !b || !cV || !d) continue;
        if (
          a.id === target.id ||
          b.id === target.id ||
          cV.id === target.id ||
          d.id === target.id
        ) {
          continue;
        }
        const hit = is2D
          ? intersectLines2D(toVec3(a), toVec3(b), toVec3(cV), toVec3(d))
          : intersectLines3D(toVec3(a), toVec3(b), toVec3(cV), toVec3(d));
        if (!hit) continue;
        if (!is2D && "gap" in hit && typeof hit.gap === "number" && hit.gap > 0.5) continue;

        // If this constraint came only from regex text extraction, add a gentle sanity guard
        // against accidentally swapping unrelated vertices when the point already sits far away
        // (allow up to 1.5 * bboxDiag because LLM intersection guesses can be noticeably off!)
        if (
          c._source === "text" &&
          dist3(toVec3(target), hit.point) > bboxDiag * 2.5
        ) {
          continue;
        }

        if (dist3(toVec3(target), hit.point) > 1e-4) anyChanged = true;
        if (applyPoint(target, hit.point)) {
          solvedPoints.add(target.id);
          if (pass === 2 || !anyChanged) {
            solvedIntersections.push({
              point: target.id,
              line1: [a.id, b.id],
              line2: [cV.id, d.id],
              t: hit.t,
              u: hit.u,
            });
          }
        }
      }
    }

    if (!anyChanged) break;
  }

  // Ensure external ray-extension intersections visually connect to both lines if AI forgot the extension edge
  for (const si of solvedIntersections) {
    const checkExtension = (seg: [string, string], param: number) => {
      const [p1, p2] = seg;
      if (hasEdge(edges, si.point, p1) || hasEdge(edges, si.point, p2)) return;
      // Only add extension edge when intersection lies outside the segment
      if (param < -0.03) {
        edges.push({ from: p1, to: si.point, style: "dashed" });
      } else if (param > 1.03) {
        edges.push({ from: p2, to: si.point, style: "dashed" });
      }
    };
    checkExtension(si.line1, si.t);
    checkExtension(si.line2, si.u);
  }

  // Pure-geometric 2D auto-snapping backup (handles image problems or unusual phrasing without explicit constraints)
  if (is2D) {
    const adj = new Map<string, string[]>();
    for (const v of vertices) adj.set(v.id, []);
    for (const e of edges) {
      if (vMap.has(e.from) && vMap.has(e.to) && e.from !== e.to) {
        const listA = adj.get(e.from)!;
        const listB = adj.get(e.to)!;
        if (!listA.includes(e.to)) listA.push(e.to);
        if (!listB.includes(e.from)) listB.push(e.from);
      }
    }

    // Backup 1: Right-angle feet where H lies along an almost-straight edge pair B-H-C
    for (const ang of angles) {
      if (ang.type !== "right") continue;
      if (solvedPoints.has(ang.vertex)) continue;
      const hV = vMap.get(ang.vertex);
      const fromV = vMap.get(ang.from);
      const toV = vMap.get(ang.to);
      if (!hV || !fromV || !toV) continue;

      const neighbors = adj.get(hV.id) || [];
      // Check if either (fromV) or (toV) has a nearly opposite collinear partner through hV
      const tryBase = (rayEnd: GeoVertex, apex: GeoVertex): boolean => {
        const d1 = norm3(sub3(toVec3(rayEnd), toVec3(hV)));
        if (!d1) return false;
        let bestPartner: GeoVertex | null = null;
        let bestDot = -0.92; // within ~23 degrees of straight line
        for (const nbId of neighbors) {
          if (nbId === rayEnd.id || nbId === apex.id) continue;
          const nb = vMap.get(nbId);
          if (!nb) continue;
          const d2 = norm3(sub3(toVec3(nb), toVec3(hV)));
          if (!d2) continue;
          const dp = dot3(d1, d2);
          if (dp < bestDot) {
            bestDot = dp;
            bestPartner = nb;
          }
        }
        if (!bestPartner) return false;
        const foot = projectPointOntoLine(
          toVec3(apex),
          toVec3(bestPartner),
          toVec3(rayEnd),
          true
        );
        if (!foot) return false;
        if (dist2(toVec3(hV), foot) < bboxDiag * 0.25) {
          if (applyPoint(hV, foot)) {
            solvedPoints.add(hV.id);
            return true;
          }
        }
        return false;
      };

      if (!tryBase(toV, fromV)) {
        tryBase(fromV, toV);
      }
    }

    // Backup 2: Degree >= 4 vertex forming two slightly bent crossing straight lines (A-O-C and B-O-D)
    for (const v of vertices) {
      if (solvedPoints.has(v.id)) continue;
      const nbs = adj.get(v.id) || [];
      if (nbs.length < 4) continue;

      const vPos = toVec3(v);
      const collinearPairs: Array<{ a: GeoVertex; b: GeoVertex; dot: number }> = [];

      for (let i = 0; i < nbs.length; i++) {
        const na = vMap.get(nbs[i])!;
        const da = norm3(sub3(toVec3(na), vPos));
        if (!da) continue;
        for (let j = i + 1; j < nbs.length; j++) {
          const nb = vMap.get(nbs[j])!;
          const db = norm3(sub3(toVec3(nb), vPos));
          if (!db) continue;
          const dp = dot3(da, db);
          if (dp < -0.88) {
            collinearPairs.push({ a: na, b: nb, dot: dp });
          }
        }
      }

      if (collinearPairs.length < 2) continue;
      collinearPairs.sort((p, q) => p.dot - q.dot); // Straightest pairs first

      const p1 = collinearPairs[0];
      const p2 = collinearPairs.find(
        (p) =>
          p.a.id !== p1.a.id &&
          p.a.id !== p1.b.id &&
          p.b.id !== p1.a.id &&
          p.b.id !== p1.b.id
      );
      if (!p2) continue;

      const hit = intersectLines2D(
        toVec3(p1.a),
        toVec3(p1.b),
        toVec3(p2.a),
        toVec3(p2.b)
      );
      if (
        hit &&
        hit.t > 0.01 &&
        hit.t < 0.99 &&
        hit.u > 0.01 &&
        hit.u < 0.99 &&
        dist2(vPos, hit.point) < bboxDiag * 0.25
      ) {
        if (applyPoint(v, hit.point)) {
          solvedPoints.add(v.id);
        }
      }
    }

    // Backup 3: Unsplit crossing edges (A-B and C-D) with an orphan/nearby intersection vertex O
    for (let i = 0; i < edges.length; i++) {
      const e1 = edges[i];
      const a = vMap.get(e1.from);
      const b = vMap.get(e1.to);
      if (!a || !b) continue;

      for (let j = i + 1; j < edges.length; j++) {
        const e2 = edges[j];
        if (
          e2.from === e1.from ||
          e2.from === e1.to ||
          e2.to === e1.from ||
          e2.to === e1.to
        ) {
          continue;
        }
        const c = vMap.get(e2.from);
        const d = vMap.get(e2.to);
        if (!c || !d) continue;

        const hit = intersectLines2D(toVec3(a), toVec3(b), toVec3(c), toVec3(d));
        if (!hit || hit.t <= 0.03 || hit.t >= 0.97 || hit.u <= 0.03 || hit.u >= 0.97) {
          continue;
        }

        // Find closest unsolved vertex not in {a, b, c, d}
        let bestV: GeoVertex | null = null;
        let bestDist = Infinity;
        for (const cand of vertices) {
          if (
            cand.id === a.id ||
            cand.id === b.id ||
            cand.id === c.id ||
            cand.id === d.id ||
            solvedPoints.has(cand.id)
          ) {
            continue;
          }
          const dd = dist2(toVec3(cand), hit.point);
          if (dd < bestDist) {
            bestDist = dd;
            bestV = cand;
          }
        }

        if (bestV) {
          const deg = (adj.get(bestV.id) || []).length;
          // Generous snap for isolated/marking vertex (deg === 0), tight snap for connected vertex
          const threshold = deg === 0 ? bboxDiag * 0.22 : bboxDiag * 0.09;
          if (bestDist > 1e-4 && bestDist < threshold) {
            if (applyPoint(bestV, hit.point)) {
              solvedPoints.add(bestV.id);
            }
          }
        }
      }
    }
  }

  // ============================================================================
  // STAGE 2: DETERMINISTIC GEOMETRIC NORMALIZATION (EQUAL SEGMENTS, ANGLES, PARALLEL, RIGHT ANGLES)
  // ============================================================================

  // 2a. Clean & deduplicate edges (merge ticks/parallelGroup/label, remove self-loops & invalid refs)
  const cleanEdges: GeoEdge[] = [];
  const edgeIndexByKey = new Map<string, number>();
  for (const rawEdge of edges) {
    if (!rawEdge || !rawEdge.from || !rawEdge.to) continue;
    const f = String(rawEdge.from);
    const t = String(rawEdge.to);
    if (f === t || !vMap.has(f) || !vMap.has(t)) continue;
    const key = f < t ? `${f}|${t}` : `${t}|${f}`;
    const existingIdx = edgeIndexByKey.get(key);
    if (existingIdx !== undefined) {
      const ex = cleanEdges[existingIdx];
      if (!ex.label && rawEdge.label) ex.label = rawEdge.label;
      if (!ex.ticks && rawEdge.ticks) ex.ticks = rawEdge.ticks;
      if (!ex.parallelGroup && rawEdge.parallelGroup) ex.parallelGroup = rawEdge.parallelGroup;
      if (ex.style === "dashed" && rawEdge.style === "solid") ex.style = "solid";
    } else {
      edgeIndexByKey.set(key, cleanEdges.length);
      cleanEdges.push({ ...rawEdge, from: f, to: t });
    }
  }
  edges.splice(0, edges.length, ...cleanEdges);

  // 2b. Clean & deduplicate angles
  const cleanAngles: GeoAngle[] = [];
  const angleIndexByKey = new Map<string, number>();
  for (const rawAng of angles) {
    if (!rawAng || !rawAng.vertex || !rawAng.from || !rawAng.to) continue;
    const vId = String(rawAng.vertex);
    const fId = String(rawAng.from);
    const tId = String(rawAng.to);
    if (vId === fId || vId === tId || fId === tId) continue;
    if (!vMap.has(vId) || !vMap.has(fId) || !vMap.has(tId)) continue;
    const pairKey = fId < tId ? `${fId}|${tId}` : `${tId}|${fId}`;
    const key = `${vId}:${pairKey}`;
    const existingIdx = angleIndexByKey.get(key);
    if (existingIdx !== undefined) {
      const ex = cleanAngles[existingIdx];
      if (rawAng.type === "right") ex.type = "right";
      if (!ex.label && rawAng.label) ex.label = rawAng.label;
      if (!ex.marks && rawAng.marks) ex.marks = rawAng.marks;
      if (!ex.color && rawAng.color) ex.color = rawAng.color;
    } else {
      angleIndexByKey.set(key, cleanAngles.length);
      cleanAngles.push({ ...rawAng, vertex: vId, from: fId, to: tId });
    }
  }
  data.angles = cleanAngles;

  // 2c. Midpoint edge splitting & equal-tick sync
  const findEdgeObj = (u: string, v: string): GeoEdge | undefined =>
    edges.find((e) => (e.from === u && e.to === v) || (e.from === v && e.to === u));

  const usedTicks = new Set<number>();
  for (const e of edges) {
    const tk = Math.round(Number(e.ticks) || 0);
    if (tk >= 1 && tk <= 4) {
      e.ticks = tk;
      usedTicks.add(tk);
    } else {
      delete e.ticks;
    }
    const pg = Math.round(Number(e.parallelGroup) || 0);
    if (pg >= 1 && pg <= 2) {
      e.parallelGroup = pg;
    } else {
      delete e.parallelGroup;
    }
  }

  const nextAvailableTick = (): number => {
    for (let k = 1; k <= 4; k++) {
      if (!usedTicks.has(k)) {
        usedTicks.add(k);
        return k;
      }
    }
    return 1;
  };

  for (const c of allConstraints) {
    if (c.type === "midpoint" && Array.isArray(c.of) && c.of.length === 2) {
      const [aId, bId] = c.of;
      const mId = c.point;
      const eAM = findEdgeObj(aId, mId);
      const eMB = findEdgeObj(mId, bId);
      const eFull = findEdgeObj(aId, bId);

      // If full edge exists without split, only remove full edge when both split halves exist
      if (eAM && eMB) {
        if (eFull && !eFull.label) {
          const fullIdx = edges.indexOf(eFull);
          if (fullIdx >= 0) edges.splice(fullIdx, 1);
        }
        const sharedTick = eAM.ticks || eMB.ticks || nextAvailableTick();
        eAM.ticks = sharedTick;
        eMB.ticks = sharedTick;
      } else if (eFull && vMap.has(mId)) {
        // Split full edge into A-M and M-B preserving style/parallelGroup, adding ticks
        const fullIdx = edges.indexOf(eFull);
        if (fullIdx >= 0 && !eFull.label) {
          const sharedTick = eFull.ticks || nextAvailableTick();
          edges.splice(fullIdx, 1);
          if (!eAM) {
            edges.push({
              from: aId,
              to: mId,
              style: eFull.style || "solid",
              ticks: sharedTick,
              ...(eFull.parallelGroup ? { parallelGroup: eFull.parallelGroup } : {}),
            });
          } else {
            eAM.ticks = sharedTick;
          }
          if (!eMB) {
            edges.push({
              from: mId,
              to: bId,
              style: eFull.style || "solid",
              ticks: sharedTick,
              ...(eFull.parallelGroup ? { parallelGroup: eFull.parallelGroup } : {}),
            });
          } else {
            eMB.ticks = sharedTick;
          }
        }
      }
    }
  }

  // 2d. 2D Coordinate refinement for Equal Segments (isosceles ticks) & slightly drifted Right Angles
  if (is2D) {
    let geomRefined = false;

    // Group edges by tick number
    const tickGroups = new Map<number, GeoEdge[]>();
    for (const e of edges) {
      if (e.ticks && e.ticks >= 1 && e.ticks <= 4) {
        const list = tickGroups.get(e.ticks) || [];
        list.push(e);
        tickGroups.set(e.ticks, list);
      }
    }

    // Isosceles apex snapping: if exactly 2 equal-tick edges share a free vertex A (AB = AC)
    for (const [, group] of tickGroups.entries()) {
      if (group.length !== 2) continue;
      const [e1, e2] = group;
      let shared: string | null = null;
      let end1: string | null = null;
      let end2: string | null = null;

      if (e1.from === e2.from) { shared = e1.from; end1 = e1.to; end2 = e2.to; }
      else if (e1.from === e2.to) { shared = e1.from; end1 = e1.to; end2 = e2.from; }
      else if (e1.to === e2.from) { shared = e1.to; end1 = e1.from; end2 = e2.to; }
      else if (e1.to === e2.to) { shared = e1.to; end1 = e1.from; end2 = e2.from; }

      if (!shared || !end1 || !end2 || end1 === end2) continue;
      if (solvedPoints.has(shared)) continue;

      const vA = vMap.get(shared);
      const vB = vMap.get(end1);
      const vC = vMap.get(end2);
      if (!vA || !vB || !vC) continue;

      const dAB = dist2(toVec3(vA), toVec3(vB));
      const dAC = dist2(toVec3(vA), toVec3(vC));
      const dBC = dist2(toVec3(vB), toVec3(vC));
      if (dBC < 1e-4 || dAB < 1e-4 || dAC < 1e-4) continue;

      // Skip collinear midpoints (B-A-C straight line already handled by midpoint solver)
      const cosCol = dot3(
        norm3(sub3(toVec3(vB), toVec3(vA)))!,
        norm3(sub3(toVec3(vC), toVec3(vA)))!
      );
      if (cosCol < -0.96) continue;

      const relDiff = Math.abs(dAB - dAC) / Math.max(dAB, dAC);
      if (relDiff > 0.005 && relDiff < 0.35) {
        const midX = (vB.x + vC.x) * 0.5;
        const midY = (vB.y + vC.y) * 0.5;
        const bx = (vC.x - vB.x) / dBC;
        const by = (vC.y - vB.y) / dBC;
        // Unit normal to BC oriented toward current A
        let nx = -by;
        let ny = bx;
        const signedHeight = (vA.x - midX) * nx + (vA.y - midY) * ny;
        if (signedHeight < 0) {
          nx = -nx;
          ny = -ny;
        }
        const h = Math.abs(signedHeight);
        if (h > dBC * 0.08) {
          const nextA: Vec3 = { x: midX + nx * h, y: midY + ny * h, z: 0 };
          if (dist2(toVec3(vA), nextA) < bboxDiag * 0.22) {
            if (applyPoint(vA, nextA)) {
              solvedPoints.add(vA.id);
              geomRefined = true;
            }
          }
        }
      }
    }

    // Re-sync dependent constraints (midpoints, altitudes, bisectors, intersections) if apex moved
    if (geomRefined && allConstraints.length > 0) {
      for (let pass = 0; pass < 2; pass++) {
        for (const c of allConstraints) {
          const target = vMap.get(c.point);
          if (!target) continue;
          if (c.type === "midpoint" && Array.isArray(c.of) && c.of.length === 2) {
            const a = vMap.get(c.of[0]);
            const b = vMap.get(c.of[1]);
            if (a && b) applyPoint(target, { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5, z: 0 });
          } else if (c.type === "foot" && c.from && Array.isArray(c.line) && c.line.length === 2) {
            const f = vMap.get(c.from);
            const l1 = vMap.get(c.line[0]);
            const l2 = vMap.get(c.line[1]);
            if (f && l1 && l2) {
              const foot = projectPointOntoLine(toVec3(f), toVec3(l1), toVec3(l2), true);
              if (foot) applyPoint(target, foot);
            }
          } else if (
            c.type === "bisector_intersection" &&
            c.vertex &&
            c.ray1 &&
            c.ray2 &&
            Array.isArray(c.line) &&
            c.line.length === 2
          ) {
            const vtx = vMap.get(c.vertex);
            const r1 = vMap.get(c.ray1);
            const r2 = vMap.get(c.ray2);
            const l1 = vMap.get(c.line[0]);
            const l2 = vMap.get(c.line[1]);
            if (vtx && r1 && r2 && l1 && l2) {
              const u1 = norm3(sub3(toVec3(r1), toVec3(vtx)));
              const u2 = norm3(sub3(toVec3(r2), toVec3(vtx)));
              if (u1 && u2) {
                const bisEnd = { x: vtx.x + u1.x + u2.x, y: vtx.y + u1.y + u2.y, z: 0 };
                const hit = intersectLines2D(toVec3(vtx), bisEnd, toVec3(l1), toVec3(l2));
                if (hit) applyPoint(target, hit.point);
              }
            }
          } else if (c.type === "intersection" && Array.isArray(c.line1) && Array.isArray(c.line2)) {
            const a = vMap.get(c.line1[0]);
            const b = vMap.get(c.line1[1]);
            const cv = vMap.get(c.line2[0]);
            const d = vMap.get(c.line2[1]);
            if (a && b && cv && d) {
              const hit = intersectLines2D(toVec3(a), toVec3(b), toVec3(cv), toVec3(d));
              if (hit) applyPoint(target, hit.point);
            }
          }
        }
      }
    }
  }

  // 2e. Normalize bisector angle marks & enforce consistent equal-angle / distinct-angle marks & palette
  for (const c of allConstraints) {
    if (c.type === "bisector_intersection" && c.vertex && c.ray1 && c.ray2 && c.point) {
      const findAng = (vId: string, aId: string, bId: string) =>
        cleanAngles.find(
          (ang) =>
            ang.type !== "right" &&
            ang.vertex === vId &&
            ((ang.from === aId && ang.to === bId) || (ang.from === bId && ang.to === aId))
        );
      let ang1 = findAng(c.vertex, c.ray1, c.point);
      let ang2 = findAng(c.vertex, c.point, c.ray2);
      const sharedMark = Math.min(3, Math.max(1, Math.round(Number(ang1?.marks || ang2?.marks) || 1)));
      if (!ang1 && vMap.has(c.vertex) && vMap.has(c.ray1) && vMap.has(c.point)) {
        ang1 = { vertex: c.vertex, from: c.ray1, to: c.point, type: "arc", marks: sharedMark };
        cleanAngles.push(ang1);
      }
      if (!ang2 && vMap.has(c.vertex) && vMap.has(c.point) && vMap.has(c.ray2)) {
        ang2 = { vertex: c.vertex, from: c.point, to: c.ray2, type: "arc", marks: sharedMark };
        cleanAngles.push(ang2);
      }
      if (ang1 && ang2) {
        ang1.marks = sharedMark;
        ang2.marks = sharedMark;
      }
    }
  }

  normalizeAngleMarksAndColors(cleanAngles);

  data.edges = edges;
  data.angles = cleanAngles;
  return data;
}

// ============================================================================
// SHARED ANGLE & NOTATION NORMALIZATION HELPERS
// ============================================================================

const STANDARD_ANGLE_PALETTE = ["#f59e0b", "#10b981", "#ec4899"];

function parseNumericDegrees(label?: string): number | null {
  if (!label || typeof label !== "string") return null;
  const m = label.replace(/,/g, ".").match(/(\d+(?:\.\d+)?)\s*(?:°|deg|độ)/i);
  if (!m) return null;
  const val = parseFloat(m[1]);
  if (!Number.isFinite(val) || val <= 0 || val >= 180) return null;
  return val;
}

/**
 * Standardizes angle `marks` (1..3) and unified group colors:
 * - Equal explicit degree labels (e.g. two 35° angles) share the same `marks` & color.
 * - Unequal explicit degree labels (e.g. 30° and 45°) NEVER share the same `marks` & color.
 * - Every `marks` group uses the consistent textbook color palette (#f59e0b, #10b981, #ec4899).
 */
function normalizeAngleMarksAndColors(angles: Array<Record<string, any>>): void {
  const arcAngles = angles.filter((a) => a && a.type !== "right");
  if (arcAngles.length === 0) return;

  // Map distinct numeric degree values to distinct mark slots when multiple different degree labels exist
  const degToMark = new Map<string, number>();
  const usedMarksForDeg = new Set<number>();

  // First pass: clamp existing marks to 1..3
  for (const ang of arcAngles) {
    const rawMark = Math.round(Number(ang.marks ?? ang.equalGroup) || 0);
    if (rawMark >= 1 && rawMark <= 3) {
      ang.marks = rawMark;
    } else {
      ang.marks = 1;
    }
  }

  // Second pass: reconcile explicit numeric degree labels
  for (const ang of arcAngles) {
    const deg = parseNumericDegrees(ang.label);
    if (deg === null) continue;
    const degKey = deg.toFixed(2);
    if (degToMark.has(degKey)) {
      ang.marks = degToMark.get(degKey)!;
    } else {
      let chosen = ang.marks;
      if (usedMarksForDeg.has(chosen)) {
        // Pick first unused mark in 1..3 so two unequal degree angles never look equal!
        for (let m = 1; m <= 3; m++) {
          if (!usedMarksForDeg.has(m)) {
            chosen = m;
            break;
          }
        }
      }
      degToMark.set(degKey, chosen);
      usedMarksForDeg.add(chosen);
      ang.marks = chosen;
    }
  }

  // Third pass: unify colors per marks group so equal angles always share identical color
  for (const ang of arcAngles) {
    const m = Math.min(3, Math.max(1, Math.round(Number(ang.marks) || 1)));
    ang.marks = m;
    ang.color = STANDARD_ANGLE_PALETTE[(m - 1) % STANDARD_ANGLE_PALETTE.length];
  }
}

// ============================================================================
// REALISTIC COMPOSITE OVERLAY DETERMINISTIC GEOMETRY NORMALIZER (960×540)
// ============================================================================

export function normalizeRealisticOverlay(parsedObj: any, problemText?: string): void {
  if (!parsedObj || !parsedObj.overlay) return;
  const overlay = parsedObj.overlay;
  const rawPoints = Array.isArray(overlay.points) ? overlay.points : [];
  const rawSegments = Array.isArray(overlay.segments) ? overlay.segments : [];
  const rawAngles = Array.isArray(overlay.angles) ? overlay.angles : [];
  const sceneObjects = Array.isArray(parsedObj.sceneObjects) ? parsedObj.sceneObjects : [];
  const ctxText = [problemText, parsedObj.title, parsedObj.description, parsedObj.scenePlan?.entitiesPlan]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  // Stage 0: Semantic Context & Smart Background Consistency Guard
  const isUnderwaterProblem =
    /(tàu ngầm|lặn xuống|lặn sâu|độ sâu.*biển|dưới mặt nước|lòng biển|đáy biển|thợ lặn|submarine)/i.test(ctxText);
  const isRiverProblem =
    /(bờ sông|qua sông|khúc sông|dòng sông|chiều rộng.*sông|bên kia sông|vượt sông|con sông)/i.test(ctxText);
  const isMountainProblem =
    /(ngọn núi|đỉnh núi|sườn núi|cáp treo|sườn dốc|vách đá|ngọn đồi|thung lũng|leo núi|chân núi)/i.test(ctxText);

  if (isUnderwaterProblem) {
    parsedObj.background = "underwater";
    parsedObj.groundY = 225;
  } else if (isRiverProblem && parsedObj.background !== "underwater") {
    parsedObj.background = "river";
    if (!Number.isFinite(Number(parsedObj.groundY))) parsedObj.groundY = 465;
  } else if (isMountainProblem && parsedObj.background !== "underwater" && parsedObj.background !== "river") {
    parsedObj.background = "mountain";
    if (!Number.isFinite(Number(parsedObj.groundY))) parsedObj.groundY = 455;
  }

  const MIN_X = 62;
  const MAX_X = 898;
  const MIN_Y = 52;
  const MAX_Y = 492;
  const clampX = (x: number) => Math.round(Math.max(MIN_X, Math.min(MAX_X, x)));
  const clampY = (y: number) => Math.round(Math.max(MIN_Y, Math.min(MAX_Y, y)));

  const byId = new Map<string, { id: string; x: number; y: number }>();
  const points: Array<{ id: string; x: number; y: number }> = [];
  for (const p of rawPoints) {
    if (!p || !p.id || !Number.isFinite(Number(p.x)) || !Number.isFinite(Number(p.y))) continue;
    const id = String(p.id);
    if (byId.has(id)) continue;
    const pt = { id, x: clampX(Number(p.x)), y: clampY(Number(p.y)) };
    byId.set(id, pt);
    points.push(pt);
  }

  // Upgrade mismatched assets if problem explicitly specifies submarine / balloon / kite / helicopter
  if (/(tàu ngầm|submarine)/i.test(ctxText) && points.length >= 2) {
    // Find longest slanted segment (hypotenuse of dive path, top->bottom)
    let diveSeg: { from: string; to: string; len: number } | null = null;
    for (const s of rawSegments) {
      const a = byId.get(String(s?.from || ""));
      const b = byId.get(String(s?.to || ""));
      if (!a || !b) continue;
      if (Math.abs(a.x - b.x) >= 24 && Math.abs(a.y - b.y) >= 24) {
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (!diveSeg || len > diveSeg.len) {
          // Ensure fromPoint is upper (surface) and toPoint is lower (submerged)
          diveSeg = a.y <= b.y ? { from: a.id, to: b.id, len } : { from: b.id, to: a.id, len };
        }
      }
    }
    const hasSub = sceneObjects.some((o: any) => o && o.asset === "submarine");
    for (const o of sceneObjects) {
      if (o && o.asset === "boat") {
        o.asset = "submarine";
        if (diveSeg) {
          o.anchorType = "path_along";
          o.fromPoint = diveSeg.from;
          o.toPoint = diveSeg.to;
          o.t = 0.68;
          o.widthPx = 190;
        }
      }
    }
    if (!hasSub && !sceneObjects.some((o: any) => o && o.asset === "submarine") && diveSeg) {
      sceneObjects.push({
        asset: "submarine",
        anchorType: "path_along",
        fromPoint: diveSeg.from,
        toPoint: diveSeg.to,
        t: 0.68,
        widthPx: 190,
        flipX: false,
      });
    }
  }

  // 1. Snap vertical/horizontal rules (including vertical_span scene objects!)
  const verticalPairs: Array<[string, string]> = [];
  const horizontalPairs: Array<[string, string]> = [];
  const rules = parsedObj.geometricRules;
  if (rules && Array.isArray(rules.verticalPairs)) {
    for (const pair of rules.verticalPairs) {
      if (Array.isArray(pair) && pair.length >= 2) {
        verticalPairs.push([String(pair[0]), String(pair[1])]);
      }
    }
  }
  for (const obj of sceneObjects) {
    if (obj && obj.anchorType === "vertical_span" && obj.bottomPoint && obj.topPoint) {
      verticalPairs.push([String(obj.bottomPoint), String(obj.topPoint)]);
    }
  }
  if (rules && Array.isArray(rules.horizontalPairs)) {
    for (const pair of rules.horizontalPairs) {
      if (Array.isArray(pair) && pair.length >= 2) {
        horizontalPairs.push([String(pair[0]), String(pair[1])]);
      }
    }
  }

  const snapAxes = () => {
    for (const [id1, id2] of verticalPairs) {
      const p1 = byId.get(id1);
      const p2 = byId.get(id2);
      if (p1 && p2 && Math.abs(p1.y - p2.y) >= 18 && Math.abs(p1.x - p2.x) <= 95) {
        p2.x = p1.x;
      }
    }
    for (const [id1, id2] of horizontalPairs) {
      const p1 = byId.get(id1);
      const p2 = byId.get(id2);
      if (p1 && p2 && Math.abs(p1.x - p2.x) >= 18 && Math.abs(p1.y - p2.y) <= 95) {
        p1.y = p2.y;
      }
    }
  };
  snapAxes();

  // 1b. Underwater cross-section waterline alignment: bg_underwater.jpg has its crisp ocean surface at y = 225.
  // Align topmost horizontal water-surface line to y = 225 so submerged points sit accurately inside deep water below.
  if (parsedObj.background === "underwater" && points.length >= 2) {
    const WATERLINE_Y = 225;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of points) {
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    const surfacePts = points.filter((pt) => Math.abs(pt.y - minY) <= 10);
    const hasSubmerged = maxY - minY >= 35;
    if (surfacePts.length >= 2 && hasSubmerged && minY >= 70 && minY <= 340) {
      const shiftY = WATERLINE_Y - minY;
      if (Math.abs(shiftY) >= 4) {
        for (const pt of points) {
          pt.y = clampY(pt.y + shiftY);
        }
      }
      for (const pt of surfacePts) {
        pt.y = WATERLINE_Y;
      }
      parsedObj.groundY = WATERLINE_Y;
    }
  }

  // 2. Clean & deduplicate segments and angles
  const segments: any[] = [];
  const segByKey = new Map<string, number>();
  for (const s of rawSegments) {
    if (!s || !s.from || !s.to) continue;
    const f = String(s.from);
    const t = String(s.to);
    if (f === t || !byId.has(f) || !byId.has(t)) continue;
    const key = f < t ? `${f}|${t}` : `${t}|${f}`;
    const existingIdx = segByKey.get(key);
    const ticksNum = Math.round(Number(s.ticks ?? s.equalGroup) || 0);
    const parNum = Math.round(Number(s.parallelGroup ?? s.parallel) || 0);
    if (existingIdx !== undefined) {
      const ex = segments[existingIdx];
      if (!ex.label && s.label) ex.label = s.label;
      if (!ex.ticks && ticksNum >= 1 && ticksNum <= 4) ex.ticks = ticksNum;
      if (!ex.parallelGroup && parNum >= 1 && parNum <= 2) ex.parallelGroup = parNum;
      if (s.dimension) ex.dimension = true;
    } else {
      const cleaned: any = {
        ...s,
        from: f,
        to: t,
      };
      if (ticksNum >= 1 && ticksNum <= 4) cleaned.ticks = ticksNum;
      else delete cleaned.ticks;
      if (parNum >= 1 && parNum <= 2) cleaned.parallelGroup = parNum;
      else delete cleaned.parallelGroup;
      segByKey.set(key, segments.length);
      segments.push(cleaned);
    }
  }

  const angles: any[] = [];
  const angByKey = new Map<string, number>();
  for (const a of rawAngles) {
    if (!a || !a.vertex || !a.from || !a.to) continue;
    const v = String(a.vertex);
    const f = String(a.from);
    const t = String(a.to);
    if (v === f || v === t || f === t || !byId.has(v) || !byId.has(f) || !byId.has(t)) continue;
    const pairKey = f < t ? `${f}|${t}` : `${t}|${f}`;
    const key = `${v}:${pairKey}`;
    const existingIdx = angByKey.get(key);
    if (existingIdx !== undefined) {
      const ex = angles[existingIdx];
      if (a.type === "right") ex.type = "right";
      if (!ex.label && a.label) ex.label = a.label;
      if (!ex.marks && a.marks) ex.marks = a.marks;
    } else {
      angByKey.set(key, angles.length);
      angles.push({ ...a, vertex: v, from: f, to: t });
    }
  }

  // 3. Enforce exact trigonometric right-triangle angles (single & dual observers!)
  const rightAnglePairs = new Set<string>();
  const isRightAt = (vId: string, aId: string, bId: string): boolean => {
    const pair = aId < bId ? `${aId}|${bId}` : `${bId}|${aId}`;
    return rightAnglePairs.has(`${vId}:${pair}`);
  };
  for (const ang of angles) {
    if (ang.type === "right") {
      const pair = ang.from < ang.to ? `${ang.from}|${ang.to}` : `${ang.to}|${ang.from}`;
      rightAnglePairs.add(`${ang.vertex}:${pair}`);
    }
  }

  // Collect axis-aligned right-triangle angle specifications grouped by shared vertical leg (B -> C)
  interface TrigSpec {
    baseId: string; // Right angle vertex B
    topId: string;  // Vertical partner C
    obsId: string;  // Observer / horizontal partner A
    degAtObs: number; // Angle at obsId (∠BAC)
    sideSign: number; // -1 if obs is left of base, +1 if right
  }
  const trigByVerticalLeg = new Map<string, TrigSpec[]>();

  for (const ang of angles) {
    if (ang.type === "right") continue;
    const deg = parseNumericDegrees(ang.label);
    if (deg === null || deg < 8 || deg > 82) continue;

    const pV = byId.get(ang.vertex);
    const p1 = byId.get(ang.from);
    const p2 = byId.get(ang.to);
    if (!pV || !p1 || !p2) continue;

    // Check if either (p1) or (p2) is the right-angle foot B on an axis-aligned triangle
    const tryOrient = (candB: { id: string; x: number; y: number }, candC: { id: string; x: number; y: number }) => {
      const hasRight =
        isRightAt(candB.id, pV.id, candC.id) ||
        (Math.abs(pV.y - candB.y) <= 6 && Math.abs(candB.x - candC.x) <= 6);
      if (!hasRight) return false;

      // Case A: pV is on horizontal leg with B, and C is vertically above/below B
      if (Math.abs(pV.y - candB.y) <= 8 && Math.abs(candB.x - candC.x) <= 8 && Math.abs(candB.x - pV.x) >= 24) {
        const key = `${candB.id}|${candC.id}`;
        const list = trigByVerticalLeg.get(key) || [];
        list.push({
          baseId: candB.id,
          topId: candC.id,
          obsId: pV.id,
          degAtObs: deg,
          sideSign: pV.x < candB.x ? -1 : 1,
        });
        trigByVerticalLeg.set(key, list);
        return true;
      }
      // Case B: pV is the top vertex C (angle of depression / angle at top of wall/tree)
      if (Math.abs(pV.x - candB.x) <= 8 && Math.abs(candB.y - candC.y) <= 8 && Math.abs(candB.x - candC.x) >= 24) {
        const compDeg = 90 - deg;
        if (compDeg >= 8 && compDeg <= 82) {
          const key = `${candB.id}|${pV.id}`;
          const list = trigByVerticalLeg.get(key) || [];
          list.push({
            baseId: candB.id,
            topId: pV.id,
            obsId: candC.id,
            degAtObs: compDeg,
            sideSign: candC.x < candB.x ? -1 : 1,
          });
          trigByVerticalLeg.set(key, list);
          return true;
        }
      }
      return false;
    };

    if (!tryOrient(p1, p2) && !tryOrient(p2, p1)) {
      // Collinear horizontal-ray fallback: e.g. angle ∠DAC where A-D-B are collinear horizontally and BC is vertical
      const tryCollinearFoot = (
        rayHoriz: { id: string; x: number; y: number },
        rayTop: { id: string; x: number; y: number }
      ): boolean => {
        if (Math.abs(rayHoriz.y - pV.y) > 8 || Math.abs(rayTop.y - pV.y) < 24) return false;
        const footB = points.find(
          (cand) =>
            cand.id !== pV.id &&
            cand.id !== rayTop.id &&
            Math.abs(cand.x - rayTop.x) <= 8 &&
            Math.abs(cand.y - pV.y) <= 8 &&
            (rayHoriz.x - pV.x) * (cand.x - pV.x) > 0
        );
        if (!footB) return false;
        return tryOrient(footB, rayTop);
      };
      if (!tryCollinearFoot(p1, p2)) {
        tryCollinearFoot(p2, p1);
      }
    }
  }

  // Apply exact trigonometry per vertical leg
  for (const [, specs] of trigByVerticalLeg.entries()) {
    if (specs.length === 0) continue;
    const basePt = byId.get(specs[0].baseId);
    const topPt = byId.get(specs[0].topId);
    if (!basePt || !topPt) continue;

    // Deduplicate specs by obsId
    const uniqSpecs: TrigSpec[] = [];
    const seenObs = new Set<string>();
    for (const sp of specs) {
      if (!seenObs.has(sp.obsId)) {
        seenObs.add(sp.obsId);
        uniqSpecs.push(sp);
      }
    }

    const vertSign = topPt.y <= basePt.y ? -1 : 1; // -1 means top is above base (standard)
    const maxAvailVert = vertSign < 0 ? Math.max(80, basePt.y - (MIN_Y + 8)) : Math.max(80, (MAX_Y - 8) - basePt.y);

    if (uniqSpecs.length === 1) {
      const sp = uniqSpecs[0];
      const obsPt = byId.get(sp.obsId);
      if (!obsPt) continue;
      obsPt.y = basePt.y;
      topPt.x = basePt.x;
      const tanVal = Math.tan((sp.degAtObs * Math.PI) / 180);
      const curDx = Math.abs(basePt.x - obsPt.x);
      const idealDy = curDx * tanVal;
      if (idealDy >= 65 && idealDy <= maxAvailVert) {
        topPt.y = clampY(basePt.y + vertSign * idealDy);
      } else {
        // Fit both height and horizontal distance cleanly while preserving EXACT angle!
        const targetDy = Math.max(95, Math.min(maxAvailVert * 0.86, Math.abs(basePt.y - topPt.y) || 240));
        const targetDx = targetDy / tanVal;
        const maxAvailX = sp.sideSign < 0 ? basePt.x - (MIN_X + 12) : (MAX_X - 12) - basePt.x;
        if (targetDx <= maxAvailX && targetDx >= 45) {
          topPt.y = clampY(basePt.y + vertSign * targetDy);
          obsPt.x = clampX(basePt.x + sp.sideSign * targetDx);
        } else if (maxAvailX >= 55) {
          const fitDx = Math.max(55, maxAvailX * 0.92);
          const fitDy = Math.min(maxAvailVert, fitDx * tanVal);
          const finalDx = fitDy / tanVal;
          topPt.y = clampY(basePt.y + vertSign * fitDy);
          obsPt.x = clampX(basePt.x + sp.sideSign * finalDx);
        }
      }
    } else if (uniqSpecs.length >= 2) {
      // Multiple observers looking at the same vertical tower/lighthouse (e.g. 30° and 45°):
      // Choose optimal vertical height H so ALL observers fit inside canvas with EXACT pixel angles!
      topPt.x = basePt.x;
      let maxH = maxAvailVert * 0.88;
      for (const sp of uniqSpecs) {
        const tanVal = Math.tan((sp.degAtObs * Math.PI) / 180);
        const availX = sp.sideSign < 0 ? basePt.x - (MIN_X + 14) : (MAX_X - 14) - basePt.x;
        if (availX > 40) {
          maxH = Math.min(maxH, availX * tanVal);
        }
      }
      const curH = Math.abs(basePt.y - topPt.y);
      const chosenH = Math.max(85, Math.min(maxH, curH >= 85 ? curH : maxH * 0.85));
      topPt.y = clampY(basePt.y + vertSign * chosenH);

      for (const sp of uniqSpecs) {
        const obsPt = byId.get(sp.obsId);
        if (!obsPt) continue;
        const tanVal = Math.tan((sp.degAtObs * Math.PI) / 180);
        const exactDx = chosenH / tanVal;
        obsPt.y = basePt.y;
        obsPt.x = clampX(basePt.x + sp.sideSign * exactDx);
      }
    }
  }

  // 3b. Deterministic Real-World Length-Ratio & Pythagoras Scale Solver (meters -> exact pixels!)
  const parseNumericLengthMeters = (label?: string): number | null => {
    if (!label || typeof label !== "string") return null;
    const s = label.trim();
    if (!s || /[°?]|km\s*\/\s*h|m\s*\/\s*s|phút|giờ|giây/i.test(s)) return null;
    const m = s.replace(/,/g, ".").match(/(\d+(?:\.\d+)?)\s*(km|dm|cm|mm|m)\b/i);
    if (!m) return null;
    const val = parseFloat(m[1]);
    if (!Number.isFinite(val) || val <= 0) return null;
    const unit = m[2].toLowerCase();
    if (unit === "km") return val * 1000;
    if (unit === "dm") return val * 0.1;
    if (unit === "cm") return val * 0.01;
    if (unit === "mm") return val * 0.001;
    return val;
  };

  const segMetersMap = new Map<string, number>();
  for (const s of segments) {
    const mVal = parseNumericLengthMeters(s.label);
    if (mVal !== null) {
      const k = s.from < s.to ? `${s.from}|${s.to}` : `${s.to}|${s.from}`;
      segMetersMap.set(k, mVal);
    }
  }
  const getMeters = (u: string, v: string): number | null => {
    const k = u < v ? `${u}|${v}` : `${v}|${u}`;
    return segMetersMap.has(k) ? segMetersMap.get(k)! : null;
  };
  const setComputedScaleNote = (note: string) => {
    if (!parsedObj.scenePlan || typeof parsedObj.scenePlan !== "object") {
      parsedObj.scenePlan = {};
    }
    parsedObj.scenePlan.computedScale = note;
  };

  // Detect all axis-aligned right triangles (right vertex B, horizontal partner A, vertical partner C)
  interface AxisRightTri {
    A: { id: string; x: number; y: number };
    B: { id: string; x: number; y: number };
    C: { id: string; x: number; y: number };
    sideSign: number; // A relative to B (-1 left, +1 right)
    vertSign: number; // C relative to B (-1 above, +1 below)
    mAB: number | null;
    mBC: number | null;
    mAC: number | null;
    hasTrigAngle: boolean;
  }
  const axisRightTris: AxisRightTri[] = [];
  const seenTriKeys = new Set<string>();
  for (const ang of angles) {
    if (ang.type !== "right") continue;
    const B = byId.get(ang.vertex);
    const P1 = byId.get(ang.from);
    const P2 = byId.get(ang.to);
    if (!B || !P1 || !P2) continue;
    let A: { id: string; x: number; y: number } | null = null;
    let C: { id: string; x: number; y: number } | null = null;
    if (Math.abs(P1.y - B.y) <= 8 && Math.abs(P2.x - B.x) <= 8 && Math.abs(P1.x - B.x) >= 18 && Math.abs(P2.y - B.y) >= 18) {
      A = P1; C = P2;
    } else if (Math.abs(P2.y - B.y) <= 8 && Math.abs(P1.x - B.x) <= 8 && Math.abs(P2.x - B.x) >= 18 && Math.abs(P1.y - B.y) >= 18) {
      A = P2; C = P1;
    }
    if (!A || !C) continue;
    const tk = `${B.id}:${A.id}:${C.id}`;
    if (seenTriKeys.has(tk)) continue;
    seenTriKeys.add(tk);
    const hasTrigAngle = trigByVerticalLeg.has(`${B.id}|${C.id}`);
    axisRightTris.push({
      A,
      B,
      C,
      sideSign: A.x < B.x ? -1 : 1,
      vertSign: C.y <= B.y ? -1 : 1,
      mAB: getMeters(A.id, B.id),
      mBC: getMeters(B.id, C.id),
      mAC: getMeters(A.id, C.id),
      hasTrigAngle,
    });
  }

  // Solver 3b-A: Observer-with-height + horizontal distance + elevation angle (5-point rectangle+triangle, e.g. person 1.6m looking at tree 12m away at 35°)
  let proportionApplied = false;
  if (axisRightTris.length >= 1) {
    for (const tri of axisRightTris) {
      if (!tri.hasTrigAngle || tri.vertSign !== -1) continue;
      const trigList = trigByVerticalLeg.get(`${tri.B.id}|${tri.C.id}`);
      if (!trigList || trigList.length !== 1) continue;
      // Look for ground foot E directly below A, and ground foot B0 directly below tri.B (D)
      const ptE = points.find((p) => p.id !== tri.A.id && Math.abs(p.x - tri.A.x) <= 8 && p.y - tri.A.y >= 20);
      const ptB0 = points.find((p) => p.id !== tri.B.id && Math.abs(p.x - tri.B.x) <= 8 && ptE && Math.abs(p.y - ptE.y) <= 10);
      if (!ptE || !ptB0) continue;

      const hObs = getMeters(ptE.id, tri.A.id) ?? getMeters(ptB0.id, tri.B.id);
      const distH = tri.mAB ?? getMeters(ptE.id, ptB0.id);
      const deg = trigList[0].degAtObs;
      if (hObs && distH && hObs > 0 && distH > 0) {
        const hTop = distH * Math.tan((deg * Math.PI) / 180);
        const hTotal = hObs + hTop;
        const groundY = ptB0.y;
        const maxAvailH = Math.max(120, groundY - (MIN_Y + 12));
        const maxAvailW = 540;
        const pxPerM = Math.min(maxAvailW / distH, (maxAvailH * 0.90) / hTotal);
        if (pxPerM > 0.1) {
          let pxObs = hObs * pxPerM;
          let pxDist = distH * pxPerM;
          let pxTop = hTop * pxPerM;
          let note = `Tỉ lệ thực tế chuẩn: 1 m ≈ ${pxPerM >= 10 ? Math.round(pxPerM) : pxPerM.toFixed(1)} px`;
          // Keep observer legible (>= 46 px) on extreme skyscraper ratios while keeping exact angle on upper triangle!
          if (pxObs < 46) {
            pxObs = 46;
            const remH = Math.max(90, maxAvailH * 0.88 - pxObs);
            const upperScale = Math.min(maxAvailW / distH, remH / Math.max(0.1, hTop));
            pxDist = distH * upperScale;
            pxTop = hTop * upperScale;
            note = `Góc nâng chuẩn ${deg}° • Thu phóng chiều cao người để dễ quan sát`;
          }
          const baseX = tri.B.x;
          const obsX = clampX(baseX + tri.sideSign * pxDist);
          const actualDist = Math.abs(baseX - obsX);
          const actualTop = actualDist * Math.tan((deg * Math.PI) / 180);
          ptE.x = obsX;
          ptE.y = groundY;
          ptB0.x = baseX;
          ptB0.y = groundY;
          tri.A.x = obsX;
          tri.A.y = clampY(groundY - pxObs);
          tri.B.x = baseX;
          tri.B.y = tri.A.y;
          tri.C.x = baseX;
          tri.C.y = clampY(tri.B.y - actualTop);
          setComputedScaleNote(note);
          proportionApplied = true;
          break;
        }
      }
    }
  }

  // Solver 3b-B: Similar Right Triangles (e.g. shadow height measurement AB=6m, DE=1.5m, DF=1m -> exact 6:9:1:1.5 scale!)
  if (!proportionApplied && axisRightTris.length === 2) {
    const [t1, t2] = axisRightTris;
    const disjoint =
      t1.A.id !== t2.A.id && t1.B.id !== t2.B.id && t1.C.id !== t2.C.id &&
      !t1.hasTrigAngle && !t2.hasTrigAngle &&
      Math.abs(t1.B.y - t2.B.y) <= 10 && t1.vertSign === -1 && t2.vertSign === -1;
    if (disjoint) {
      let s1 = t1.mAB, h1 = t1.mBC, s2 = t2.mAB, h2 = t2.mBC;
      if (s1 && !h1 && s2 && h2) h1 = s1 * (h2 / s2);
      else if (!s1 && h1 && s2 && h2) s1 = h1 * (s2 / h2);
      else if (s1 && h1 && s2 && !h2) h2 = s2 * (h1 / s1);
      else if (s1 && h1 && !s2 && h2) s2 = h2 * (s1 / h1);

      if (s1 && h1 && s2 && h2 && s1 > 0 && h1 > 0 && s2 > 0 && h2 > 0) {
        const groundY = Math.round((t1.B.y + t2.B.y) * 0.5);
        const maxAvailH = Math.max(120, groundY - (MIN_Y + 14));
        const maxH = Math.max(h1, h2);
        const totalSpanM = s1 + s2;
        const gapPx = 110;
        const pxPerM = Math.min((700 - gapPx) / totalSpanM, (maxAvailH * 0.88) / maxH);
        const minHpx = Math.min(h1, h2) * pxPerM;
        const minSpx = Math.min(s1, s2) * pxPerM;
        if (pxPerM > 0.1 && minHpx >= 34 && minSpx >= 28) {
          // Place both triangles cleanly left-to-right with IDENTICAL shadow direction & IDENTICAL scale!
          const w1 = s1 * pxPerM;
          const w2 = s2 * pxPerM;
          const totalW = w1 + gapPx + w2;
          const startX = Math.max(92, Math.round(480 - totalW * 0.5));
          // Order: whichever triangle was originally on the left stays on the left
          const leftT = t1.B.x <= t2.B.x ? { t: t1, w: w1, h: h1 * pxPerM } : { t: t2, w: w2, h: h2 * pxPerM };
          const rightT = t1.B.x <= t2.B.x ? { t: t2, w: w2, h: h2 * pxPerM } : { t: t1, w: w1, h: h1 * pxPerM };
          // Both shadows point to the LEFT of their vertical object -> sun rays AC and DF are 100% strictly parallel!
          leftT.t.A.x = clampX(startX);
          leftT.t.A.y = groundY;
          leftT.t.B.x = clampX(startX + leftT.w);
          leftT.t.B.y = groundY;
          leftT.t.C.x = leftT.t.B.x;
          leftT.t.C.y = clampY(groundY - leftT.h);

          const rightStart = leftT.t.B.x + gapPx;
          rightT.t.A.x = clampX(rightStart);
          rightT.t.A.y = groundY;
          rightT.t.B.x = clampX(rightStart + rightT.w);
          rightT.t.B.y = groundY;
          rightT.t.C.x = rightT.t.B.x;
          rightT.t.C.y = clampY(groundY - rightT.h);

          setComputedScaleNote(
            `Tỉ lệ đồng dạng chuẩn: 1 m ≈ ${pxPerM >= 10 ? Math.round(pxPerM) : pxPerM.toFixed(1)} px • Hai tia nắng song song`
          );
          proportionApplied = true;
        }
      }
    }
  }

  // Solver 3b-C: Pythagoras Exact Length-Ratio Right Triangle (e.g. ladder AC=5m, base AB=3m -> exact 3:4:5!)
  if (!proportionApplied && axisRightTris.length === 1) {
    const tri = axisRightTris[0];
    if (!tri.hasTrigAngle) {
      let lh = tri.mAB;
      let lv = tri.mBC;
      const lhyp = tri.mAC;
      if (lh && lhyp && !lv && lhyp > lh * 1.01) {
        lv = Math.sqrt(lhyp * lhyp - lh * lh);
      } else if (lv && lhyp && !lh && lhyp > lv * 1.01) {
        lh = Math.sqrt(lhyp * lhyp - lv * lv);
      }
      if (lh && lv && lh > 0 && lv > 0) {
        const maxAvailV =
          tri.vertSign < 0
            ? Math.max(95, tri.B.y - (MIN_Y + 12))
            : Math.max(95, (MAX_Y - 12) - tri.B.y);
        const maxW = 540;
        const pxPerM = Math.min(maxW / lh, (maxAvailV * 0.88) / lv);
        if (pxPerM > 0.05 && lh * pxPerM >= 55 && lv * pxPerM >= 55) {
          const pxW = lh * pxPerM;
          const pxH = lv * pxPerM;
          tri.A.y = tri.B.y;
          tri.A.x = clampX(tri.B.x + tri.sideSign * pxW);
          tri.C.x = tri.B.x;
          tri.C.y = clampY(tri.B.y + tri.vertSign * pxH);
          setComputedScaleNote(
            `Tỉ lệ Pytago chuẩn: 1 m ≈ ${pxPerM >= 10 ? Math.round(pxPerM) : pxPerM.toFixed(1)} px (${lh} m : ${Number(lv.toFixed(2))} m)`
          );
          proportionApplied = true;
        }
      }
    }
  }

  // Record exact trig scale note if a single trig right triangle was solved with a concrete length
  if (!proportionApplied && axisRightTris.length === 1 && axisRightTris[0].hasTrigAngle) {
    const tri = axisRightTris[0];
    const pxAB = Math.abs(tri.B.x - tri.A.x);
    const pxBC = Math.abs(tri.B.y - tri.C.y);
    const pxAC = Math.hypot(pxAB, pxBC);
    let pxPerM: number | null = null;
    if (tri.mAC && pxAC > 10) pxPerM = pxAC / tri.mAC;
    else if (tri.mAB && pxAB > 10) pxPerM = pxAB / tri.mAB;
    else if (tri.mBC && pxBC > 10) pxPerM = pxBC / tri.mBC;
    if (pxPerM !== null) {
      setComputedScaleNote(
        `Tỉ lệ lượng giác chuẩn: 1 m ≈ ${pxPerM >= 10 ? Math.round(pxPerM) : pxPerM.toFixed(2)} px`
      );
    }
  }

  // 4. Solve explicit overlay.constraints (midpoint, foot, intersection, bisector_intersection)
  const rawConstraints = Array.isArray(overlay.constraints) ? overlay.constraints : [];
  for (let pass = 0; pass < 2; pass++) {
    for (const c of rawConstraints) {
      if (!c || !c.point || !byId.has(String(c.point))) continue;
      const target = byId.get(String(c.point))!;
      if (c.type === "midpoint" && Array.isArray(c.of) && c.of.length === 2) {
        const a = byId.get(String(c.of[0]));
        const b = byId.get(String(c.of[1]));
        if (a && b) {
          target.x = clampX((a.x + b.x) * 0.5);
          target.y = clampY((a.y + b.y) * 0.5);
        }
      } else if (c.type === "foot" && c.from && Array.isArray(c.line) && c.line.length === 2) {
        const f = byId.get(String(c.from));
        const l1 = byId.get(String(c.line[0]));
        const l2 = byId.get(String(c.line[1]));
        if (f && l1 && l2) {
          const foot = projectPointOntoLine(
            { x: f.x, y: f.y, z: 0 },
            { x: l1.x, y: l1.y, z: 0 },
            { x: l2.x, y: l2.y, z: 0 },
            true
          );
          if (foot) {
            target.x = clampX(foot.x);
            target.y = clampY(foot.y);
          }
        }
      } else if (c.type === "intersection" && Array.isArray(c.line1) && Array.isArray(c.line2)) {
        const a = byId.get(String(c.line1[0]));
        const b = byId.get(String(c.line1[1]));
        const cP = byId.get(String(c.line2[0]));
        const d = byId.get(String(c.line2[1]));
        if (a && b && cP && d) {
          const hit = intersectLines2D(
            { x: a.x, y: a.y, z: 0 },
            { x: b.x, y: b.y, z: 0 },
            { x: cP.x, y: cP.y, z: 0 },
            { x: d.x, y: d.y, z: 0 }
          );
          if (hit) {
            target.x = clampX(hit.point.x);
            target.y = clampY(hit.point.y);
          }
        }
      } else if (
        c.type === "bisector_intersection" &&
        c.vertex &&
        c.ray1 &&
        c.ray2 &&
        Array.isArray(c.line) &&
        c.line.length === 2
      ) {
        const vtx = byId.get(String(c.vertex));
        const r1 = byId.get(String(c.ray1));
        const r2 = byId.get(String(c.ray2));
        const l1 = byId.get(String(c.line[0]));
        const l2 = byId.get(String(c.line[1]));
        if (vtx && r1 && r2 && l1 && l2) {
          const u1 = norm3({ x: r1.x - vtx.x, y: r1.y - vtx.y, z: 0 });
          const u2 = norm3({ x: r2.x - vtx.x, y: r2.y - vtx.y, z: 0 });
          if (u1 && u2) {
            const hit = intersectLines2D(
              { x: vtx.x, y: vtx.y, z: 0 },
              { x: vtx.x + u1.x + u2.x, y: vtx.y + u1.y + u2.y, z: 0 },
              { x: l1.x, y: l1.y, z: 0 },
              { x: l2.x, y: l2.y, z: 0 }
            );
            if (hit) {
              target.x = clampX(hit.point.x);
              target.y = clampY(hit.point.y);
            }
          }
        }
      }
    }
  }

  // 5. Enforce parallelGroup geometry (horizontal eye-line // ground, vertical poles, AND parallel sun rays AC // DF!)
  const parGroups = new Map<number, any[]>();
  for (const s of segments) {
    if (s.parallelGroup >= 1 && s.parallelGroup <= 2) {
      const list = parGroups.get(s.parallelGroup) || [];
      list.push(s);
      parGroups.set(s.parallelGroup, list);
    }
  }
  for (const [, group] of parGroups.entries()) {
    if (group.length < 2) continue;
    // Reference = longest segment in the parallel group
    const sorted = [...group].sort((s1, s2) => {
      const a1 = byId.get(s1.from)!, b1 = byId.get(s1.to)!;
      const a2 = byId.get(s2.from)!, b2 = byId.get(s2.to)!;
      return Math.hypot(b2.x - a2.x, b2.y - a2.y) - Math.hypot(b1.x - a1.x, b1.y - a1.y);
    });
    const ref = sorted[0];
    const rA = byId.get(ref.from)!;
    const rB = byId.get(ref.to)!;
    const rdx = rB.x - rA.x;
    const rdy = rB.y - rA.y;
    const rLen = Math.hypot(rdx, rdy);
    if (rLen < 12) continue;

    for (let i = 1; i < sorted.length; i++) {
      const seg = sorted[i];
      const pA = byId.get(seg.from)!;
      const pB = byId.get(seg.to)!;
      if (Math.abs(rdy) <= 4) {
        // Reference is horizontal -> make partner strictly horizontal
        if (Math.abs(pA.y - pB.y) <= 45) {
          pB.y = pA.y;
        }
      } else if (Math.abs(rdx) <= 4) {
        // Reference is vertical -> make partner strictly vertical
        if (Math.abs(pA.x - pB.x) <= 45) {
          pB.x = pA.x;
        }
      } else {
        // Reference is slanted (e.g. parallel sun rays in similar-triangle shadow problem!):
        // Keep the higher point (top of stick/person) and adjust the lower point (shadow tip on ground)
        // along its horizontal ground line so slope matches reference ray exactly!
        const rHigh = rA.y < rB.y ? rA : rB;
        const rLow = rA.y < rB.y ? rB : rA;
        const highPt = pA.y < pB.y ? pA : pB;
        const lowPt = pA.y < pB.y ? pB : pA;
        const dy = lowPt.y - highPt.y;
        const refDy = rLow.y - rHigh.y;
        if (Math.abs(dy) >= 18 && Math.abs(refDy) >= 18) {
          const refRatio = (rLow.x - rHigh.x) / refDy;
          const exactParallelX = highPt.x + dy * refRatio;
          const collides = (candX: number) =>
            points.some(
              (pt) =>
                pt.id !== lowPt.id &&
                pt.id !== highPt.id &&
                Math.abs(pt.y - lowPt.y) <= 10 &&
                Math.abs(pt.x - candX) < 18
            );
          if (
            Math.abs(exactParallelX - lowPt.x) <= 280 &&
            exactParallelX >= MIN_X &&
            exactParallelX <= MAX_X &&
            !collides(exactParallelX)
          ) {
            lowPt.x = clampX(exactParallelX);
          } else {
            // Fallback: keep current horizontal side while matching exact elevation angle
            const side = lowPt.x >= highPt.x ? 1 : -1;
            const sameAngleX = highPt.x + side * Math.abs(dy * refRatio);
            if (sameAngleX >= MIN_X && sameAngleX <= MAX_X && !collides(sameAngleX)) {
              lowPt.x = clampX(sameAngleX);
            }
          }
        }
      }
    }
  }

  // 6. Enforce Equal-Segment (`ticks`) coordinate accuracy on realistic overlay
  const tickGroups = new Map<number, any[]>();
  for (const s of segments) {
    if (s.ticks >= 1 && s.ticks <= 4) {
      const list = tickGroups.get(s.ticks) || [];
      list.push(s);
      tickGroups.set(s.ticks, list);
    }
  }
  for (const [, group] of tickGroups.entries()) {
    if (group.length !== 2) continue;
    const [s1, s2] = group;
    const a1 = byId.get(s1.from)!, b1 = byId.get(s1.to)!;
    const a2 = byId.get(s2.from)!, b2 = byId.get(s2.to)!;

    // Case 6a: Shared endpoint (midpoint M of A-B OR isosceles triangle AB = AC)
    let shared: { id: string; x: number; y: number } | null = null;
    let e1: { id: string; x: number; y: number } | null = null;
    let e2: { id: string; x: number; y: number } | null = null;
    if (a1.id === a2.id) { shared = a1; e1 = b1; e2 = b2; }
    else if (a1.id === b2.id) { shared = a1; e1 = b1; e2 = a2; }
    else if (b1.id === a2.id) { shared = b1; e1 = a1; e2 = b2; }
    else if (b1.id === b2.id) { shared = b1; e1 = a1; e2 = a2; }

    if (shared && e1 && e2 && e1.id !== e2.id) {
      const u1 = norm3({ x: e1.x - shared.x, y: e1.y - shared.y, z: 0 });
      const u2 = norm3({ x: e2.x - shared.x, y: e2.y - shared.y, z: 0 });
      if (u1 && u2) {
        const dp = dot3(u1, u2);
        if (dp < -0.96) {
          // Collinear midpoint -> snap shared to exact midpoint of e1, e2!
          shared.x = clampX((e1.x + e2.x) * 0.5);
          shared.y = clampY((e1.y + e2.y) * 0.5);
        } else if (Math.abs(e1.y - e2.y) <= 6) {
          // Horizontal base e1-e2 -> snap apex shared.x to exact center (isosceles |shared-e1| === |shared-e2|)
          const midX = (e1.x + e2.x) * 0.5;
          if (Math.abs(shared.x - midX) <= 110) {
            shared.x = clampX(midX);
          }
        }
      }
    } else {
      // Case 6b: Two separate vertical segments with equal ticks (e.g. two equal poles/trees)
      const v1 = Math.abs(a1.x - b1.x) <= 5;
      const v2 = Math.abs(a2.x - b2.x) <= 5;
      if (v1 && v2) {
        const top1 = a1.y < b1.y ? a1 : b1;
        const bot1 = a1.y < b1.y ? b1 : a1;
        const top2 = a2.y < b2.y ? a2 : b2;
        const bot2 = a2.y < b2.y ? b2 : a2;
        const h1 = bot1.y - top1.y;
        const h2 = bot2.y - top2.y;
        if (Math.abs(h1 - h2) > 2 && Math.abs(h1 - h2) < 95) {
          const avgH = Math.round((h1 + h2) * 0.5);
          top1.y = clampY(bot1.y - avgH);
          top2.y = clampY(bot2.y - avgH);
        }
      }
    }
  }

  // Re-run gentle axis snap so vertical/horizontal pairs remain crisp
  snapAxes();

  // 7. Pedagogical Auto-Framing & Balanced Horizontal Centering (rigid shift preserves 100% of angles & ratios!)
  const hasFreeCoordObjects = sceneObjects.some(
    (o: any) => o && !o.anchorPoint && !o.bottomPoint && !o.fromPoint && Number.isFinite(Number(o.x))
  );
  if (points.length >= 2 && !hasFreeCoordObjects) {
    let minX = Infinity;
    let maxX = -Infinity;
    for (const pt of points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
    }
    const spanX = maxX - minX;
    const curCenterX = (minX + maxX) * 0.5;
    // Account for house/building extending outward from wall edge so it stays nicely inside frame
    let extraLeft = 0;
    let extraRight = 0;
    for (const obj of sceneObjects) {
      if (!obj || obj.anchorType !== "vertical_span") continue;
      if (obj.alignX === "left_wall") extraRight = Math.max(extraRight, 95);
      if (obj.alignX === "right_wall") extraLeft = Math.max(extraLeft, 95);
    }
    const targetCenterX = 480 + (extraLeft - extraRight) * 0.5;
    const desiredShift = Math.round(targetCenterX - curCenterX);
    if (
      spanX > 40 &&
      spanX < 740 &&
      Math.abs(desiredShift) >= 34 &&
      minX + desiredShift >= 92 &&
      maxX + desiredShift <= 868
    ) {
      for (const pt of points) {
        pt.x = clampX(pt.x + desiredShift);
      }
    }
  }

  // 8. Standardize math label typography spacing (e.g. "200m" -> "200 m", "1,5m" -> "1,5 m")
  const formatMathUnitLabel = (lbl: any): any => {
    if (typeof lbl !== "string" || !lbl.trim()) return lbl;
    return lbl
      .trim()
      .replace(/(\d)(m|cm|dm|mm|km)\b/gi, "$1 $2")
      .replace(/\s{2,}/g, " ");
  };
  for (const seg of segments) {
    if (seg.label) seg.label = formatMathUnitLabel(seg.label);
  }
  if (Array.isArray(overlay.formulas)) {
    for (const f of overlay.formulas) {
      if (f && typeof f.expr === "string") {
        f.expr = formatMathUnitLabel(f.expr);
      }
    }
  }

  // 9. Standardize angle marks (1..3) and unified colors
  normalizeAngleMarksAndColors(angles);

  overlay.points = points;
  overlay.segments = segments;
  overlay.angles = angles;
}

