export interface ParsedCertificateData {
  regNo: string | null;
  chassisNo: string | null;
  make: string | null;
  model: string | null;
  year: string | null;
  bodyType: string | null;
  color: string | null;
  classification: string | null;
  fuelType: string | null;
  engineNo: string | null;
  cylinders: string | null;
  engineCC: string | null;
  grossWeight: string | null;
  netWeight: string | null;
  customsNo: string | null;
  ownerName: string | null;
  phone: string | null;
  address: string | null;
  quality: "CLEAR" | "MODERATE" | "BLURRY";
  warning: string | null;
  rawText?: string;
}

const KNOWN_MAKES = [
  "TOYOTA", "HONDA", "HYUNDAI", "KIA", "NISSAN", "MERCEDES", "MERCEDES-BENZ",
  "BMW", "FORD", "VOLKSWAGEN", "VW", "LEXUS", "MAZDA", "MITSUBISHI", "SUZUKI",
  "SUBARU", "PEUGEOT", "RENAULT", "CHEVROLET", "ISUZU", "JEEP", "LAND ROVER",
  "RANGE ROVER", "AUDI", "VOLVO", "CHERY", "JETOUR", "CHANGAN", "GEELY", "BYD",
  "TESLA", "INFINITI", "ACURA", "DODGE", "GMC", "CADILLAC", "PORSCHE", "MAN",
  "DAF", "SCANIA", "HINO", "HOWO", "SINOTRUK", "BAJAJ", "ROYAL", "HAOJUE",
];

/**
 * Parses raw OCR text from a Ghana DVLA Vehicle Registration Certificate (Form C / Page 2)
 * into structured booking fields. Works with both Tesseract.js and EasyOCR/PaddleOCR output.
 */
