import { ThinkingLevel, type GoogleGenAI } from "@google/genai";
import type { Express } from "express";
import type { IncomingMessage, ServerResponse } from "http";
import {
  createGeminiClient,
  discoverFreeGeminiModels,
  getCachedDiscoverySnapshot,
  getFallbackFreeSnapshot,
  isJsonModeUnsupportedError,
  isLiteOrFastModel,
  isModelInCooldown,
  isModelNotFoundError,
  isOverloadedOrUnavailableError,
  isPaidOrZeroQuotaError,
  isQuotaOrRateLimitError,
  isSafeFreeCandidateId,
  isThinkingConfigUnsupportedError,
  isTimeoutError,
  markModelQuotaCooldown,
  markModelTransientCooldown,
  markModelUnavailable,
  withTimeout,
  type DiscoverySnapshot,
} from "./geminiModelDiscovery.js";
import { solveGeometryConstraints } from "./geometrySolver.js";
import { extractWordContent } from "./wordExtractor.js";

// Compatible with both Express Request/Response and Vercel Node.js Serverless Req/Res
export interface ApiRequestLike extends Partial<IncomingMessage> {
  method?: string;
  url?: string;
  query?: Record<string, any>;
  body?: any;
}

export interface ApiResponseLike extends Partial<ServerResponse> {
  status?: (code: number) => ApiResponseLike;
  json?: (payload: any) => any;
  setHeader?: (name: string, value: string | string[]) => any;
  end?: (chunk?: any) => any;
  statusCode?: number;
}

function sendJson(res: ApiResponseLike, statusCode: number, payload: any): void {
  if (typeof res.status === "function") {
    const target = res.status(statusCode) || res;
    if (typeof target.json === "function") {
      target.json(payload);
      return;
    }
  }
  if (typeof res.json === "function") {
    res.statusCode = statusCode;
    res.json(payload);
    return;
  }
  res.statusCode = statusCode;
  res.setHeader?.("Content-Type", "application/json; charset=utf-8");
  res.end?.(JSON.stringify(payload));
}

function getQueryParam(req: ApiRequestLike, key: string): string | undefined {
  if (req.query && req.query[key] !== undefined) {
    const val = req.query[key];
    if (Array.isArray(val)) return typeof val[0] === "string" ? val[0] : undefined;
    return typeof val === "string" ? val : undefined;
  }
  if (req.url) {
    try {
      const parsed = new URL(req.url, "http://localhost");
      return parsed.searchParams.get(key) ?? undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

async function readJsonBody(req: ApiRequestLike): Promise<Record<string, any>> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === "string") {
      try {
        return JSON.parse(req.body);
      } catch {
        return {};
      }
    }
    if (Buffer.isBuffer(req.body)) {
      try {
        return JSON.parse(req.body.toString("utf8"));
      } catch {
        return {};
      }
    }
    if (typeof req.body === "object") {
      return req.body;
    }
  }

  // Fallback stream reader for raw Node / Serverless runtimes if body was not pre-parsed
  const stream = req as IncomingMessage;
  if (typeof stream.on !== "function") {
    return {};
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const MAX_BYTES = 25 * 1024 * 1024;

    stream.on("data", (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > MAX_BYTES) {
        reject(new Error("PAYLOAD_TOO_LARGE"));
        return;
      }
      chunks.push(buf);
    });
    stream.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        resolve({});
      }
    });
    stream.on("error", reject);
  });
}

