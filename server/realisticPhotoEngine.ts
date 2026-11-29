import { ThinkingLevel, type GoogleGenAI } from "@google/genai";
import { isLiteOrFastModel, withTimeout } from "./geminiModelDiscovery.js";

export interface RealPhotoCandidate {
  id: string;
  source: "openverse" | "wikimedia";
  provider: string;
  title: string;
  thumbUrl: string;
  sourceUrl: string;
  credit: string;
  width: number;
  height: number;
  score: number;
}

export interface DownloadedRealPhoto {
  candidate: RealPhotoCandidate;
  buffer: Buffer;
  mimeType: "image/jpeg" | "image/png";
  width: number;
  height: number;
  base64: string;
}

export interface AnchorSpec {
  id: string;
  target: string;
}

export interface GeometricRules {
  verticalPairs?: Array<[string, string]>;
  horizontalPairs?: Array<[string, string]>;
}

export interface RealisticOverlayPoint {
  id: string;
  x: number;
  y: number;
}

export interface GroundedPhotoResult {
  photoDataUrl: string;
  photoUrl: string;
  photoCredit: string;
  viewBox: { width: number; height: number };
  points: RealisticOverlayPoint[];
  photoMatchQuality: "high" | "medium" | "low";
  visionModelUsed?: string;
}

const USER_AGENT = "VeHinhHocAI3D/1.0 (https://aistudio.google.com; educational math visualizer)";

const REJECT_TITLE_PATTERN =
  /\b(diagram|chart|graph|map|atlas|blueprint|schematic|vector|svg|clipart|cartoon|comic|anime|manga|drawing|sketch|illustration|painting|watercolor|woodcut|engraving|etching|lithograph|logo|icon|emblem|seal|stamp|poster|flyer|brochure|book|page|plate|cover|scan|manuscript|archive|statue|figurine|toy|lego|minecraft|roblox|3d\s*render|model\s*kit|miniature|doll|screenshot|wallpaper\s*art|black\s*and\s*white|monochrome|sepia|vintage\s*postcard)\b/i;

const REJECT_HISTORICAL_YEAR_PATTERN = /\b(18\d\d|19[0-4]\d)\b/;

function isCleanPhotoTitle(title: string): boolean {
  const clean = String(title || "").trim();
  if (!clean) return true;
  if (REJECT_TITLE_PATTERN.test(clean)) return false;
  if (REJECT_HISTORICAL_YEAR_PATTERN.test(clean)) return false;
  // Internet Archive Flickr book scans on Wikimedia have huge titles with 10+ digit IDs
  if (clean.length > 95 && /\(\d{9,12}\)/.test(clean)) return false;
  return true;
}

function readJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 8 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset++;
      continue;
    }
    while (offset < buf.length && buf[offset] === 0xff) offset++;
    if (offset >= buf.length) break;
    const marker = buf[offset++];
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) break;
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && segLen >= 7) {
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      if (width > 0 && height > 0) return { width, height };
    }
    offset += segLen;
  }
  return null;
}

function readPngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (
    buf.length < 24 ||
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47
  ) {
    return null;
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width > 0 && height > 0) return { width, height };
  return null;
}

