import zlib from "zlib";

export interface ExtractedWordImage {
  mimeType: string;
  data: string;
  name: string;
}

export interface ExtractedWordContent {
  text: string;
  images: ExtractedWordImage[];
}

interface ZipEntry {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  localHeaderOffset: number;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function parseZipEntries(buffer: Buffer): ZipEntry[] {
  // Find End of Central Directory (EOCD) signature: 0x06054b50
  const minEocdSize = 22;
  const maxCommentLen = 65535;
  const searchStart = Math.max(0, buffer.length - minEocdSize - maxCommentLen);
  let eocdOffset = -1;

  for (let i = buffer.length - minEocdSize; i >= searchStart; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error("Tệp .docx không đúng định dạng nén ZIP chuẩn.");
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  const entries: ZipEntry[] = [];

  let cursor = centralDirOffset;
  for (let idx = 0; idx < totalEntries && cursor + 46 <= buffer.length; idx++) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) break;

    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const name = buffer.toString("utf8", cursor + 46, cursor + 46 + nameLen);
    entries.push({
      name,
      compressionMethod,
      compressedSize,
      localHeaderOffset,
    });

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

function readZipEntryBuffer(buffer: Buffer, entry: ZipEntry): Buffer | null {
  const offset = entry.localHeaderOffset;
  if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) {
    return null;
  }

  const nameLen = buffer.readUInt16LE(offset + 26);
  const extraLen = buffer.readUInt16LE(offset + 28);
  const dataStart = offset + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buffer.length) return null;

  const compressed = buffer.subarray(dataStart, dataEnd);
  if (entry.compressionMethod === 0) {
    return compressed;
  }
  if (entry.compressionMethod === 8) {
    return zlib.inflateRawSync(compressed);
  }
  return null;
}

function extractTextFromWordXml(xml: string): string {
  // Preserve paragraph breaks, line breaks, tabs, table cell separation, and BOTH normal text (<w:t>) & Word Math equations (<m:t>)
  const withBreaks = xml
    .replace(/<w:tab\b[^>]*\/>/g, " ")
    .replace(/<w:(?:br|cr)\b[^>]*\/>/g, "\n")
    .replace(/<\/w:tc>/g, "  ")
    .replace(/<\/w:p>/g, "\n");

  // Extract content of all <w:t ...> and <m:t ...> tags alongside preserved newlines
  const tokens: string[] = [];
  const regex = /<(?:w|m):t\b[^>]*>([\s\S]*?)<\/(?:w|m):t>|(\n)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(withBreaks)) !== null) {
    if (match[2]) {
      tokens.push("\n");
    } else if (match[1] !== undefined) {
      tokens.push(decodeXmlEntities(match[1]));
    }
  }

  return tokens
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function mimeFromMediaName(name: string): string | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  return null;
}

export function extractWordContent(buffer: Buffer, fileName = "document.docx"): ExtractedWordContent {
  if (!buffer || buffer.length < 4) {
    throw new Error("Tệp Word trống hoặc không hợp lệ.");
  }

  // Case 1: Standard OOXML .docx (ZIP magic header PK\x03\x04)
  if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    const entries = parseZipEntries(buffer);
    const textParts: string[] = [];
    const images: ExtractedWordImage[] = [];

    const docEntry = entries.find((e) => e.name === "word/document.xml");
    if (docEntry) {
      const xmlBuf = readZipEntryBuffer(buffer, docEntry);
      if (xmlBuf) {
        const extracted = extractTextFromWordXml(xmlBuf.toString("utf8"));
        if (extracted) textParts.push(extracted);
      }
    }

    // Also inspect embedded diagrams/screenshots inside word/media/* (up to 2 images, <= 4MB each)
    const mediaEntries = entries.filter((e) => e.name.startsWith("word/media/") && mimeFromMediaName(e.name));
    for (const media of mediaEntries) {
      if (images.length >= 2) break;
      const mimeType = mimeFromMediaName(media.name);
      if (!mimeType) continue;
      const imgBuf = readZipEntryBuffer(buffer, media);
      if (imgBuf && imgBuf.length > 0 && imgBuf.length <= 4 * 1024 * 1024) {
        images.push({
          mimeType,
          data: imgBuf.toString("base64"),
          name: media.name,
        });
      }
    }

    const fullText = textParts.join("\n\n").trim();
    if (!fullText && images.length === 0) {
      throw new Error(`Không tìm thấy nội dung văn bản hay hình ảnh trong tệp "${fileName}".`);
    }

    return { text: fullText, images };
  }

  // Case 2: HTML / XML saved with .doc extension
  const headText = buffer.subarray(0, Math.min(buffer.length, 512)).toString("utf8").trim().toLowerCase();
  if (headText.includes("<html") || headText.includes("<?xml") || headText.includes("<!doctype")) {
    const rawHtml = buffer.toString("utf8");
    const stripped = decodeXmlEntities(
      rawHtml
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<(?:br|\/p|\/div|\/tr|\/li|\/h[1-6])[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, " ")
    )
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    if (stripped) {
      return { text: stripped, images: [] };
    }
  }

  // Case 3: Legacy binary .doc (OLE2 Compound File)
  if (buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0) {
    throw new Error(
      "Định dạng Word cũ (.doc nhị phân) chưa hỗ trợ trích xuất trực tiếp công thức toán. Vui lòng lưu tệp dưới dạng .docx hoặc .pdf rồi tải lên lại."
    );
  }

  // Case 4: Plain text / RTF fallback
  const fallbackText = buffer.toString("utf8").replace(/\0/g, "").trim();
  if (fallbackText.length > 5) {
    return { text: fallbackText.slice(0, 12000), images: [] };
  }

  throw new Error(`Không thể đọc nội dung tệp Word "${fileName}". Vui lòng dùng định dạng .docx hoặc .pdf.`);
}