const GEOMETRY_SYSTEM_PROMPT = `Bạn là một chuyên gia toán học và Kỹ sư đồ họa 3D hàng đầu.
Nhiệm vụ của bạn: Đọc bài toán hình học toán học (bằng tiếng Việt hoặc tiếng Anh) và tính toán tọa độ không gian chính xác cho tất cả các đỉnh, các cạnh nối, các mặt phẳng, các đường tròn và các khối tròn xoay (nón, trụ, cầu, nửa hình cầu/bán cầu, chỏm cầu, nón cụt).

BẮT BUỘC TRẢ VỀ DUY NHẤT MỘT CHUỖI JSON HỢP LỆ (Không thêm cú pháp markdown, không chèn \`\`\`json hay bất kỳ văn bản giải thích nào khác ngoài JSON).

Cấu trúc JSON bắt buộc:
{
  "dimension": "2D" hoặc "3D",
  "title": "Tên hình học (Ví dụ: Hình chóp S.ABCD, Tam giác cân ABC, Hình nón tròn xoay, Hình cầu tâm O...)",
  "extractedPrompt": "(Tùy chọn, chỉ thêm khi người dùng gửi ảnh) Nội dung đề bài toán hình học đọc được từ ảnh",
  "description": "Giải thích ngắn gọn cách thiết lập tọa độ và các giả thiết đã ký hiệu trên hình",
  "vertices": [
    { "id": "A", "x": 0, "y": 0, "z": 0 }
  ],
  "edges": [
    { "from": "A", "to": "B", "style": "solid", "label": "a", "ticks": 1, "parallelGroup": 1 }
  ],
  "angles": [
    { "vertex": "H", "from": "A", "to": "C", "type": "right" },
    { "vertex": "A", "from": "B", "to": "D", "type": "arc", "marks": 1, "color": "#f59e0b" },
    { "vertex": "A", "from": "D", "to": "C", "type": "arc", "marks": 1, "color": "#f59e0b" },
    { "vertex": "B", "from": "A", "to": "C", "type": "arc", "marks": 2, "label": "60°", "color": "#10b981" }
  ],
  "faces": [
    { "vertices": ["A", "B", "C"], "color": "#3b82f6", "opacity": 0.18 }
  ],
  "circles": [
    { "id": "C1", "center": { "x": 0, "y": 0, "z": 0 }, "radius": 3, "plane": "XZ", "style": "solid", "label": "Đường tròn tâm O", "color": "#38bdf8" }
  ],
  "solids": [
    { "type": "cone", "apex": { "x": 0, "y": 4, "z": 0 }, "baseCenter": { "x": 0, "y": 0, "z": 0 }, "radius": 3, "color": "#38bdf8", "opacity": 0.16 }
  ],
  "constraints": [
    { "type": "midpoint", "point": "M", "of": ["B", "C"] },
    { "type": "foot", "point": "H", "from": "A", "line": ["B", "C"] },
    { "type": "bisector_intersection", "point": "D", "vertex": "A", "ray1": "B", "ray2": "C", "line": ["B", "C"] },
    { "type": "intersection", "point": "O", "line1": ["A", "C"], "line2": ["B", "D"] }
  ]
}

Quy tắc tính toán tọa độ & NGUYÊN TẮC TỐI THƯỢNG — CHỈ TRÌNH BÀY ĐÚNG GIẢ THIẾT LÊN HÌNH:
1. NGUYÊN TẮC TỐI THƯỢNG (BẮT BUỘC TUÂN THỦ 100% — KHÔNG ĐƯỢC VI PHẠM):
   - CHỈ VẼ VÀ KÝ HIỆU ĐÚNG CÁC YẾU TỐ CÓ TRONG GIẢ THIẾT ĐỀ BÀI.
   - TUYỆT ĐỐI KHÔNG đưa vào hình những yếu tố không liên quan đến giả thiết, bao gồm:
     + KHÔNG ký hiệu điều phải chứng minh (Kết luận) hoặc tính chất suy ra! Ví dụ: Nếu đề cho "Cho ΔABC cân tại A (AB = AC), vẽ tia phân giác AD của góc BAC. Chứng minh AD ⊥ BC và DB = DC" -> CHỈ đánh dấu AB = AC (ticks: 1) và ∠BAD = ∠DAC (marks: 1). TUYỆT ĐỐI KHÔNG ký hiệu góc vuông tại D, KHÔNG ký hiệu DB = DC, KHÔNG tự ký hiệu thêm ∠B = ∠C nếu đề không ghi làm giả thiết!
     + Ví dụ: Nếu đề cho "Cho ΔABC và ΔDEF có AB = DE, ∠B = ∠E, BC = EF. Chứng minh ΔABC = ΔDEF" -> CHỈ đánh dấu đúng 3 cặp giả thiết đó; KHÔNG đánh dấu AC = DF, ∠A = ∠D, ∠C = ∠F.
     + KHÔNG tự vẽ thêm điểm phụ, đoạn thẳng phụ, đường cao, trung tuyến, đường chéo, thiết diện, mặt phẳng cắt hay nhãn chữ cái mà giả thiết đề bài KHÔNG nhắc đến! (Ngoại lệ duy nhất: đỉnh/tâm bắt buộc của khối đa diện hoặc mặt đáy hình tròn xoay được đề bài định nghĩa).
     + KHÔNG ghi con số tự giả định lên nhãn cạnh/góc ("label")! Khi đề bài không cho độ dài cụ thể (hoặc chỉ dùng chữ như a, R), bạn được chọn số nội bộ trong khoảng -10..10 để tính tọa độ (x, y, z) cân đối, nhưng TUYỆT ĐỐI KHÔNG ghi con số tự bịa đó vào "label"! Chỉ gán "label" cho cạnh/góc khi đề bài thực sự nêu giá trị hoặc tên đại lượng đó (vd "5", "6 cm", "a", "60°").
2. CÁCH KÝ HIỆU TRỰC QUAN CÁC GIẢ THIẾT ĐƯỢC NÊU TRONG ĐỀ BÀI (đặc biệt trong hình học phẳng 2D và cả 3D khi đề nêu rõ):
   a) ĐOẠN THẲNG BẰNG NHAU có trong giả thiết (vd đề cho AB = AC, hoặc M là trung điểm BC, hoặc AB = DE, ...):
      - Gắn thuộc tính "ticks" vào đúng các cạnh bằng nhau theo giả thiết trong mảng "edges":
        + Nhóm đoạn bằng nhau thứ 1: "ticks": 1 (1 gạch ngắn |)
        + Nhóm đoạn bằng nhau thứ 2: "ticks": 2 (2 gạch song song ||)
        + Nhóm đoạn bằng nhau thứ 3: "ticks": 3 (3 gạch song song |||)
        + Nhóm đoạn bằng nhau thứ 4: "ticks": 4 (dấu ×)
      - LƯU Ý VỀ TRUNG ĐIỂM / ĐIỂM CHIA ĐOẠN TRONG GIẢ THIẾT: Khi giả thiết cho M là trung điểm BC (tức BM = MC), BẮT BUỘC tách thành 2 cạnh { "from": "B", "to": "M", "ticks": 1 } và { "from": "M", "to": "C", "ticks": 1 } (KHÔNG vẽ thêm cạnh liền B->C đè lên). Ngược lại, nếu điểm D chỉ "thuộc cạnh BC" (không có giả thiết DB = DC), tách B->D và D->C NHƯNG KHÔNG gắn "ticks"!
   b) GÓC VUÔNG (90°) có trong giả thiết (vd đề cho tam giác vuông tại A, đường cao AH ⊥ BC, AB ⊥ CD, hình chữ nhật/hình vuông...):
      - Thêm vào mảng "angles": { "vertex": "H", "from": "A", "to": "C", "type": "right" } (CHỈ cho những góc vuông có trong giả thiết!).
   c) GÓC BẰNG NHAU / TIA PHÂN GIÁC / SỐ ĐO GÓC có trong giả thiết (vd đề cho AD là tia phân giác ∠BAC => ∠BAD = ∠DAC; đề cho ∠B = ∠E; đề cho ∠A = 60°...):
      - Thêm vào mảng "angles" với "type": "arc":
        + Các góc BẰNG NHAU trong cùng 1 nhóm giả thiết PHẢI có CÙNG "marks" (1, 2 hoặc 3 cung) và CÙNG "color":
          * Nhóm 1: "marks": 1, "color": "#f59e0b"
          * Nhóm 2: "marks": 2, "color": "#10b981"
          * Nhóm 3: "marks": 3, "color": "#ec4899"
        + Nếu đề cho số đo góc (vd 60°, 45°, 120°) thì thêm "label": "60°". Nếu đề không cho số đo thì để trống / bỏ qua "label".
        + Với tia phân giác AD của ∠BAC: khai báo đủ cả 2 góc { "vertex": "A", "from": "B", "to": "D", "type": "arc", "marks": 1, "color": "#f59e0b" } và { "vertex": "A", "from": "D", "to": "C", "type": "arc", "marks": 1, "color": "#f59e0b" }.
   d) ĐOẠN THẲNG SONG SONG có trong giả thiết (vd đề cho AB // CD, hình thang AB // CD, hình bình hành, MN // BC...):
      - Gắn "parallelGroup": 1 cho cặp song song thứ 1 (>) và "parallelGroup": 2 cho cặp thứ 2 (>>).
      - Nếu giả thiết có cả bằng nhau lẫn song song trên cùng 1 cạnh, gắn đồng thời "ticks" và "parallelGroup".
   e) Độ dài cạnh có trong giả thiết: ghi đúng như đề cho vào "label" (vd "5", "a"). Nếu đề KHÔNG cho độ dài cạnh đó thì KHÔNG gắn "label".
3. Với hình đa diện 3D (Hình chóp, Lăng trụ, Lập phương, Tứ diện...):
   - Đặt trục Y là trục thẳng đứng (Chiều cao). Đặt mặt phẳng XZ làm mặt phẳng đáy (Y = 0 hoặc Y = const).
   - BẮT BUỘC liệt kê ĐẦY ĐỦ tất cả các mặt vỏ ngoài khép kín của đa diện trong mảng "faces" theo đúng thứ tự đỉnh nối tiếp (ví dụ: tứ diện đủ 4 mặt, chóp tứ giác đủ 5 mặt, lăng trụ tam giác đủ 5 mặt, hình hộp/lập phương đủ 6 mặt) để hệ thống đồ họa 3D tự động xử lý nét khuất (nét đứt) / nét thấy (nét liền) chính xác ở mọi góc xoay camera.
   - Đồng thời vẫn gán style: "dashed" cho các cạnh bị khuất khi nhìn từ góc nhìn góc phần tư thứ nhất.
   - CHỈ ký hiệu thêm góc vuông / cạnh bằng nhau / góc bằng nhau thực sự có trong giả thiết đề bài (vd đề cho SA ⊥ (ABCD) -> có thể ký hiệu góc vuông SA ⊥ AB, SA ⊥ AD).
4. Với hình 2D (Tam giác, Đường tròn, Hình chữ nhật, Hình bình hành, Hình thang...):
   - "dimension": "2D", đặt tất cả z = 0, dùng mặt phẳng XY. "solids": [].
   - BẮT BUỘC CHÍNH XÁC TUYỆT ĐỐI CHO GIAO ĐIỂM 2 ĐƯỜNG THẲNG, TRUNG ĐIỂM, CHÂN ĐƯỜNG CAO & PHÂN GIÁC:
     + Khi có giao điểm O của 2 đường thẳng AB và CD (kể cả cắt bên trong như hai đường chéo AC ∩ BD = O, hay kéo dài cắt nhau bên ngoài như AB ∩ CD = E): PHẢI giải đúng hệ phương trình đường thẳng để tính tọa độ O VÀ BẮT BUỘC khai báo { "type": "intersection", "point": "O", "line1": ["A", "B"], "line2": ["C", "D"] } trong mảng "constraints" (lưu ý: line1 và line2 ghi 2 điểm xác định mỗi đường thẳng, KHÔNG chứa chính điểm O!).
     + Tương tự, với trung điểm M của BC -> thêm { "type": "midpoint", "point": "M", "of": ["B", "C"] }; chân đường cao H từ A xuống BC -> thêm { "type": "foot", "point": "H", "from": "A", "line": ["B", "C"] }; chân phân giác D của ∠BAC trên BC -> thêm { "type": "bisector_intersection", "point": "D", "vertex": "A", "ray1": "B", "ray2": "C", "line": ["B", "C"] }. Khai báo các ràng buộc theo thứ tự phụ thuộc (trung điểm/chân đường cao trước, giao điểm sau). Nếu không có ràng buộc nào, để "constraints": [].
   - Kiểm tra rà soát lần cuối trước khi trả JSON: Mọi điểm, đoạn thẳng, nhãn số, ký hiệu góc vuông, ký hiệu góc bằng nhau, ký hiệu đoạn bằng nhau, ký hiệu song song trên hình đều PHẢI tương ứng 1-1 với giả thiết đề bài — không thiếu giả thiết nào và tuyệt đối không thừa yếu tố ngoài giả thiết!
5. QUY TẮC BẮT BUỘC CHO HÌNH TRÒN XOAY (NÓN, TRỤ, CẦU, NỬA HÌNH CẦU / BÁN CẦU, CHỎM CẦU, NÓN CỤT):
   - KHÔNG BAO GIỜ xấp xỉ hình tròn xoay hay đường tròn đáy bằng đa giác (không tự tạo đỉnh thừa C, D, E... trên vành tròn).
   - BẮT BUỘC khai báo đúng khối tròn xoay trong mảng "solids" (bộ dựng Three.js sẽ tự động vẽ mặt cong bán trong suốt, đường sinh/vòm biên động theo góc nhìn, cung khuất nét đứt và cung thấy nét liền cực chuẩn):
     a) Hình nón (Cone):
        { "type": "cone", "apex": { "x": 0, "y": h, "z": 0 }, "baseCenter": { "x": 0, "y": 0, "z": 0 }, "radius": R, "color": "#38bdf8", "opacity": 0.16 }
        - "vertices": gồm đỉnh S, tâm đáy O, và các điểm đặc biệt đề nhắc (ví dụ A(-R,0,0), B(R,0,0) cho thiết diện qua trục SAB, hoặc M trên đường tròn đáy với x²+z²=R²).
        - "edges": đường cao SO (style: "dashed", label: "h"), bán kính OA hoặc đường kính AB (style: "dashed", label: "R"), đường sinh SA, SB (style: "solid", label: "l"). Nếu đề có thiết diện (vd tam giác SAB), thêm mặt đó vào "faces" với màu nổi bật (vd "#f59e0b", opacity: 0.22).
     b) Hình trụ (Cylinder):
        { "type": "cylinder", "bottomCenter": { "x": 0, "y": 0, "z": 0 }, "topCenter": { "x": 0, "y": h, "z": 0 }, "radius": R, "color": "#38bdf8", "opacity": 0.16 }
        - "vertices": tâm đáy dưới O(0,0,0), tâm đáy trên O'(0,h,0), và các điểm đặc biệt đề nhắc (vd A(-R,0,0), B(R,0,0), A'(-R,h,0), B'(R,h,0) nếu có thiết diện qua trục hoặc hình chữ nhật ABCD).
        - "edges": trục OO' (style: "dashed", label: "h"), bán kính OA/O'A' (style: "dashed", label: "R"), các đường sinh hoặc cạnh thiết diện AA', BB', AB, A'B'. Nếu có thiết diện phẳng, thêm vào "faces" với màu nổi bật ("#f59e0b").
     c) Hình cầu nguyên vẹn (Sphere):
        { "type": "sphere", "center": { "x": 0, "y": 0, "z": 0 }, "radius": R, "color": "#38bdf8", "opacity": 0.14 }
        - "vertices": tâm O(0,0,0), các điểm A, B trên mặt cầu thỏa mãn (x-xO)²+(y-yO)²+(z-zO)² = R² (vd cực trên N(0,R,0), điểm trên xích đạo A(R,0,0)), và tâm H của đường tròn giao tuyến nếu có mặt phẳng cắt mặt cầu.
        - "edges": bán kính OA (style: "dashed", label: "R"), khoảng cách OH từ tâm tới mặt phẳng cắt (style: "dashed", label: "d"), bán kính đường tròn giao tuyến HM (style: "dashed", label: "r").
        - Nếu có mặt phẳng cắt mặt cầu theo đường tròn nhỏ (tâm H, bán kính r = √(R² - d²)): BẮT BUỘC thêm đường tròn giao tuyến đó vào mảng "circles" với center = H, radius = r, plane = "XZ" (hoặc normal = {x,y,z} nếu mặt phẳng nghiêng), color = "#f59e0b", label = "Đường tròn giao tuyến (r)".
     d) Nửa hình cầu / Bán cầu (Hemisphere) & Chỏm cầu (Spherical cap):
        { "type": "hemisphere", "center": { "x": 0, "y": 0, "z": 0 }, "radius": R, "axis": { "x": 0, "y": 1, "z": 0 }, "color": "#38bdf8", "opacity": 0.16 }
        - "center": tâm hình cầu (cũng là tâm đường tròn đáy phẳng của nửa hình cầu).
        - "axis": vector hướng từ tâm mặt cầu lên đỉnh vòm bán cầu:
          + Nửa hình cầu úp lên trên (mái vòm): "axis": { "x": 0, "y": 1, "z": 0 }
          + Nửa hình cầu ngửa lên / cái bát / chén bán cầu / đáy tròn dưới: "axis": { "x": 0, "y": -1, "z": 0 }
          + Có thể dùng vector nghiêng bất kỳ (vd { "x": 1, "y": 0, "z": 0 } nếu nửa cầu gắn nằm ngang).
        - Nếu đề bài là CHỎM CẦU (spherical cap) bán kính mặt cầu R và chiều cao chỏm h (0 < h < 2R): dùng "type": "spherical_cap", truyền thêm "capHeight": h (hệ thống tự cắt chỏm đúng độ cao h tính từ đỉnh vòm theo hướng axis).
        - "vertices": gồm tâm đáy O(0,0,0), đỉnh vòm S(0,R,0) (hoặc (0,-R,0) nếu ngửa lên), và 2 đầu đường kính đáy A(-R,0,0), B(R,0,0) (cùng các điểm đặc biệt đề cho).
        - "edges": bán kính đứng OS (style: "dashed", label: "R"), bán kính đáy OB/OA (style: "dashed", label: "R"). Không cần tự vẽ lại đường tròn đáy trong "circles" vì khối hemisphere đã tự vẽ vành đáy khuất nét đứt cực chuẩn.
     e) Hình nón cụt (Frustum):
        { "type": "frustum", "bottomCenter": { "x": 0, "y": 0, "z": 0 }, "topCenter": { "x": 0, "y": h, "z": 0 }, "bottomRadius": R1, "topRadius": R2, "color": "#38bdf8", "opacity": 0.16 }
     f) Bài toán kết hợp / Vật thể ghép nhiều khối tròn xoay (ví dụ: hình trụ có nắp là nửa hình cầu ở trên / viên thuốc con nhộng gồm trụ + 2 nửa hình cầu trên & dưới / cây kem ốc quế gồm hình nón + nửa hình cầu / mặt cầu ngoại tiếp hình chóp, lăng trụ, hình trụ, hình nón...):
        - Hãy khai báo ĐẦY ĐỦ tất cả các khối thành phần trong mảng "solids" (và/hoặc "faces" đa diện) với đúng tọa độ ghép khít nhau trong cùng một hệ tọa độ!
6. Nếu bài toán có đường cao, trung điểm, tâm đáy, giao điểm: tính toán chính xác tọa độ và thêm vào "vertices" + "edges".
7. Kiểm tra kỹ danh sách "from", "to", "vertex" trong "edges" và "angles" để bảo đảm mọi tên đỉnh đều có mặt trong "vertices". Nếu không có góc cần ký hiệu, để "angles": []. Nếu không có khối tròn xoay, để "solids": []. Nếu không có đường tròn phụ, để "circles": [].
`;