export function parseDvlaCertificateText(rawText: string): ParsedCertificateData {
  const text = (rawText || "").replace(/\r/g, "\n");
  const upper = text.toUpperCase();
  const lines = upper
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  // 1. Vehicle Reg No (e.g. AT 5797-26, GR 1234-25, GX 4521-24, AS 889-23)
  let regNo: string | null = null;
  const regMatch = upper.match(/\b([A-Z]{2,3}\s*\d{1,5}\s*-\s*\d{2})\b/);
  if (regMatch) {
    regNo = regMatch[1].replace(/\s+/g, " ").replace(/\s*-\s*/, "-").trim();
  }

  // 2. Chassis / VIN (17 alphanumeric chars excluding I, O, Q)
  let chassisNo: string | null = null;
  const vinMatch = upper.match(/\b([A-HJ-NPR-Z0-9]{17})\b/);
  if (vinMatch) {
    chassisNo = vinMatch[1];
  } else {
    const chassisLine = lines.find((l) => l.includes("CHASSIS") || l.includes("V.I.N"));
    if (chassisLine) {
      const m = chassisLine.match(/([A-Z0-9]{11,17})/);
      if (m) chassisNo = m[1];
    }
  }

  // 3. Make
  let make: string | null = null;
  for (const m of KNOWN_MAKES) {
    const re = new RegExp(`\\b${m.replace("-", "[- ]")}\\b`);
    if (re.test(upper)) {
      make = m;
      break;
    }
  }

  // 4. Model (look near MODEL NAME or right after Make)
  let model: string | null = null;
  const modelMatch = upper.match(/(?:MODEL\s*NAME[^A-Z0-9]*|SUB-MODEL[^A-Z0-9]*)([A-Z0-9][A-Z0-9\- ]{1,18})/);
  if (modelMatch) {
    const candidate = modelMatch[1].replace(/OR\s*NO\.?/g, "").trim();
    if (candidate.length >= 2 && !candidate.includes("COLOR") && !candidate.includes("BODY")) {
      model = candidate.split(/\s{2,}/)[0].trim();
    }
  }
  if (!model && /\bCR-?V\b/.test(upper)) model = "CR-V";
  if (!model && /\bRAV4\b/.test(upper)) model = "RAV4";

  // 5. Year Manufactured (4-digit year 1980–2029)
  let year: string | null = null;
  const yearLabelMatch = upper.match(/YEAR\s*(?:MFTD|MFD|MADE)?[^0-9]{0,20}((?:19|20)\d{2})/);
  if (yearLabelMatch) {
    year = yearLabelMatch[1];
  } else {
    const allYears = upper.match(/\b(19[89]\d|20[0-2]\d)\b/g);
    if (allYears && allYears.length > 0) year = allYears[0];
  }

  // 6. Body Type
  let bodyType: string | null = null;
  if (/ST\s*\/?\s*WAGON|STATION\s*WAGON|SUV/.test(upper)) bodyType = "SUV / Station Wagon";
  else if (/SALOON|SEDAN/.test(upper)) bodyType = "Saloon";
  else if (/PICKUP|PICK-UP|TRUCK/.test(upper)) bodyType = "Pickup / Truck";
  else if (/HATCHBACK/.test(upper)) bodyType = "Hatchback";
  else if (/MINIBUS|BUS/.test(upper)) bodyType = "Bus";
  else if (/COUPE/.test(upper)) bodyType = "Coupe";

  // 7. Classification (USE)
  let classification: string | null = null;
  if (/\bCOMMERCIAL\b/.test(upper)) classification = "COMMERCIAL";
  else if (/\bGOVERNMENT\b|\bGV\b/.test(upper)) classification = "GOVERNMENT";
  else if (/\bMOTORCYCLE\b|\bMOTOR\s*BIKE\b/.test(upper)) classification = "MOTORCYCLE";
  else if (/\bPRIVATE\b/.test(upper)) classification = "PRIVATE";

  // 8. Fuel Type
  let fuelType: string | null = null;
  if (/\bPETROL\b|\bGASOLINE\b/.test(upper)) fuelType = "PETROL";
  else if (/\bDIESEL\b/.test(upper)) fuelType = "DIESEL";
  else if (/\bHYBRID\b/.test(upper)) fuelType = "HYBRID";
  else if (/\bELECTRIC\b/.test(upper)) fuelType = "ELECTRIC";

  // 9. Cylinders & Engine CC
  let cylinders: string | null = null;
  const cylMatch = upper.match(/(?:NO\.?\s*OF\s*CYL\.?|CYLINDERS?)[^0-9]{0,15}(\d{1,2})\b/);
  if (cylMatch && Number(cylMatch[1]) >= 1 && Number(cylMatch[1]) <= 16) {
    cylinders = cylMatch[1];
  }

  let engineCC: string | null = null;
  const ccMatch = upper.match(/\bCC\b[^0-9]{0,15}(\d{3,4})\b/);
  if (ccMatch) engineCC = ccMatch[1];

  // 10. Weights
  let grossWeight: string | null = null;
  const grossMatch = upper.match(/GROSS\s*(?:VEH\.?\s*)?WT\.?[^0-9]{0,15}(\d{3,5})/);
  if (grossMatch) grossWeight = grossMatch[1];

  let netWeight: string | null = null;
  const netMatch = upper.match(/NET\s*(?:VEH\.?\s*)?WT\.?[^0-9]{0,15}(\d{3,5})/);
  if (netMatch) netWeight = netMatch[1];

  // 11. Ghana Phone Numbers (02x / 05x / +233)
  let phone: string | null = null;
  const phones = upper.match(/(?:\+?233|0)[235]\d[\s-]?\d{3}[\s-]?\d{4}/g);
  if (phones && phones.length > 0) {
    phone = phones.map((p) => p.replace(/[\s-]/g, "")).join(", ");
  }

  // 12. Owner Name (look for line after FULL NAME OF OWNER(S) / PARTICULARS OF REGISTERED OWNER)
  let ownerName: string | null = null;
  const ownerIdx = lines.findIndex(
    (l) => l.includes("FULL NAME OF OWNER") || l.includes("REGISTERED OWNER")
  );
  if (ownerIdx >= 0) {
    for (let i = ownerIdx + 1; i <= Math.min(ownerIdx + 3, lines.length - 1); i++) {
      const candidate = lines[i]
        .replace(/POSTAL\s*ADDRESS|RESIDENTIAL|LOCATION|ADDRESS|TEL\.?\s*NO\.?/g, "")
        .trim();
      if (candidate.length >= 4 && /^[A-Z\s,.-]+$/.test(candidate)) {
        ownerName = candidate;
        break;
      }
    }
  }

  const foundCount = [
    regNo, chassisNo, make, model, year, bodyType,
    classification, fuelType, cylinders, engineCC, phone, ownerName,
  ].filter(Boolean).length;

  let quality: "CLEAR" | "MODERATE" | "BLURRY" = "CLEAR";
  let warning: string | null = null;
  if (foundCount <= 2) {
    quality = "BLURRY";
    warning =
      "Low readability — if the photo is sideways, upside down, or blurry, tap Rotate or retake a closer, straight photo.";
  } else if (foundCount <= 5) {
    quality = "MODERATE";
    warning =
      "Some fields could not be read clearly. Please review and complete any missing fields.";
  }

  return {
    regNo,
    chassisNo,
    make,
    model,
    year,
    bodyType,
    color: null,
    classification,
    fuelType,
    engineNo: null,
    cylinders,
    engineCC,
    grossWeight,
    netWeight,
    customsNo: null,
    ownerName,
    phone,
    address: null,
    quality,
    warning,
    rawText: text,
  };
}

/**
 * Mobile-safe, low-memory image compressor that outputs a binary JPEG Blob (~150-350KB)
 * using createImageBitmap / URL.createObjectURL (avoids huge FileReader DataURL strings
 * that crash or stall mobile browsers on 12MP-48MP camera photos).
 * Falls back to the original File if the browser cannot decode it (e.g. HEIC),
 * letting the server's `sharp` pipeline handle it natively.
 */
