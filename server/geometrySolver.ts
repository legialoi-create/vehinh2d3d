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