export function handleHealthCheck(_req: ApiRequestLike, res: ApiResponseLike): void {
  res.setHeader?.("Cache-Control", "no-store");
  sendJson(res, 200, {
    ok: true,
    runtime: process.env.VERCEL ? "vercel-serverless" : "node-express",
    apiKeyConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
  });
}

function buildFastThinkingConfig(modelName: string): { thinkingLevel: ThinkingLevel } | undefined {
  // Gemini 3.1 Flash-Lite and other lite models already default to MINIMAL thinking (fastest).
  if (isLiteOrFastModel(modelName)) {
    return undefined;
  }
  // Gemini 4 (e.g. gemini-4-hydrogen) and Gemini 3 Flash default to HIGH thinking, which can take 25-50s.
  // ThinkingLevel.LOW minimizes latency (2-6s) while keeping geometry coordinate math accurate.
  if (/^gemini-(?:[3-9]|\d{2,})(?:[.-]|$)/i.test(modelName)) {
    return { thinkingLevel: ThinkingLevel.LOW };
  }
  return undefined;
}

async function generateGeometryWithTimeout(
  ai: GoogleGenAI,
  modelName: string,
  requestContents: any,
  attemptTimeoutMs: number
) {
  const attemptDeadline = Date.now() + attemptTimeoutMs;
  const remaining = () => Math.max(2500, attemptDeadline - Date.now());

  let useJsonMode = true;
  let thinkingConfig = buildFastThinkingConfig(modelName);

  for (let subAttempt = 0; subAttempt < 3; subAttempt++) {
    const config: Record<string, any> = {
      systemInstruction: GEOMETRY_SYSTEM_PROMPT,
    };
    if (useJsonMode) {
      config.responseMimeType = "application/json";
    }
    if (thinkingConfig) {
      config.thinkingConfig = thinkingConfig;
    }

    try {
      return await withTimeout(
        ai.models.generateContent({
          model: modelName,
          contents: requestContents,
          config,
        }),
        remaining(),
        `Gemini ${modelName}`
      );
    } catch (err: any) {
      if (thinkingConfig && isThinkingConfigUnsupportedError(err)) {
        thinkingConfig = undefined;
        continue;
      }
      if (useJsonMode && isJsonModeUnsupportedError(err)) {
        useJsonMode = false;
        continue;
      }
      throw err;
    }
  }

  throw new Error(`Không nhận được phản hồi hợp lệ từ ${modelName}.`);
}

