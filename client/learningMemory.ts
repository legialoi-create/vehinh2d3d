import { initializeApp } from "firebase/app";
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import firebaseConfig from "../firebase-applet-config.json";

export type RuleCategory =
  | "3D_POLYHEDRON"
  | "3D_SOLID"
  | "2D_PLANE"
  | "LABELS_ANGLES"
  | "GENERAL";

export interface LearnedRuleItem {
  id: string;
  ruleText: string;
  category: RuleCategory;
  keywords: string[];
  sourceFeedback: string;
  hits: number;
  synced?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CompactGeometrySummary {
  dimension: "2D" | "3D";
  title: string;
  description?: string;
  vertices: Array<{ id: string; x: number; y: number; z: number }>;
  edges: Array<{
    from: string;
    to: string;
    style?: string;
    label?: string;
    ticks?: number;
    parallelGroup?: number;
  }>;
  angles: Array<{
    vertex: string;
    from: string;
    to: string;
    type?: string;
    marks?: number;
    label?: string;
    color?: string;
  }>;
  faces: Array<{ vertices: string[]; color?: string; opacity?: number }>;
  circles: Array<Record<string, any>>;
  solids: Array<Record<string, any>>;
  constraints: Array<Record<string, any>>;
}

export interface GoldenExampleItem {
  id: string;
  title: string;
  dimension: "2D" | "3D";
  promptText: string;
  keywords: string[];
  geometrySummary: CompactGeometrySummary;
  synced?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LearningMemorySnapshot {
  rules: LearnedRuleItem[];
  examples: GoldenExampleItem[];
  user: {
    uid: string;
    displayName: string;
    email: string;
    photoURL: string;
  } | null;
  cloudConnected: boolean;
  cloudReady: boolean;
}

enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const LOCAL_RULES_KEY = "AI_GEO_LEARNED_RULES_V1";
const LOCAL_EXAMPLES_KEY = "AI_GEO_GOLDEN_EXAMPLES_V1";

const VALID_CATEGORIES: RuleCategory[] = [
  "3D_POLYHEDRON",
  "3D_SOLID",
  "2D_PLANE",
  "LABELS_ANGLES",
  "GENERAL",
];

const GEOMETRY_KEYWORDS = [
  "hình chóp",
  "chóp đều",
  "chóp cụt",
  "tứ diện",
  "lăng trụ",
  "lập phương",
  "hình hộp",
  "hình nón",
  "nón cụt",
  "hình trụ",
  "hình cầu",
  "mặt cầu",
  "nửa hình cầu",
  "bán cầu",
  "chỏm cầu",
  "tam giác",
  "tam giác cân",
  "tam giác đều",
  "tam giác vuông",
  "hình vuông",
  "hình chữ nhật",
  "hình thang",
  "hình bình hành",
  "hình thoi",
  "đường tròn",
  "tiếp tuyến",
  "trung điểm",
  "đường cao",
  "phân giác",
  "trung tuyến",
  "giao điểm",
  "vuông góc",
  "song song",
  "thiết diện",
  "nét đứt",
  "nét liền",
  "góc vuông",
  "bán kính",
  "đường kính",
  "đường sinh",
  "trục",
  "2d",
  "3d",
];

// Initialize Firebase SDK (Firestore + Google Auth)
const app = initializeApp(firebaseConfig);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
      return false;
    }
    // Permission denied on /test/connection confirms server connectivity is live
    return true;
  }
}

function makeValidDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const raw = `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, "");
  return raw.slice(0, 64);
}

function clampString(val: unknown, maxLen: number): string {
  return String(val ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function normalizeTextForMatch(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s°⊥]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractGeometryKeywords(text: string, maxItems = 10): string[] {
  const lower = normalizeTextForMatch(text);
  const found: string[] = [];
  for (const kw of GEOMETRY_KEYWORDS) {
    if (lower.includes(kw) && !found.includes(kw)) {
      found.push(kw.slice(0, 60));
      if (found.length >= maxItems) break;
    }
  }
  if (lower.includes("⊥") && !found.includes("vuông góc") && found.length < maxItems) {
    found.push("vuông góc");
  }
  return found.slice(0, maxItems);
}

function sanitizeKeywords(raw: unknown, fallbackText: string, maxItems: number): string[] {
  const result: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const cleaned = clampString(item, 60).toLowerCase();
      if (cleaned.length >= 1 && !result.includes(cleaned)) {
        result.push(cleaned);
        if (result.length >= maxItems) break;
      }
    }
  }
  if (result.length < maxItems) {
    for (const kw of extractGeometryKeywords(fallbackText, maxItems)) {
      if (!result.includes(kw)) {
        result.push(kw);
        if (result.length >= maxItems) break;
      }
    }
  }
  return result.slice(0, maxItems);
}

function sanitizeCategory(raw: unknown, textHint: string): RuleCategory {
  if (typeof raw === "string" && VALID_CATEGORIES.includes(raw as RuleCategory)) {
    return raw as RuleCategory;
  }
  const lower = normalizeTextForMatch(textHint);
  if (/(nón|trụ|cầu|bán cầu|chỏm cầu)/.test(lower)) return "3D_SOLID";
  if (/(chóp|tứ diện|lăng trụ|lập phương|hình hộp|mặt đáy)/.test(lower)) return "3D_POLYHEDRON";
  if (/(tam giác|hình thang|hình bình hành|hình thoi|đường tròn|2d)/.test(lower)) return "2D_PLANE";
  if (/(nhãn|góc|vuông|nét đứt|nét liền|ký hiệu|ticks)/.test(lower)) return "LABELS_ANGLES";
  return "GENERAL";
}

function sanitizeGeometrySummary(rawGeo: any): CompactGeometrySummary | null {
  if (!rawGeo || typeof rawGeo !== "object" || !Array.isArray(rawGeo.vertices) || rawGeo.vertices.length === 0) {
    return null;
  }

  const dimension: "2D" | "3D" = rawGeo.dimension === "2D" ? "2D" : "3D";
  const title = clampString(rawGeo.title || "Mô hình hình học", 160) || "Mô hình hình học";
  const description = clampString(rawGeo.description || "", 600);

  const vertices = rawGeo.vertices
    .slice(0, 64)
    .filter((v: any) => v && typeof v.id === "string" && Number.isFinite(Number(v.x)) && Number.isFinite(Number(v.y)))
    .map((v: any) => ({
      id: clampString(v.id, 16),
      x: Math.round(Number(v.x) * 1000) / 1000,
      y: Math.round(Number(v.y) * 1000) / 1000,
      z: Math.round(Number(v.z ?? 0) * 1000) / 1000,
    }));

  if (vertices.length === 0) return null;

  const edges = (Array.isArray(rawGeo.edges) ? rawGeo.edges : [])
    .slice(0, 128)
    .filter((e: any) => e && typeof e.from === "string" && typeof e.to === "string")
    .map((e: any) => {
      const out: any = {
        from: clampString(e.from, 16),
        to: clampString(e.to, 16),
      };
      if (e.style === "dashed" || e.style === "solid") out.style = e.style;
      if (typeof e.label === "string" && e.label.trim()) out.label = clampString(e.label, 40);
      if (Number.isInteger(e.ticks) && e.ticks >= 1 && e.ticks <= 4) out.ticks = e.ticks;
      if (Number.isInteger(e.parallelGroup) && e.parallelGroup >= 1 && e.parallelGroup <= 4) {
        out.parallelGroup = e.parallelGroup;
      }
      return out;
    });

  const angles = (Array.isArray(rawGeo.angles) ? rawGeo.angles : [])
    .slice(0, 48)
    .filter((a: any) => a && typeof a.vertex === "string" && typeof a.from === "string" && typeof a.to === "string")
    .map((a: any) => {
      const out: any = {
        vertex: clampString(a.vertex, 16),
        from: clampString(a.from, 16),
        to: clampString(a.to, 16),
        type: a.type === "right" ? "right" : "arc",
      };
      if (Number.isInteger(a.marks) && a.marks >= 1 && a.marks <= 3) out.marks = a.marks;
      if (typeof a.label === "string" && a.label.trim()) out.label = clampString(a.label, 32);
      if (typeof a.color === "string" && a.color.trim()) out.color = clampString(a.color, 24);
      return out;
    });

  const faces = (Array.isArray(rawGeo.faces) ? rawGeo.faces : [])
    .slice(0, 48)
    .filter((f: any) => f && Array.isArray(f.vertices) && f.vertices.length >= 3)
    .map((f: any) => {
      const out: any = {
        vertices: f.vertices.slice(0, 12).map((v: any) => clampString(v, 16)),
      };
      if (typeof f.color === "string" && f.color.trim()) out.color = clampString(f.color, 24);
      if (Number.isFinite(Number(f.opacity))) out.opacity = Math.max(0, Math.min(1, Number(f.opacity)));
      return out;
    });

  const stripUndefined = (obj: any): any => JSON.parse(JSON.stringify(obj));

  const circles = (Array.isArray(rawGeo.circles) ? rawGeo.circles : []).slice(0, 24).map(stripUndefined);
  const solids = (Array.isArray(rawGeo.solids) ? rawGeo.solids : []).slice(0, 16).map(stripUndefined);
  const constraints = (Array.isArray(rawGeo.constraints) ? rawGeo.constraints : []).slice(0, 48).map(stripUndefined);

  const summary: CompactGeometrySummary = {
    dimension,
    title,
    vertices,
    edges,
    angles,
    faces,
    circles,
    solids,
    constraints,
  };
  if (description) summary.description = description;
  return summary;
}

class GeometryLearningMemoryManager {
  private rules: LearnedRuleItem[] = [];
  private examples: GoldenExampleItem[] = [];
  private currentUser: User | null = null;
  private cloudConnected = false;
  private cloudReady = false;
  private unsubRules: Unsubscribe | null = null;
  private unsubExamples: Unsubscribe | null = null;
  private listeners = new Set<(snap: LearningMemorySnapshot) => void>();

  constructor() {
    this.loadLocalCache();
  }

  public init(): void {
    void testConnection().then((ok) => {
      this.cloudConnected = ok;
      this.notify();
    });

    // Complete pending redirect sign-in on standalone domains (e.g. Vercel mobile/Safari)
    void getRedirectResult(auth).catch((err) => {
      console.warn("Firebase redirect sign-in check:", err?.code || err?.message);
    });

    onAuthStateChanged(auth, (user) => {
      this.currentUser = user;
      this.detachCloudListeners();

      if (user && user.emailVerified) {
        this.cloudReady = true;
        void this.migrateLocalToCloud(user.uid).then(() => {
          this.attachCloudListeners(user.uid);
        });
      } else {
        this.cloudReady = false;
        this.loadLocalCache();
      }
      this.notify();
    });
  }

  public subscribe(listener: (snap: LearningMemorySnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): LearningMemorySnapshot {
    return {
      rules: [...this.rules].sort((a, b) => b.updatedAtMs - a.updatedAtMs),
      examples: [...this.examples].sort((a, b) => b.updatedAtMs - a.updatedAtMs),
      user: this.currentUser
        ? {
            uid: this.currentUser.uid,
            displayName: this.currentUser.displayName || "Giáo viên",
            email: this.currentUser.email || "",
            photoURL: this.currentUser.photoURL || "",
          }
        : null,
      cloudConnected: this.cloudConnected,
      cloudReady: this.cloudReady,
    };
  }

  private notify(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((cb) => {
      try {
        cb(snap);
      } catch (e) {
        console.error("LearningMemory listener error:", e);
      }
    });
  }

  private loadLocalCache(): void {
    try {
      const rawRules = localStorage.getItem(LOCAL_RULES_KEY);
      if (rawRules) {
        const parsed = JSON.parse(rawRules);
        if (Array.isArray(parsed)) this.rules = parsed;
      }
    } catch {
      this.rules = [];
    }
    try {
      const rawEx = localStorage.getItem(LOCAL_EXAMPLES_KEY);
      if (rawEx) {
        const parsed = JSON.parse(rawEx);
        if (Array.isArray(parsed)) this.examples = parsed;
      }
    } catch {
      this.examples = [];
    }
  }

  private saveLocalCache(): void {
    try {
      localStorage.setItem(LOCAL_RULES_KEY, JSON.stringify(this.rules.slice(0, 80)));
      localStorage.setItem(LOCAL_EXAMPLES_KEY, JSON.stringify(this.examples.slice(0, 40)));
    } catch {
      // Ignore storage quota warnings
    }
  }

  private detachCloudListeners(): void {
    if (this.unsubRules) {
      this.unsubRules();
      this.unsubRules = null;
    }
    if (this.unsubExamples) {
      this.unsubExamples();
      this.unsubExamples = null;
    }
  }

  private attachCloudListeners(uid: string): void {
    const rulesPath = "learned_rules";
    const rulesQ = query(collection(db, rulesPath), where("ownerId", "==", uid));
    this.unsubRules = onSnapshot(
      rulesQ,
      (snap) => {
        const cloudRules: LearnedRuleItem[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          cloudRules.push({
            id: docSnap.id,
            ruleText: String(d.ruleText || ""),
            category: sanitizeCategory(d.category, String(d.ruleText || "")),
            keywords: Array.isArray(d.keywords) ? d.keywords : [],
            sourceFeedback: String(d.sourceFeedback || ""),
            hits: Number(d.hits || 1),
            synced: true,
            createdAtMs: d.createdAt?.toMillis?.() || Date.now(),
            updatedAtMs: d.updatedAt?.toMillis?.() || Date.now(),
          });
        });
        this.rules = cloudRules;
        this.saveLocalCache();
        this.notify();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, rulesPath);
        } catch {
          // Keep local cache usable if quota/permission error occurs
        }
      }
    );

    const exPath = "golden_examples";
    const exQ = query(collection(db, exPath), where("ownerId", "==", uid));
    this.unsubExamples = onSnapshot(
      exQ,
      (snap) => {
        const cloudExamples: GoldenExampleItem[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          const summary = sanitizeGeometrySummary(d.geometrySummary);
          if (!summary) return;
          cloudExamples.push({
            id: docSnap.id,
            title: String(d.title || summary.title),
            dimension: d.dimension === "2D" ? "2D" : "3D",
            promptText: String(d.promptText || ""),
            keywords: Array.isArray(d.keywords) ? d.keywords : [],
            geometrySummary: summary,
            synced: true,
            createdAtMs: d.createdAt?.toMillis?.() || Date.now(),
            updatedAtMs: d.updatedAt?.toMillis?.() || Date.now(),
          });
        });
        this.examples = cloudExamples;
        this.saveLocalCache();
        this.notify();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, exPath);
        } catch {
          // Keep local cache usable
        }
      }
    );
  }

  private async migrateLocalToCloud(uid: string): Promise<void> {
    const unsyncedRules = this.rules.filter((r) => !r.synced).slice(0, 25);
    for (const r of unsyncedRules) {
      try {
        await this.writeRuleToCloud(uid, r);
        r.synced = true;
      } catch {
        // Skip individual failure so sync continues smoothly
      }
    }

    const unsyncedExamples = this.examples.filter((ex) => !ex.synced).slice(0, 15);
    for (const ex of unsyncedExamples) {
      try {
        await this.writeExampleToCloud(uid, ex);
        ex.synced = true;
      } catch {
        // Skip individual failure
      }
    }
    this.saveLocalCache();
  }

  private async writeRuleToCloud(uid: string, item: LearnedRuleItem): Promise<void> {
    const path = `learned_rules/${item.id}`;
    try {
      await setDoc(doc(db, "learned_rules", item.id), {
        ownerId: uid,
        ruleText: clampString(item.ruleText, 500),
        category: item.category,
        keywords: item.keywords.slice(0, 10),
        sourceFeedback: clampString(item.sourceFeedback, 300),
        hits: Math.max(1, Math.min(10000, Math.round(item.hits || 1))),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  private async writeExampleToCloud(uid: string, item: GoldenExampleItem): Promise<void> {
    const path = `golden_examples/${item.id}`;
    try {
      await setDoc(doc(db, "golden_examples", item.id), {
        ownerId: uid,
        title: clampString(item.title, 160),
        dimension: item.dimension,
        promptText: clampString(item.promptText, 1200),
        keywords: item.keywords.slice(0, 12),
        geometrySummary: item.geometrySummary,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  public getFirebaseConsoleAuthUrl(): string {
    return `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;
  }

  public getFirebaseProjectId(): string {
    return firebaseConfig.projectId;
  }

  public async signInWithGoogle(): Promise<LearningMemorySnapshot["user"]> {
    try {
      const result = await signInWithPopup(auth, googleProvider);
      this.currentUser = result.user;
      this.notify();
      return this.getSnapshot().user;
    } catch (err: any) {
      const code = String(err?.code || "");
      const isTopWindow = typeof window !== "undefined" && window.self === window.top;

      // Fallback to redirect ONLY when popup is blocked on standalone deployments (e.g. Vercel mobile/Safari)
      if (
        isTopWindow &&
        (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment")
      ) {
        await signInWithRedirect(auth, googleProvider);
        return null;
      }

      if (code === "auth/unauthorized-domain") {
        const host = typeof window !== "undefined" ? window.location.hostname : "";
        const wrapped: any = new Error(
          `Tên miền "${host}" chưa được cấp phép trong Firebase Authentication (auth/unauthorized-domain). Hãy thêm tên miền này vào mục Authorized domains của dự án ${firebaseConfig.projectId}.`
        );
        wrapped.code = "auth/unauthorized-domain";
        wrapped.host = host;
        wrapped.projectId = firebaseConfig.projectId;
        wrapped.consoleUrl = this.getFirebaseConsoleAuthUrl();
        throw wrapped;
      }

      if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
        const wrapped: any = new Error("Bạn đã đóng cửa sổ đăng nhập Google trước khi hoàn tất.");
        wrapped.code = code;
        throw wrapped;
      }

      if (code === "auth/popup-blocked") {
        const wrapped: any = new Error("Trình duyệt đang chặn cửa sổ bật lên (popup). Vui lòng cho phép popup cho trang này rồi thử lại.");
        wrapped.code = code;
        throw wrapped;
      }

      if (code === "auth/network-request-failed") {
        const wrapped: any = new Error("Lỗi kết nối mạng khi đăng nhập Google. Vui lòng kiểm tra Internet và thử lại.");
        wrapped.code = code;
        throw wrapped;
      }

      throw err;
    }
  }

  public async signOutUser(): Promise<void> {
    await signOut(auth);
  }

  public async recordLearnedRule(input: {
    ruleText: string;
    category?: string;
    keywords?: string[];
    sourceFeedback?: string;
  }): Promise<LearnedRuleItem | null> {
    const cleanText = clampString(input.ruleText, 500);
    if (cleanText.length < 5) return null;

    const cleanSource = clampString(input.sourceFeedback || "", 300);
    const category = sanitizeCategory(input.category, `${cleanText} ${cleanSource}`);
    const keywords = sanitizeKeywords(input.keywords, `${cleanText} ${cleanSource}`, 10);

    // Deduplicate against existing rules by normalized text overlap
    const normNew = normalizeTextForMatch(cleanText);
    const existingRule = this.rules.find((r) => {
      const normOld = normalizeTextForMatch(r.ruleText);
      return normOld === normNew || (normOld.length > 20 && (normOld.includes(normNew) || normNew.includes(normOld)));
    });

    const now = Date.now();
    if (existingRule) {
      existingRule.hits = Math.min(10000, (existingRule.hits || 1) + 1);
      existingRule.updatedAtMs = now;
      this.saveLocalCache();
      this.notify();

      if (this.currentUser?.emailVerified) {
        const path = `learned_rules/${existingRule.id}`;
        try {
          await updateDoc(doc(db, "learned_rules", existingRule.id), {
            hits: existingRule.hits,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          try {
            handleFirestoreError(error, OperationType.UPDATE, path);
          } catch {
            // Keep local update intact
          }
        }
      }
      return existingRule;
    }

    const newItem: LearnedRuleItem = {
      id: makeValidDocId("rule"),
      ruleText: cleanText,
      category,
      keywords,
      sourceFeedback: cleanSource,
      hits: 1,
      synced: false,
      createdAtMs: now,
      updatedAtMs: now,
    };

    this.rules.unshift(newItem);
    this.saveLocalCache();
    this.notify();

    if (this.currentUser?.emailVerified) {
      try {
        await this.writeRuleToCloud(this.currentUser.uid, newItem);
        newItem.synced = true;
        this.saveLocalCache();
        this.notify();
      } catch {
        // Local rule remains saved and will sync on next login
      }
    }
    return newItem;
  }

  public async saveGoldenExample(input: {
    promptText: string;
    geometryData: any;
  }): Promise<GoldenExampleItem | null> {
    const summary = sanitizeGeometrySummary(input.geometryData);
    if (!summary) return null;

    const cleanPrompt = clampString(input.promptText || summary.title, 1200);
    if (cleanPrompt.length < 3) return null;

    const keywords = sanitizeKeywords([], `${cleanPrompt} ${summary.title}`, 12);
    const now = Date.now();

    const newExample: GoldenExampleItem = {
      id: makeValidDocId("ex"),
      title: summary.title,
      dimension: summary.dimension,
      promptText: cleanPrompt,
      keywords,
      geometrySummary: summary,
      synced: false,
      createdAtMs: now,
      updatedAtMs: now,
    };

    this.examples.unshift(newExample);
    this.saveLocalCache();
    this.notify();

    if (this.currentUser?.emailVerified) {
      try {
        await this.writeExampleToCloud(this.currentUser.uid, newExample);
        newExample.synced = true;
        this.saveLocalCache();
        this.notify();
      } catch {
        // Local example remains saved
      }
    }
    return newExample;
  }

  public async deleteRule(id: string): Promise<void> {
    this.rules = this.rules.filter((r) => r.id !== id);
    this.saveLocalCache();
    this.notify();

    if (this.currentUser?.emailVerified) {
      const path = `learned_rules/${id}`;
      try {
        await deleteDoc(doc(db, "learned_rules", id));
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.DELETE, path);
        } catch {
          // Ignore if local-only
        }
      }
    }
  }

  public async deleteExample(id: string): Promise<void> {
    this.examples = this.examples.filter((ex) => ex.id !== id);
    this.saveLocalCache();
    this.notify();

    if (this.currentUser?.emailVerified) {
      const path = `golden_examples/${id}`;
      try {
        await deleteDoc(doc(db, "golden_examples", id));
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.DELETE, path);
        } catch {
          // Ignore if local-only
        }
      }
    }
  }

  public getRelevantContext(promptText: string): {
    learnedRules: string[];
    learnedExamples: Array<{
      title: string;
      promptText: string;
      geometrySummary: CompactGeometrySummary;
    }>;
  } {
    const queryKeywords = extractGeometryKeywords(promptText, 12);
    const queryWords = new Set(
      normalizeTextForMatch(promptText)
        .split(" ")
        .filter((w) => w.length >= 2)
    );
    const inferredCategory = sanitizeCategory(undefined, promptText);

    const scoreOverlap = (keywords: string[], text: string): number => {
      let score = 0;
      for (const kw of keywords) {
        if (queryKeywords.includes(kw)) score += 6;
      }
      const words = normalizeTextForMatch(text).split(" ");
      for (const w of words) {
        if (w.length >= 3 && queryWords.has(w)) score += 1;
      }
      return score;
    };

    // Rank learned rules: matching category + keyword overlap + reinforcement hits
    const rankedRules = [...this.rules]
      .map((r) => {
        let score = scoreOverlap(r.keywords, r.ruleText);
        if (r.category === inferredCategory) score += 4;
        if (r.category === "GENERAL" || r.category === "LABELS_ANGLES") score += 2;
        score += Math.min(5, r.hits || 1);
        return { rule: r, score };
      })
      .sort((a, b) => b.score - a.score || b.rule.updatedAtMs - a.rule.updatedAtMs)
      .slice(0, 8)
      .map((entry) => entry.rule.ruleText);

    // Rank verified golden examples: only include examples that genuinely match the problem domain
    const rankedExamples = [...this.examples]
      .map((ex) => ({
        example: ex,
        score: scoreOverlap(ex.keywords, `${ex.title} ${ex.promptText}`),
      }))
      .filter((entry) => entry.score >= 4 || (queryKeywords.length === 0 && entry.score >= 1))
      .sort((a, b) => b.score - a.score || b.example.updatedAtMs - a.example.updatedAtMs)
      .slice(0, 2)
      .map((entry) => ({
        title: entry.example.title,
        promptText: entry.example.promptText,
        geometrySummary: entry.example.geometrySummary,
      }));

    return {
      learnedRules: rankedRules,
      learnedExamples: rankedExamples,
    };
  }

  public exportMemoryJson(): string {
    return JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        rules: this.rules.map((r) => ({
          ruleText: r.ruleText,
          category: r.category,
          keywords: r.keywords,
          sourceFeedback: r.sourceFeedback,
          hits: r.hits,
        })),
        examples: this.examples.map((ex) => ({
          title: ex.title,
          dimension: ex.dimension,
          promptText: ex.promptText,
          keywords: ex.keywords,
          geometrySummary: ex.geometrySummary,
        })),
      },
      null,
      2
    );
  }

  public async importMemoryJson(rawJson: string): Promise<{ addedRules: number; addedExamples: number }> {
    const parsed = JSON.parse(rawJson);
    let addedRules = 0;
    let addedExamples = 0;

    if (Array.isArray(parsed?.rules)) {
      for (const r of parsed.rules.slice(0, 40)) {
        if (r && typeof r.ruleText === "string") {
          const saved = await this.recordLearnedRule({
            ruleText: r.ruleText,
            category: r.category,
            keywords: r.keywords,
            sourceFeedback: r.sourceFeedback || "Nhập từ tệp dự phòng",
          });
          if (saved) addedRules++;
        }
      }
    }

    if (Array.isArray(parsed?.examples)) {
      for (const ex of parsed.examples.slice(0, 20)) {
        if (ex && ex.geometrySummary) {
          const saved = await this.saveGoldenExample({
            promptText: ex.promptText || ex.title || "Mẫu hình chuẩn",
            geometryData: ex.geometrySummary,
          });
          if (saved) addedExamples++;
        }
      }
    }

    return { addedRules, addedExamples };
  }
}

const learningMemoryManager = new GeometryLearningMemoryManager();
learningMemoryManager.init();

(window as any).GeometryLearningMemory = learningMemoryManager;
window.dispatchEvent(new CustomEvent("geometry-learning-ready"));