function inspectImageBuffer(buf: Buffer): {
  mimeType: "image/jpeg" | "image/png";
  width: number;
  height: number;
} | null {
  if (!buf || buf.length < 10_000) return null;
  const jpg = readJpegDimensions(buf);
  if (jpg && jpg.width >= 320 && jpg.height >= 200) {
    return { mimeType: "image/jpeg", width: jpg.width, height: jpg.height };
  }
  const png = readPngDimensions(buf);
  if (png && png.width >= 320 && png.height >= 200) {
    return { mimeType: "image/png", width: png.width, height: png.height };
  }
  return null;
}

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json,image/*,*/*" },
      redirect: "follow",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function searchOpenversePhotos(query: string, timeoutMs = 4500): Promise<RealPhotoCandidate[]> {
  try {
    const url =
      `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}` +
      `&page_size=8&aspect_ratio=wide&category=photograph&mature=false`;
    const res = await fetchWithTimeout(url, timeoutMs);
    if (!res.ok) return [];
    const data: any = await res.json();
    const results: any[] = Array.isArray(data?.results) ? data.results : [];
    const out: RealPhotoCandidate[] = [];

    for (const item of results) {
      const title = String(item?.title || "").trim();
      const width = Number(item?.width) || 0;
      const height = Number(item?.height) || 0;
      const thumbUrl = String(item?.thumbnail || item?.url || "").trim();
      const sourceUrl = String(item?.foreign_landing_url || item?.url || thumbUrl).trim();
      if (!thumbUrl || width < 700 || height < 420) continue;
      const ratio = width / height;
      if (ratio < 1.18 || ratio > 2.15) continue;
      if (!isCleanPhotoTitle(title)) continue;

      const provider = String(item?.source || item?.provider || "openverse").toLowerCase();
      let score = 50;
      if (provider.includes("stocksnap")) score += 32;
      else if (provider.includes("rawpixel")) score += 28;
      else if (provider.includes("wordpress")) score += 20;
      else if (provider.includes("wikimedia")) score += 16;
      else if (provider.includes("flickr")) score += 14;
      if (width >= 2000) score += 10;
      if (ratio >= 1.3 && ratio <= 1.8) score += 10;

      const creator = String(item?.creator || "").trim();
      const license = String(item?.license || "CC").toUpperCase();
      const credit = creator
        ? `Ảnh thực tế • ${creator} (${license} / Openverse)`
        : `Ảnh thực tế • ${provider} (${license})`;

      out.push({
        id: `ov:${item?.id || thumbUrl}`,
        source: "openverse",
        provider,
        title,
        thumbUrl,
        sourceUrl,
        credit,
        width,
        height,
        score,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function searchWikimediaPhotos(query: string, timeoutMs = 4500): Promise<RealPhotoCandidate[]> {
  try {
    const url =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
      `&gsrsearch=${encodeURIComponent(`${query} filetype:bitmap`)}` +
      `&gsrlimit=8&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=960&format=json`;
    const res = await fetchWithTimeout(url, timeoutMs);
    if (!res.ok) return [];
    const data: any = await res.json();
    const pages: any[] = Object.values(data?.query?.pages || {});
    const out: RealPhotoCandidate[] = [];

    for (const page of pages) {
      const title = String(page?.title || "").replace(/^File:/i, "").trim();
      const info = Array.isArray(page?.imageinfo) ? page.imageinfo[0] : null;
      if (!info) continue;
      const mime = String(info.mime || "").toLowerCase();
      if (!mime.includes("jpeg") && !mime.includes("jpg")) continue;
      const width = Number(info.width) || 0;
      const height = Number(info.height) || 0;
      const thumbUrl = String(info.thumburl || info.url || "").trim();
      if (!thumbUrl || width < 1000 || height < 600) continue;
      const ratio = width / height;
      if (ratio < 1.18 || ratio > 2.0) continue;
      if (!isCleanPhotoTitle(title)) continue;

      let score = 56;
      if (width >= 2400) score += 16; // Modern DSLR / smartphone resolution
      if (ratio >= 1.32 && ratio <= 1.8) score += 12;
      if (/\b(201\d|202\d)\b/.test(title)) score += 8;

      const artistRaw = String(info?.extmetadata?.Artist?.value || "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 48);
      const credit = artistRaw
        ? `Ảnh thực tế • ${artistRaw} (Wikimedia Commons)`
        : "Ảnh thực tế • Wikimedia Commons";

      out.push({
        id: `wm:${page?.pageid || thumbUrl}`,
        source: "wikimedia",
        provider: "wikimedia",
        title,
        thumbUrl,
        sourceUrl: String(info.descriptionurl || info.url || thumbUrl),
        credit,
        width,
        height,
        score,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function downloadPhotoCandidate(
  candidate: RealPhotoCandidate,
  timeoutMs = 4800
): Promise<DownloadedRealPhoto | null> {
  try {
    const res = await fetchWithTimeout(candidate.thumbUrl, timeoutMs);
    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    // Avoid massive payloads (> 2.2 MB)
    if (buf.length < 10_000 || buf.length > 2_200_000) return null;
    const meta = inspectImageBuffer(buf);
    if (!meta) return null;
    const ratio = meta.width / meta.height;
    if (ratio < 1.1 || ratio > 2.3) return null;

    return {
      candidate,
      buffer: buf,
      mimeType: meta.mimeType,
      width: meta.width,
      height: meta.height,
      base64: buf.toString("base64"),
    };
  } catch {
    return null;
  }
}

export async function searchAndDownloadRealPhotos(
  queries: string[],
  excludePhotoUrls: string[] = [],
  maxPhotos = 3
): Promise<DownloadedRealPhoto[]> {
  const cleanQueries = Array.from(
    new Set(
      queries
        .map((q) => String(q || "").trim())
        .filter((q) => q.length >= 2)
        .slice(0, 3)
    )
  );
  if (cleanQueries.length === 0) return [];

  const excludeSet = new Set(
    excludePhotoUrls.map((u) => String(u || "").trim()).filter(Boolean)
  );

  // Query both Openverse and Wikimedia Commons in parallel
  const searchTasks: Array<Promise<RealPhotoCandidate[]>> = [];
  cleanQueries.forEach((q, idx) => {
    searchTasks.push(searchWikimediaPhotos(q, 4500));
    if (idx < 2) {
      searchTasks.push(searchOpenversePhotos(q, 4500));
    }
  });

  const batches = await Promise.all(searchTasks);
  const dedup = new Map<string, RealPhotoCandidate>();
  for (const list of batches) {
    for (const c of list) {
      if (excludeSet.has(c.thumbUrl) || excludeSet.has(c.sourceUrl)) continue;
      const key = c.thumbUrl;
      const existing = dedup.get(key);
      if (!existing || c.score > existing.score) {
        dedup.set(key, c);
      }
    }
  }

  const ranked = Array.from(dedup.values()).sort((a, b) => b.score - a.score);
  if (ranked.length === 0) return [];

  // Interleave Openverse + Wikimedia for visual diversity before downloading
  const openverseList = ranked.filter((c) => c.source === "openverse");
  const wikimediaList = ranked.filter((c) => c.source === "wikimedia");
  const shortlist: RealPhotoCandidate[] = [];
  const maxShortlist = Math.min(6, ranked.length);
  let oi = 0;
  let wi = 0;
  while (shortlist.length < maxShortlist) {
    if (wi < wikimediaList.length) shortlist.push(wikimediaList[wi++]);
    if (shortlist.length < maxShortlist && oi < openverseList.length) {
      shortlist.push(openverseList[oi++]);
    }
    if (wi >= wikimediaList.length && oi >= openverseList.length) break;
  }

  const downloaded = await Promise.all(
    shortlist.map((cand) => downloadPhotoCandidate(cand, 4800))
  );
  return downloaded
    .filter((item): item is DownloadedRealPhoto => item !== null)
    .slice(0, maxPhotos);
}

function applyGeometricRulesToPoints(
  points: RealisticOverlayPoint[],
  rules: GeometricRules | undefined,
  width: number,
  height: number
): RealisticOverlayPoint[] {
  const byId = new Map<string, RealisticOverlayPoint>();
  const normalized = points.map((p) => {
    const copy = {
      id: String(p.id),
      x: Math.round(Math.max(54, Math.min(width - 54, p.x))),
      y: Math.round(Math.max(46, Math.min(height - 46, p.y))),
    };
    byId.set(copy.id, copy);
    return copy;
  });

  if (rules && Array.isArray(rules.verticalPairs)) {
    for (const pair of rules.verticalPairs) {
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const p1 = byId.get(String(pair[0]));
      const p2 = byId.get(String(pair[1]));
      if (p1 && p2) {
        // Snap vertically to p1.x (typically base -> top of tree/building/tower)
        p2.x = p1.x;
        if (Math.abs(p2.y - p1.y) < 70) {
          p2.y = Math.max(46, p1.y - Math.round(height * 0.48));
        }
      }
    }
  }

  if (rules && Array.isArray(rules.horizontalPairs)) {
    for (const pair of rules.horizontalPairs) {
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const p1 = byId.get(String(pair[0]));
      const p2 = byId.get(String(pair[1]));
      if (p1 && p2) {
        // Snap horizontally to p2.y (typically observer/boat aligned to base ground/water level)
        p1.y = p2.y;
        if (Math.abs(p2.x - p1.x) < 90) {
          p1.x = p2.x > width * 0.5 ? Math.max(68, p2.x - Math.round(width * 0.42)) : Math.min(width - 68, p2.x + Math.round(width * 0.42));
        }
      }
    }
  }

  return normalized;
}

const VISION_GROUNDING_SYSTEM_PROMPT = `You are a Computer Vision & Educational Math Photography Expert.
You will receive 1 to 4 candidate REAL PHOTOGRAPHS (indexed 0, 1, 2, ...) and a math word problem specification.

Your task:
1. PICK "bestIndex": Choose the single sharpest, cleanest, full-color daylight REAL PHOTOGRAPH that best depicts the required real-world scene/subject.
   - STRICTLY AVOID cartoons, drawings, book scans, paintings, black-and-white scans, blurry shots, cluttered collages, watermarks, or wrong subjects.
2. LOCATE ANCHOR POINTS on that chosen photograph ("bestIndex"):
   - For each requested anchor point id in "anchorSpecs", return exact normalized coordinates:
     * nx: integer 0..1000 (0 = far left edge of the chosen photo, 1000 = far right edge)
     * ny: integer 0..1000 (0 = top edge of the chosen photo, 1000 = bottom edge)
   - Place points precisely on the ACTUAL real-world object in the chosen photo (e.g., actual tree trunk base touching the ground, actual tree canopy apex, actual lighthouse top and base, actual wall corner, actual bridge tower top, actual road/water surface).
   - If an anchor represents an observer/boat/start point on open ground or water that isn't physically drawn in the photo, place it naturally on the clearest open ground/water area at the exact matching ground/water elevation so the overlaid triangle/diagram sits realistically on the photograph!
   - Keep all points within safe bounds (nx: 70..930, ny: 75..925) so labels remain readable.
   - If anchorSpecs is empty, return "points": [].

Return ONLY valid JSON (no markdown):
{
  "bestIndex": 0,
  "photoMatchQuality": "high",
  "points": [
    { "id": "A", "nx": 210, "ny": 820 },
    { "id": "B", "nx": 690, "ny": 820 },
    { "id": "C", "nx": 690, "ny": 165 }
  ]
}`;

export async function selectAndGroundRealPhoto(params: {
  ai: GoogleGenAI;
  candidateModels: string[];
  photos: DownloadedRealPhoto[];
  problemContext: string;
  photoRequirements: string;
  anchorSpecs: AnchorSpec[];
  fallbackPoints: RealisticOverlayPoint[];
  geometricRules?: GeometricRules;
  timeoutMs: number;
}): Promise<GroundedPhotoResult> {
  const {
    ai,
    candidateModels,
    photos,
    problemContext,
    photoRequirements,
    anchorSpecs,
    fallbackPoints,
    geometricRules,
    timeoutMs,
  } = params;

  const fallbackPhoto = photos[0];
  const makeViewBox = (photo: DownloadedRealPhoto) => {
    const width = 960;
    const height = Math.max(460, Math.min(720, Math.round((width * photo.height) / photo.width)));
    return { width, height };
  };

  let chosenIndex = 0;
  let matchQuality: "high" | "medium" | "low" = "medium";
  let rawNormalizedPoints: Array<{ id: string; nx: number; ny: number }> = [];
  let visionModelUsed: string | undefined;

  const parts: any[] = [];
  photos.forEach((p, idx) => {
    parts.push({ text: `Candidate Photo Index ${idx} (${p.width}x${p.height}, title: "${p.candidate.title.slice(0, 80)}"):` });
    parts.push({
      inlineData: {
        mimeType: p.mimeType,
        data: p.base64,
      },
    });
  });

  parts.push({
    text: JSON.stringify({
      problemContext: problemContext.slice(0, 1000),
      photoRequirements,
      anchorSpecs,
      geometricRules: geometricRules || {},
      instruction:
        "Pick the single best real daylight photograph (bestIndex) and locate every anchor point accurately on that photo in normalized 0..1000 coordinates.",
    }),
  });

  // Prioritize fast free multimodal models (e.g. Flash-Lite) first so Vision selection + grounding completes in ~2-5s
  const fastVision = candidateModels.filter((m) => isLiteOrFastModel(m));
  const otherVision = candidateModels.filter((m) => !isLiteOrFastModel(m));
  const modelsToTry = Array.from(new Set([...fastVision, ...otherVision])).slice(0, 3);
  for (const modelName of modelsToTry) {
    try {
      const config: Record<string, any> = {
        systemInstruction: VISION_GROUNDING_SYSTEM_PROMPT,
        responseMimeType: "application/json",
      };
      if (!isLiteOrFastModel(modelName) && /^gemini-(?:[3-9]|\d{2,})(?:[.-]|$)/i.test(modelName)) {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }

      const resp = await withTimeout(
        ai.models.generateContent({
          model: modelName,
          contents: { parts },
          config,
        }),
        Math.max(5000, Math.min(timeoutMs, 20_000)),
        `Gemini Vision ${modelName}`
      );

      const text = (resp.text || "").trim();
      if (!text) continue;
      const first = text.indexOf("{");
      const last = text.lastIndexOf("}");
      const jsonStr = first !== -1 && last > first ? text.slice(first, last + 1) : text;
      const parsed = JSON.parse(jsonStr);

      const idx = Number(parsed?.bestIndex);
      if (Number.isInteger(idx) && idx >= 0 && idx < photos.length) {
        chosenIndex = idx;
      }
      if (parsed?.photoMatchQuality === "high" || parsed?.photoMatchQuality === "medium" || parsed?.photoMatchQuality === "low") {
        matchQuality = parsed.photoMatchQuality;
      }
      if (Array.isArray(parsed?.points)) {
        rawNormalizedPoints = parsed.points
          .filter((pt: any) => pt && pt.id && Number.isFinite(Number(pt.nx)) && Number.isFinite(Number(pt.ny)))
          .map((pt: any) => ({
            id: String(pt.id),
            nx: Math.max(40, Math.min(960, Number(pt.nx))),
            ny: Math.max(40, Math.min(960, Number(pt.ny))),
          }));
      }
      visionModelUsed = modelName;
      break;
    } catch {
      // Try next free model or fall back cleanly to first downloaded photo
    }
  }

  const chosen = photos[chosenIndex] || fallbackPhoto;
  const viewBox = makeViewBox(chosen);

  // Merge vision-grounded points with fallback points (preserve any missing ids)
  const groundedMap = new Map<string, RealisticOverlayPoint>();
  for (const pt of rawNormalizedPoints) {
    groundedMap.set(pt.id, {
      id: pt.id,
      x: (pt.nx / 1000) * viewBox.width,
      y: (pt.ny / 1000) * viewBox.height,
    });
  }

  const expectedIds =
    anchorSpecs.length > 0
      ? anchorSpecs.map((a) => String(a.id))
      : fallbackPoints.map((p) => String(p.id));

  const mergedPoints: RealisticOverlayPoint[] = [];
  for (const id of expectedIds) {
    const found = groundedMap.get(id);
    if (found) {
      mergedPoints.push(found);
    } else {
      const fb = fallbackPoints.find((p) => String(p.id) === id);
      if (fb) {
        mergedPoints.push({
          id,
          x: (Number(fb.x) / 960) * viewBox.width,
          y: (Number(fb.y) / 600) * viewBox.height,
        });
      }
    }
  }
  // Include any extra points Gemini returned
  for (const [id, pt] of groundedMap.entries()) {
    if (!mergedPoints.some((p) => p.id === id)) {
      mergedPoints.push(pt);
    }
  }

  const finalPoints = applyGeometricRulesToPoints(
    mergedPoints,
    geometricRules,
    viewBox.width,
    viewBox.height
  );

  return {
    photoDataUrl: `data:${chosen.mimeType};base64,${chosen.base64}`,
    photoUrl: chosen.candidate.thumbUrl,
    photoCredit: chosen.candidate.credit,
    viewBox,
    points: finalPoints,
    photoMatchQuality: matchQuality,
    visionModelUsed,
  };
}