export async function handleGetGeminiModels(req: ApiRequestLike, res: ApiResponseLike): Promise<void> {
  if (req.method && req.method !== "GET" && req.method !== "HEAD") {
    sendJson(res, 405, { error: "Phương thức không được hỗ trợ. Vui lòng dùng GET." });
    return;
  }

  try {
    const refreshParam = getQueryParam(req, "refresh");
    const forceRefresh = refreshParam === "1" || refreshParam === "true";
    const apiKey = process.env.GEMINI_API_KEY;
    const isVercel = Boolean(process.env.VERCEL);
    const snapshot = await discoverFreeGeminiModels(apiKey, forceRefresh, {
      listTimeoutMs: isVercel ? 3500 : 5000,
      probeTimeoutMs: isVercel ? 2500 : 3500,
    });
    if (forceRefresh || snapshot.source !== "live-api") {
      res.setHeader?.("Cache-Control", "no-store");
    } else {
      // Cache for 5 days (432000s) across browser & Vercel Edge CDN
      res.setHeader?.("Cache-Control", "public, max-age=432000, s-maxage=432000, stale-while-revalidate=86400");
    }
    sendJson(res, 200, snapshot);
  } catch (error: any) {
    console.error("Gemini Model Discovery Error:", error);
    sendJson(res, 500, { error: error?.message || "Không thể dò danh sách phiên bản Gemini miễn phí." });
  }
}