export async function prepareCertificateBlob(
  file: File,
  rotationDeg: number = 0
): Promise<{ blob: Blob; filename: string; previewUrl: string; wasRotatedOnClient: boolean }> {
  const MAX_DIM = 1600;
  let objectUrl: string | null = null;

  try {
    let source: CanvasImageSource;
    let width: number;
    let height: number;
    let closeBitmap: (() => void) | null = null;

    if (typeof createImageBitmap === "function") {
      try {
        const bitmap = await createImageBitmap(file);
        source = bitmap;
        width = bitmap.width;
        height = bitmap.height;
        closeBitmap = () => bitmap.close();
      } catch {
        objectUrl = URL.createObjectURL(file);
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error("Could not decode image"));
          el.src = objectUrl!;
        });
        source = img;
        width = img.naturalWidth || img.width;
        height = img.naturalHeight || img.height;
      }
    } else {
      objectUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Could not decode image"));
        el.src = objectUrl!;
      });
      source = img;
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
    }

    if (width > MAX_DIM || height > MAX_DIM) {
      if (width > height) {
        height = Math.round((height * MAX_DIM) / width);
        width = MAX_DIM;
      } else {
        width = Math.round((width * MAX_DIM) / height);
        height = MAX_DIM;
      }
    }

    const rad = (rotationDeg * Math.PI) / 180;
    const swap = rotationDeg % 180 !== 0;
    const canvas = document.createElement("canvas");
    canvas.width = swap ? height : width;
    canvas.height = swap ? width : height;

    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");

    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(rad);
    ctx.drawImage(source, -width / 2, -height / 2, width, height);

    if (closeBitmap) closeBitmap();
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Blob export failed"))),
        "image/jpeg",
        0.86
      );
    });

    // Free canvas memory immediately on mobile
    canvas.width = 0;
    canvas.height = 0;

    return {
      blob,
      filename: "certificate.jpg",
      previewUrl: URL.createObjectURL(blob),
      wasRotatedOnClient: true,
    };
  } catch {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    // Fallback: send original file directly to server (sharp handles HEIC/EXIF/resizing)
    return {
      blob: file,
      filename: file.name || "certificate.jpg",
      previewUrl: URL.createObjectURL(file),
      wasRotatedOnClient: false,
    };
  }
}

/**
 * Preprocesses a photo on canvas: resizes, optionally rotates (0/90/180/270),
 * and optionally enhances grayscale contrast for better offline OCR accuracy.
 */
export function prepareCertificateImage(
  file: File,
  rotationDeg: number = 0,
  enhanceForOcr: boolean = false
): Promise<{ dataUrl: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file"));
      img.onload = () => {
        const MAX_DIM = 1800;
        let { width, height } = img;
        if (width > MAX_DIM || height > MAX_DIM) {
          if (width > height) {
            height = Math.round((height * MAX_DIM) / width);
            width = MAX_DIM;
          } else {
            width = Math.round((width * MAX_DIM) / height);
            height = MAX_DIM;
          }
        }

        const rad = (rotationDeg * Math.PI) / 180;
        const swap = rotationDeg % 180 !== 0;
        const canvas = document.createElement("canvas");
        canvas.width = swap ? height : width;
        canvas.height = swap ? width : height;

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas not supported"));
          return;
        }

        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(rad);
        ctx.drawImage(img, -width / 2, -height / 2, width, height);

        if (enhanceForOcr) {
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const d = imgData.data;
          const contrast = 1.35;
          const intercept = 128 * (1 - contrast);
          for (let i = 0; i < d.length; i += 4) {
            const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            const boosted = Math.max(0, Math.min(255, gray * contrast + intercept));
            d[i] = boosted;
            d[i + 1] = boosted;
            d[i + 2] = boosted;
          }
          ctx.putImageData(imgData, 0, 0);
        }

        // Keep base64 payload safely under ~750KB so mobile uploads are fast & never hit 413
        let quality = 0.88;
        let dataUrl = canvas.toDataURL("image/jpeg", quality);
        while (dataUrl.length > 750_000 && quality > 0.55) {
          quality = Number((quality - 0.08).toFixed(2));
          dataUrl = canvas.toDataURL("image/jpeg", quality);
        }

        resolve({
          dataUrl,
          mimeType: "image/jpeg",
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Runs 100% offline in-browser OCR using Tesseract.js (Option 4).
 */
export async function scanCertificateInBrowser(
  dataUrl: string,
  onProgress?: (pct: number) => void
): Promise<ParsedCertificateData> {
  const Tesseract = await import("tesseract.js");
  const result = await Tesseract.recognize(dataUrl, "eng", {
    logger: (m) => {
      if (m.status === "recognizing text" && typeof m.progress === "number" && onProgress) {
        onProgress(Math.round(m.progress * 100));
      }
    },
  });
  return parseDvlaCertificateText(result.data.text || "");
}