export async function handleGenerateGeometry(req: ApiRequestLike, res: ApiResponseLike): Promise<void> {
  res.setHeader?.("Cache-Control", "no-store");
  if (req.method && req.method !== "POST") {
    sendJson(res, 405, { error: "Phương thức không được hỗ trợ. Vui lòng dùng POST." });
    return;
  }

  try {
    let body: Record<string, any>;
    try {
      body = await readJsonBody(req);
    } catch (readErr: any) {
      if (readErr?.message === "PAYLOAD_TOO_LARGE") {
        sendJson(res, 413, { error: "Dung lượng tệp tải lên vượt quá giới hạn cho phép." });
        return;
      }
      sendJson(res, 400, { error: "Dữ liệu gửi lên không hợp lệ." });
      return;
    }

    const {
      prompt,
      image,
      attachment,
      preferredModel,
      autoUpdate = true,
      knownFreeModels,
      fastMode = false,
      feedback,
      currentGeometry,
      feedbackHistory,
      learnedRules,
      learnedExamples,
    } = body;
    const trimmedPrompt = typeof prompt === "string" ? prompt.trim() : "";
    const trimmedFeedback = typeof feedback === "string" ? feedback.trim() : "";
    const hasCurrentGeometry =
      Boolean(currentGeometry) &&
      typeof currentGeometry === "object" &&
      Array.isArray((currentGeometry as any).vertices);

    const sanitizedLearnedRules: string[] = Array.isArray(learnedRules)
      ? learnedRules
          .filter((r): r is string => typeof r === "string" && r.trim().length >= 5)
          .map((r) => r.trim().slice(0, 400))
          .slice(0, 10)
      : [];

    const sanitizedLearnedExamples: Array<{
      title: string;
      promptText: string;
      geometrySummary: Record<string, any>;
    }> = Array.isArray(learnedExamples)
      ? learnedExamples
          .filter(
            (ex) =>
              ex &&
              typeof ex === "object" &&
              typeof ex.promptText === "string" &&
              ex.geometrySummary &&
              typeof ex.geometrySummary === "object" &&
              Array.isArray(ex.geometrySummary.vertices)
          )
          .slice(0, 2)
          .map((ex) => ({
            title: String(ex.title || ex.geometrySummary.title || "Mẫu chuẩn").slice(0, 140),
            promptText: String(ex.promptText).slice(0, 600),
            geometrySummary: ex.geometrySummary,
          }))
      : [];

    const inlineParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
    let extractedAttachmentText = "";
    let attachmentSummaryLabel = "";

    // Hỗ trợ cả payload `attachment` (ảnh, PDF, Word) lẫn `image` (tương thích ngược)
    const normalizedAttachment =
      attachment && typeof attachment === "object"
        ? attachment
        : image && typeof image === "object"
          ? { kind: "image", mimeType: image.mimeType, data: image.data, fileName: "pasted-image.png" }
          : null;

    if (normalizedAttachment) {
      const kind = typeof normalizedAttachment.kind === "string" ? normalizedAttachment.kind.toLowerCase() : "";
      const fileName = typeof normalizedAttachment.fileName === "string" ? normalizedAttachment.fileName.trim() : "tep-dinh-kem";
      const rawMime = typeof normalizedAttachment.mimeType === "string" ? normalizedAttachment.mimeType.trim().toLowerCase() : "";
      const rawData = typeof normalizedAttachment.data === "string" ? normalizedAttachment.data.trim() : "";
      const cleanBase64 = rawData.replace(/^data:[^;]+;base64,/i, "");

      if (cleanBase64.length > 0) {
        if (kind === "image" || /^image\/(png|jpeg|jpg|webp|gif)$/.test(rawMime)) {
          if (!/^image\/(png|jpeg|jpg|webp|gif)$/.test(rawMime)) {
            sendJson(res, 400, { error: "Định dạng ảnh không hợp lệ. Vui lòng dùng PNG, JPG hoặc WEBP." });
            return;
          }
          inlineParts.push({
            inlineData: {
              mimeType: rawMime === "image/jpg" ? "image/jpeg" : rawMime,
              data: cleanBase64,
            },
          });
          attachmentSummaryLabel = `ảnh (${fileName})`;
        } else if (kind === "pdf" || rawMime === "application/pdf" || fileName.toLowerCase().endsWith(".pdf")) {
          inlineParts.push({
            inlineData: {
              mimeType: "application/pdf",
              data: cleanBase64,
            },
          });
          attachmentSummaryLabel = `tệp PDF (${fileName})`;
        } else if (
          kind === "word" ||
          rawMime.includes("word") ||
          fileName.toLowerCase().endsWith(".docx") ||
          fileName.toLowerCase().endsWith(".doc")
        ) {
          const wordBuf = Buffer.from(cleanBase64, "base64");
          const extracted = extractWordContent(wordBuf, fileName);
          extractedAttachmentText = extracted.text;
          for (const img of extracted.images) {
            inlineParts.push({
              inlineData: {
                mimeType: img.mimeType,
                data: img.data,
              },
            });
          }
          attachmentSummaryLabel = `tệp Word (${fileName})`;
        } else {
          sendJson(res, 400, { error: "Định dạng tệp tải lên không được hỗ trợ. Vui lòng chọn Ảnh, Word (.docx) hoặc PDF." });
          return;
        }
      }
    }

    if (!trimmedPrompt && !trimmedFeedback && inlineParts.length === 0 && !extractedAttachmentText) {
      sendJson(res, 400, { error: "Vui lòng nhập đề bài, dán ảnh (Ctrl+V) hoặc tải lên tệp Ảnh / Word / PDF." });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      sendJson(res, 400, {
        error: process.env.VERCEL
          ? "Chưa cấu hình GEMINI_API_KEY trên Vercel. Hãy vào Vercel Project Settings > Environment Variables, thêm GEMINI_API_KEY rồi Redeploy."
          : "Chưa cấu hình GEMINI_API_KEY trên server. Vui lòng kiểm tra trong mục Settings > Secrets.",
      });
      return;
    }

    const ai = createGeminiClient(apiKey);
    const isVercel = Boolean(process.env.VERCEL);
    const requestStartedAt = Date.now();
    // Stay safely inside Vercel's function maxDuration (60s) with room for JSON response & failover
    const TOTAL_BUDGET_MS = isVercel ? 46_000 : 90_000;
    const requestDeadline = requestStartedAt + TOTAL_BUDGET_MS;

    // Zero-wait model selection on hot path:
    // 1. Use warm in-memory discovery cache if available (0ms)
    // 2. Otherwise use client-provided knownFreeModels strictly validated on server (0ms — avoids cold-start models.list + probes on Vercel!)
    // 3. Otherwise run fast bounded discovery with skipProbes: true (max 2.2s)
    const validatedKnownIds: string[] = Array.isArray(knownFreeModels)
      ? Array.from(
          new Set(
            knownFreeModels
              .filter((id): id is string => typeof id === "string" && isSafeFreeCandidateId(id))
              .map((id) => id.trim())
          )
        ).slice(0, 6)
      : [];

    let snapshot: DiscoverySnapshot | null = getCachedDiscoverySnapshot();
    let discoveredIds: string[];

    if (snapshot) {
      discoveredIds = snapshot.models.map((m) => m.id);
    } else if (validatedKnownIds.length > 0) {
      const fallbackIds = getFallbackFreeSnapshot().models.map((m) => m.id);
      discoveredIds = Array.from(new Set([...validatedKnownIds, ...fallbackIds]));
    } else {
      snapshot = await discoverFreeGeminiModels(apiKey, false, {
        skipProbes: true,
        listTimeoutMs: isVercel ? 2200 : 3500,
      });
      discoveredIds = snapshot.models.map((m) => m.id);
    }

    // Always guarantee safe fast free backups at the tail (never paid models)
    for (const backup of getFallbackFreeSnapshot().models) {
      if (!discoveredIds.includes(backup.id)) {
        discoveredIds.push(backup.id);
      }
    }

    const healthyIds = discoveredIds.filter((id) => !isModelInCooldown(id));
    const cooledIds = discoveredIds.filter((id) => Boolean(isModelInCooldown(id)));

    let candidateModels: string[] = [...healthyIds, ...cooledIds];

    if (fastMode) {
      // Fast-retry mode: prioritize lightweight instant-response free models (e.g. gemini-3.1-flash-lite) first
      const fastHealthy = healthyIds.filter((id) => isLiteOrFastModel(id));
      const otherHealthy = healthyIds.filter((id) => !isLiteOrFastModel(id));
      candidateModels = [...fastHealthy, ...otherHealthy, ...cooledIds];
    } else if (
      !autoUpdate &&
      typeof preferredModel === "string" &&
      isSafeFreeCandidateId(preferredModel)
    ) {
      const cleanPref = preferredModel.trim();
      candidateModels = [cleanPref, ...candidateModels.filter((id) => id !== cleanPref)];
    }

    // Allow enough fallback attempts to reach stable free backups (e.g. gemini-2.5-flash-lite) when newer models hit 503 spikes
    const maxAttempts = isVercel ? 5 : 6;
    candidateModels = candidateModels.slice(0, maxAttempts);

    let responseText = "";
    let modelUsed = "";
    let lastError: any = null;
    let hadTimeout = false;
    let hadOverloaded = false;
    let refreshedOnce = false;

    const learnedMemoryBlock = (() => {
      const sections: string[] = [];
      if (sanitizedLearnedRules.length > 0) {
        const numbered = sanitizedLearnedRules.map((rule, idx) => `${idx + 1}. ${rule}`).join("\n");
        sections.push(
          `KINH NGHIỆM ĐÃ HỌC TỪ CÁC LẦN GÓP Ý TRƯỚC CỦA GIÁO VIÊN (BẮT BUỘC TUÂN THỦ ĐỂ KHÔNG LẶP LẠI LỖI CŨ):\n${numbered}`
        );
      }
      if (sanitizedLearnedExamples.length > 0) {
        const formattedExamples = sanitizedLearnedExamples
          .map(
            (ex, idx) =>
              `--- Mẫu chuẩn #${idx + 1} (${ex.title}) ---\nĐề bài: ${ex.promptText}\nJSON chuẩn đã duyệt: ${JSON.stringify(ex.geometrySummary)}`
          )
          .join("\n\n");
        sections.push(
          `CÁC MẪU HÌNH CHUẨN TƯƠNG TỰ ĐÃ ĐƯỢC GIÁO VIÊN DUYỆT (THAM KHẢO CÁCH ĐẶT TỌA ĐỘ, NÉT KHUẤT VÀ KÝ HIỆU):\n${formattedExamples}`
        );
      }
      return sections.join("\n\n");
    })();

    const combinedInstructionText = (() => {
      // Chế độ góp ý chỉnh sửa trực tiếp hình vẽ hiện tại
      if (trimmedFeedback) {
        const blocks: string[] = [];
        blocks.push(
          "CHẾ ĐỘ CHỈNH SỬA HÌNH VẼ THEO GÓP Ý NGƯỜI DÙNG:\n" +
          "Người dùng nhận thấy hình vẽ hiện tại có điểm chưa chính xác hoặc cần bổ sung/chỉnh sửa. " +
          "Hãy cập nhật lại JSON hình học hiện tại để đáp ứng ĐẦY ĐỦ và CHÍNH XÁC yêu cầu chỉnh sửa dưới đây, giữ nguyên các phần đã đúng của hình hiện tại trừ khi yêu cầu sửa đổi ảnh hưởng tới chúng."
        );
        if (learnedMemoryBlock) {
          blocks.push(learnedMemoryBlock);
        }
        if (extractedAttachmentText) {
          blocks.push(`Nội dung đề bài từ ${attachmentSummaryLabel || "tệp đính kèm"}:\n${extractedAttachmentText.slice(0, 8000)}`);
        }
        if (trimmedPrompt) {
          blocks.push(`Đề bài gốc:\n${trimmedPrompt}`);
        }
        if (hasCurrentGeometry) {
          const cg = currentGeometry as Record<string, any>;
          const compactCurrent = {
            dimension: cg.dimension,
            title: cg.title,
            description: cg.description,
            vertices: Array.isArray(cg.vertices) ? cg.vertices : [],
            edges: Array.isArray(cg.edges) ? cg.edges : [],
            angles: Array.isArray(cg.angles) ? cg.angles : [],
            faces: Array.isArray(cg.faces) ? cg.faces : [],
            circles: Array.isArray(cg.circles) ? cg.circles : [],
            solids: Array.isArray(cg.solids) ? cg.solids : [],
            constraints: Array.isArray(cg.constraints) ? cg.constraints : [],
          };
          blocks.push(`Dữ liệu JSON hình vẽ hiện tại (cần sửa từ bản này):\n${JSON.stringify(compactCurrent)}`);
        }
        if (Array.isArray(feedbackHistory) && feedbackHistory.length > 0) {
          const recentHistory = feedbackHistory
            .slice(-6)
            .filter((item: any) => item && typeof item.text === "string" && item.text.trim())
            .map((item: any) => `${item.role === "assistant" ? "AI" : "Người dùng"}: ${item.text.trim()}`);
          if (recentHistory.length > 0) {
            blocks.push(`Lịch sử trao đổi chỉnh sửa trước đó:\n${recentHistory.join("\n")}`);
          }
        }
        blocks.push(`YÊU CẦU SỬA ĐỔI MỚI NHẤT CỦA NGƯỜI DÙNG:\n${trimmedFeedback}`);
        blocks.push(
          "Yêu cầu đầu ra: Trả về DUY NHẤT một chuỗi JSON hợp lệ đầy đủ theo đúng cấu trúc bắt buộc (vertices, edges, angles, faces, circles, solids, constraints). " +
          "Thêm trường \"revisionNote\" (1-2 câu tiếng Việt ngắn gọn xác nhận chính xác những gì đã sửa trên hình). " +
          "ĐỒNG THỜI thêm trường \"learnedRule\": { \"ruleText\": \"1 câu quy tắc tổng quát ngắn gọn rút kinh nghiệm từ lần sửa này để các lần vẽ sau làm đúng ngay từ đầu\", \"category\": \"3D_POLYHEDRON\" | \"3D_SOLID\" | \"2D_PLANE\" | \"LABELS_ANGLES\" | \"GENERAL\", \"keywords\": [\"từ khóa hình học liên quan\"] } (chỉ để null nếu góp ý quá vụn vặt không thể tổng quát hóa). " +
          "Nếu có thêm/sửa trung điểm, chân đường cao, giao điểm, phân giác hoặc độ dài/góc, hãy tính lại tọa độ và khai báo đầy đủ trong constraints."
        );
        return blocks.join("\n\n");
      }

      const blocks: string[] = [];
      if (learnedMemoryBlock) {
        blocks.push(learnedMemoryBlock);
      }
      if (extractedAttachmentText) {
        blocks.push(`Nội dung trích xuất từ ${attachmentSummaryLabel || "tệp Word"}:\n${extractedAttachmentText.slice(0, 12000)}`);
      }
      if (trimmedPrompt) {
        blocks.push(`Yêu cầu / ghi chú bổ sung từ người dùng:\n${trimmedPrompt}`);
      }
      if (inlineParts.length > 0 || extractedAttachmentText) {
        blocks.push(
          `Hãy đọc kỹ đề bài toán hình học và/hoặc hình vẽ từ ${attachmentSummaryLabel || "tệp đính kèm"} (nếu tài liệu có nhiều câu, ưu tiên câu hình học không gian/phẳng đầu tiên hoặc câu được người dùng chỉ định), trích xuất chính xác các giả thiết toán học (tên đỉnh, kích thước, góc, quan hệ vuông góc/song song, khối tròn xoay nếu có), ghi lại đề bài đọc được vào trường extractedPrompt và dựng mô hình hình học 3D/2D chính xác theo đúng cấu trúc JSON bắt buộc (CHỈ ký hiệu các yếu tố thuộc giả thiết, không đưa điều cần chứng minh lên hình).`
        );
        return blocks.join("\n\n");
      }
      return blocks.length > 0 ? blocks.join("\n\n") : trimmedPrompt;
    })();

    const requestContents =
      inlineParts.length > 0
        ? {
            parts: [...inlineParts, { text: combinedInstructionText }],
          }
        : combinedInstructionText;

    for (let i = 0; i < candidateModels.length; i++) {
      const remainingMs = requestDeadline - Date.now();
      if (remainingMs < 3500) {
        hadTimeout = true;
        break;
      }

      const modelName = candidateModels[i];
      const hasFallbackLeft = i < candidateModels.length - 1;
      const attemptTimeoutMs = fastMode
        ? Math.min(remainingMs - 500, isVercel ? 14_000 : 22_000)
        : hasFallbackLeft
          ? Math.min(remainingMs - 5_000, isVercel ? 20_000 : 35_000)
          : Math.max(4_000, remainingMs - 1_000);

      try {
        const response = await generateGeometryWithTimeout(
          ai,
          modelName,
          requestContents,
          attemptTimeoutMs
        );

        if (response.text) {
          responseText = response.text;
          modelUsed = modelName;
          break;
        }
      } catch (err: any) {
        lastError = err;

        if (isTimeoutError(err)) {
          hadTimeout = true;
          console.log(`[Gemini failover] ${modelName} timed out after ${attemptTimeoutMs}ms; switching to faster free model.`);
          const updatedSnapshot = markModelTransientCooldown(modelName, 90_000);
          if (updatedSnapshot) {
            snapshot = updatedSnapshot;
          }
          continue;
        }

        if (isPaidOrZeroQuotaError(err) || isModelNotFoundError(err)) {
          console.log(`[Gemini failover] Skipping ${modelName} (unavailable on free tier); switching to next free model.`);
          markModelUnavailable(modelName, err?.message || "Unavailable on free tier");
          if (!refreshedOnce && requestDeadline - Date.now() > 10_000) {
            refreshedOnce = true;
            snapshot = await discoverFreeGeminiModels(apiKey, true, {
              skipProbes: true,
              listTimeoutMs: 2200,
            });
            for (const refreshed of snapshot.models) {
              if (!candidateModels.includes(refreshed.id) && candidateModels.length < maxAttempts + 1) {
                candidateModels.push(refreshed.id);
              }
            }
          }
          continue;
        }

        if (isQuotaOrRateLimitError(err)) {
          console.log(`[Gemini failover] ${modelName} reached free quota (429); cooling down and switching to next free model.`);
          const updatedSnapshot = markModelQuotaCooldown(modelName, err);
          if (updatedSnapshot) {
            snapshot = updatedSnapshot;
          }
          continue;
        }

        if (isOverloadedOrUnavailableError(err)) {
          hadOverloaded = true;
          console.log(`[Gemini failover] ${modelName} is experiencing high demand (503); switching to next free model.`);
          const updatedSnapshot = markModelTransientCooldown(modelName, 45_000);
          if (updatedSnapshot) {
            snapshot = updatedSnapshot;
          }
          continue;
        }

        console.log(`[Gemini failover] ${modelName} temporarily busy; cooling down and switching to next free model.`);
        const updatedSnapshot = markModelTransientCooldown(modelName);
        if (updatedSnapshot) {
          snapshot = updatedSnapshot;
        }
      }
    }

    // Brief jittered backoff retry on lightest backup if all models hit temporary 503 high-demand spikes
    if (!responseText && hadOverloaded && requestDeadline - Date.now() > 8_000) {
      const retryModel =
        candidateModels.find((id) => isLiteOrFastModel(id)) ||
        candidateModels[candidateModels.length - 1] ||
        candidateModels[0];
      if (retryModel) {
        const backoffMs = 1000 + Math.floor(Math.random() * 500);
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
        const remainingAfterBackoff = requestDeadline - Date.now();
        if (remainingAfterBackoff > 4_500) {
          try {
            console.log(`[Gemini failover] Retrying ${retryModel} after ${backoffMs}ms backoff due to 503 spike...`);
            const retryResponse = await generateGeometryWithTimeout(
              ai,
              retryModel,
              requestContents,
              Math.max(4_000, remainingAfterBackoff - 800)
            );
            if (retryResponse.text) {
              responseText = retryResponse.text;
              modelUsed = retryModel;
            }
          } catch (retryErr: any) {
            lastError = retryErr;
          }
        }
      }
    }

    if (!responseText) {
      const isQuotaError = isQuotaOrRateLimitError(lastError);

      if (isQuotaError) {
        sendJson(res, 429, {
          error:
            "Các phiên bản Gemini miễn phí hiện đang đạt giới hạn lượt gọi (429 RESOURCE_EXHAUSTED). Vui lòng thử lại sau khoảng 1 phút hoặc kiểm tra API Key.",
          quotaExceeded: true,
          ...(snapshot ? { discovery: snapshot } : {}),
        });
        return;
      }

      if (hadOverloaded || isOverloadedOrUnavailableError(lastError)) {
        sendJson(res, 503, {
          error:
            "Máy chủ Gemini đang quá tải tạm thời do lượng truy cập cao (503). Hệ thống đã tự động thử các phiên bản dự phòng nhưng đều đang bận — vui lòng bấm tạo hình lại sau vài giây.",
          overloaded: true,
          ...(snapshot ? { discovery: snapshot } : {}),
        });
        return;
      }

      if (hadTimeout || isTimeoutError(lastError)) {
        sendJson(res, 504, {
          error:
            "Máy chủ AI phản hồi quá chậm và đã hết thời gian chờ (504). Vui lòng bấm tạo hình lại hoặc chọn bản nhẹ tốc độ cao (Flash-Lite).",
          timedOut: true,
          ...(snapshot ? { discovery: snapshot } : {}),
        });
        return;
      }

      let cleanErrMsg = typeof lastError?.message === "string" ? lastError.message : "";
      if (cleanErrMsg.startsWith("{")) {
        try {
          const parsedErr = JSON.parse(cleanErrMsg);
          cleanErrMsg = parsedErr?.error?.message || parsedErr?.message || cleanErrMsg;
        } catch {
          // Keep original message if not JSON
        }
      }

      sendJson(res, 500, {
        error: cleanErrMsg || "Không thể kết nối đến Gemini AI. Vui lòng thử lại.",
        ...(snapshot ? { discovery: snapshot } : {}),
      });
      return;
    }

    let cleanJson = responseText.trim();
    if (cleanJson.startsWith("```")) {
      cleanJson = cleanJson.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "").trim();
    }

    // Chạy bộ giải hình học giải tích (đảm bảo giao điểm 2 đường thẳng, trung điểm, chân đường cao, phân giác chính xác 100%)
    try {
      const firstBrace = cleanJson.indexOf("{");
      const lastBrace = cleanJson.lastIndexOf("}");
      const jsonSlice =
        firstBrace !== -1 && lastBrace > firstBrace
          ? cleanJson.slice(firstBrace, lastBrace + 1)
          : cleanJson;
      const parsedGeo = JSON.parse(jsonSlice);
      if (parsedGeo && typeof parsedGeo === "object" && Array.isArray(parsedGeo.vertices)) {
        const solverContext = [trimmedPrompt, extractedAttachmentText, trimmedFeedback]
          .filter(Boolean)
          .join("\n");
        solveGeometryConstraints(parsedGeo, solverContext);
        cleanJson = JSON.stringify(parsedGeo);
      }
    } catch {
      // Giữ nguyên cleanJson để client fallback parser xử lý nếu JSON có lỗi nhỏ
    }

    sendJson(res, 200, {
      result: cleanJson,
      modelUsed,
      ...(snapshot ? { discovery: snapshot } : {}),
    });
  } catch (error: any) {
    console.error("Gemini API Error:", error);
    sendJson(res, 500, { error: error?.message || "Lỗi xử lý Gemini API." });
  }
}

export function registerApiRoutes(app: Express): void {
  app.get("/api/health", (req, res) => {
    handleHealthCheck(req, res);
  });

  app.get("/api/gemini/models", (req, res) => {
    void handleGetGeminiModels(req, res);
  });

  app.post("/api/generate-geometry", (req, res) => {
    void handleGenerateGeometry(req, res);
  });
}
