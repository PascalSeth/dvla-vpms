import { NextResponse } from "next/server";
import sharp from "sharp";
import { validateDvlaExtraction } from "@/lib/dvlaCertificateSchema";

export const maxDuration = 60;

const COMPACT_DVLA_PROMPT = `You are a high-precision OCR extractor for Ghana DVLA Vehicle Registration Certificates (Page 2 & Page 3).

CRITICAL — OVERPRINTED / EMBEDDED TEXT ON DVLA FORMS:
This certificate has TWO distinct text layers:
  (A) Pre-printed template labels (smaller, thinner, lighter printed box headers like "FULL NAME OF OWNER(S)", "POSTAL ADDRESS:", "RESIDENTIAL/LOCATION ADDRESS:", "TEL. NO.(s):", "E-MAIL ADDRESS:", "VEHICLE REG. No.", "FUEL TYPE", "NO. OF CYL.", "CC").
  (B) Overprinted data values (darker black computer-printed text filled by DVLA).
On real DVLA certificates, the darker overprinted data (B) is frequently SHIFTED by a few millimeters so words are physically embedded/overlapping directly on top of the lighter pre-printed labels (A), or shifted into a neighboring box!
You MUST:
- Visually separate the darker overprinted value characters from any overlapping lighter pre-printed label characters underneath them. NEVER blend letters from a background label (like "POSTAL ADDRESS", "TEL NO", "E-MAIL") into an overprinted value (for example, an owner's first name printed directly on top of "POSTAL ADDRESS:").
- Match shifted values to the correct field using BOTH section proximity AND data type:
  • Ghana plate format (e.g. "AT 5797-26", "GR 1234-25", "GX 4521-24") -> regNo
  • 17-char alphanumeric VIN (no I/O/Q) -> chassisNo
  • Vehicle brand (Honda, Toyota, Hyundai, etc.) -> make; model (CR-V, Corolla, Hilux, etc.) -> model
  • 4-digit year (1980-2029) -> year
  • Body style (ST/WAGON, SALOON, SUV, PICKUP, HATCHBACK, BUS) -> bodyType
  • Vehicle use (Private, Commercial, Government, Motorcycle) -> use
  • Fuel (Petrol, Diesel, Hybrid, Electric) -> fuelType
  • Single/two-digit cylinder count (2-12) near NO. OF CYL. -> cylinders
  • Engine capacity in CC (e.g. 1200, 1500, 1800, 2000, 2500, 3000) near CC -> engineCC
  • Full legal name(s) inside "PARTICULARS OF REGISTERED OWNER(S)" (even if shifted down onto the "POSTAL ADDRESS:" line!) -> registeredOwnerName
  • 10-digit Ghana phone numbers starting with 02/03/05 (even if shifted down near "E-MAIL ADDRESS:") -> registeredOwnerPhone
  • Street/postal address (NOT an email, NOT the owner's name, NOT phone numbers) -> registeredOwnerAddress

RULES:
1. First identify "top_edge": which edge of the image is the TOP of the certificate ("VEHICLE DESCRIPTION" header) closest to?
   - "TOP" = already upright (normal reading left-to-right)
   - "RIGHT" = rotated sideways with "VEHICLE DESCRIPTION" along the right side
   - "BOTTOM" = upside down with "VEHICLE DESCRIPTION" at the bottom
   - "LEFT" = rotated sideways with "VEHICLE DESCRIPTION" along the left side
2. Read "VEHICLE REG. No." and "CHASSIS NUMBER OR V.I.N." carefully character by character. Distinguish 7 vs 3, 9 vs 5, 5 vs 8, 6 vs 8, 0 vs O, 1 vs I.
3. Preserve leading zeros on Ghana phone numbers (e.g. "0244546139").
4. Page 2 "PARTICULARS OF REGISTERED OWNER(S)" -> registeredOwnerName, registeredOwnerPhone, registeredOwnerAddress.
5. Page 3 "TO BE COMPLETED BY THE REGISTERED OWNER (SELLER)" ("NAME OF BUYER") & Buyer Tel -> buyerName, buyerPhone, buyerAddress.
6. STRICT ANTI-HALLUCINATION: Return null for any blank, tiny, or blurry field you cannot clearly read. NEVER guess or invent a vehicle make/model/VIN if unreadable — return null and add a warning telling the officer to take a closer photo. Ignore engine number, weights, customs declaration, doors, seats, HP, certification, and official use.

Return ONLY valid JSON with these exact keys:
{
  "top_edge": "TOP" | "RIGHT" | "BOTTOM" | "LEFT",
  "pages_detected": [2],
  "regNo": string | null,
  "chassisNo": string | null,
  "make": string | null,
  "model": string | null,
  "year": string | null,
  "bodyType": string | null,
  "use": string | null,
  "fuelType": string | null,
  "cylinders": string | null,
  "engineCC": string | null,
  "registeredOwnerName": string | null,
  "registeredOwnerPhone": string | null,
  "registeredOwnerAddress": string | null,
  "buyerName": string | null,
  "buyerPhone": string | null,
  "buyerAddress": string | null,
  "warnings": string[]
}`;

interface CompactOcrResult {
  top_edge?: "TOP" | "RIGHT" | "BOTTOM" | "LEFT" | string;
  rotation_needed?: number;
  pages_detected?: number[];
  regNo?: string | null;
  chassisNo?: string | null;
  make?: string | null;
  model?: string | null;
  year?: string | null;
  bodyType?: string | null;
  use?: string | null;
  fuelType?: string | null;
  cylinders?: string | null;
  engineCC?: string | null;
  registeredOwnerName?: string | null;
  registeredOwnerPhone?: string | null;
  registeredOwnerAddress?: string | null;
  buyerName?: string | null;
  buyerPhone?: string | null;
  buyerAddress?: string | null;
  warnings?: string[];
}

async function callDeepSeekVision(
  apiKey: string,
  baseUrl: string,
  model: string,
  jpegBuffer: Buffer
): Promise<CompactOcrResult> {
  const dataUrl = `data:image/jpeg;base64,${jpegBuffer.toString("base64")}`;

  const dsRes = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      thinking: { type: "disabled" },
      response_format: { type: "json_object" },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: COMPACT_DVLA_PROMPT },
            { type: "image_url", image_url: { url: dataUrl } },
          ],
        },
      ],
    }),
  });

  if (!dsRes.ok) {
    const errText = await dsRes.text();
    console.error("Certificate OCR upstream error:", dsRes.status, errText);
    throw new Error(`Document scanner service error (${dsRes.status}). Please try again.`);
  }

  const dsJson = await dsRes.json();
  const rawText = dsJson?.choices?.[0]?.message?.content || "";
  if (!rawText) {
    throw new Error("Could not read text from the photo. Please try a clearer image.");
  }

  const cleaned = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  return JSON.parse(cleaned) as CompactOcrResult;
}

function countExtractedFields(c: CompactOcrResult): number {
  return [
    c.regNo, c.chassisNo, c.make, c.model, c.year, c.bodyType, c.use,
    c.fuelType, c.cylinders, c.engineCC, c.registeredOwnerName,
    c.registeredOwnerPhone, c.buyerName, c.buyerPhone,
  ].filter((v) => v !== null && v !== undefined && String(v).trim() !== "").length;
}

function mapCompactToCanonical(c: CompactOcrResult) {
  const hasBuyer = Boolean(c.buyerName || c.buyerPhone || c.buyerAddress);
  const pages = Array.isArray(c.pages_detected) && c.pages_detected.length > 0
    ? c.pages_detected
    : hasBuyer
    ? [2, 3]
    : [2];

  return validateDvlaExtraction({
    document_type: "ghana_dvla_vehicle_certificate",
    template_version: "1.0",
    pages_detected: pages,
    extraction_status: "requires_review",
    vehicle_description: {
      vehicle_registration_number: c.regNo ?? null,
      chassis_number_or_vin: c.chassisNo ?? null,
      make: c.make ?? null,
      model_name_or_number: c.model ?? null,
      sub_model_number: null,
      body_type_or_style: c.bodyType ?? null,
      colour: null,
      use: c.use ?? null,
    },
    additional_vehicle_details: {
      year_manufactured: c.year ?? null,
      customs_declaration_number: null,
      country_of_origin: null,
      condition_status: null,
      engine_number: null,
      fuel_type: c.fuelType ?? null,
      number_of_cylinders: c.cylinders ?? null,
      engine_capacity_cc: c.engineCC ?? null,
      horse_power: null,
      number_of_seats: null,
      gross_weight_kg: null,
      net_weight_kg: null,
      permissible_loading_capacity_kg: null,
      number_of_doors: null,
    },
    registered_owner_particulars: {
      full_name: c.registeredOwnerName ?? null,
      postal_address: null,
      residential_location_address: c.registeredOwnerAddress ?? null,
      telephone_number: c.registeredOwnerPhone ?? null,
      email_address: null,
    },
    registration_certification: {
      date_issued: null,
      place_of_issue: null,
      authorising_officer: null,
    },
    registered_owner_seller: {
      name_of_buyer: c.buyerName ?? null,
      postal_address: null,
      residential_location_address: c.buyerAddress ?? null,
      email_address: null,
      odometer_reading: null,
      effective_date: null,
      signature_of_owner: null,
    },
    new_owner_buyer: {
      telephone_number: c.buyerPhone ?? null,
      effective_date: null,
      signature_of_buyer: null,
      recent_photograph_present: null,
    },
    official_use_only: {
      vehicle_verification: null,
      records_verification: null,
    },
    warnings: Array.isArray(c.warnings) ? c.warnings : [],
  });
}

export async function POST(request: Request) {
  try {
    const deepseekKey =
      process.env.DEEPSEEK_API_KEY || process.env.NEXT_DEEPSEEKER_API_KEY;

    if (!deepseekKey) {
      return NextResponse.json(
        {
          error:
            "Document scanner service is not configured. Please contact your system administrator.",
        },
        { status: 503 }
      );
    }

    let rawBuffer: Buffer | null = null;
    let manualRotation = 0;

    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      const rotField = formData.get("rotationDeg");
      if (rotField) manualRotation = Number(rotField) || 0;

      if (file && typeof (file as Blob).arrayBuffer === "function") {
        const ab = await (file as Blob).arrayBuffer();
        rawBuffer = Buffer.from(ab);
      }
    } else {
      const body = await request.json();
      const { imageBase64, rotationDeg } = body as {
        imageBase64?: string;
        rotationDeg?: number;
      };
      if (rotationDeg) manualRotation = Number(rotationDeg) || 0;
      if (imageBase64) {
        const cleanB64 = imageBase64.includes(",")
          ? imageBase64.split(",")[1]
          : imageBase64;
        rawBuffer = Buffer.from(cleanB64, "base64");
      }
    }

    if (!rawBuffer || rawBuffer.length === 0) {
      return NextResponse.json(
        { error: "No certificate photograph provided for scanning." },
        { status: 400 }
      );
    }

    // Step 1: Apply EXIF auto-orient (+ any manual rotation), resize to 1800px, and sharpen
    const basePipeline = () => {
      let s = sharp(rawBuffer!).rotate();
      if (manualRotation % 360 !== 0) s = s.rotate(manualRotation % 360);
      return s;
    };

    const preparedBuffer = await basePipeline()
      .resize(1800, 1800, { fit: "inside", withoutEnlargement: true })
      .sharpen()
      .jpeg({ quality: 88 })
      .toBuffer();

    const baseUrl = (
      process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com"
    ).replace(/\/$/, "");
    const model = process.env.DEEPSEEK_MODEL || "deepseek-flash";

    // Pass 1: Fast extraction + orientation detection (thinking disabled -> ~2-3s)
    let result = await callDeepSeekVision(deepseekKey, baseUrl, model, preparedBuffer);
    let finalBuffer = preparedBuffer;
    let appliedRot = 0;

    // Step 2: If certificate was sideways (90/270) or upside down (180), rotate upright and re-read for exact character accuracy!
    // Map visual top_edge ("TOP" | "RIGHT" | "BOTTOM" | "LEFT") to exact clockwise rotation degrees
    const topEdge = String(result.top_edge || "").toUpperCase();
    const rot =
      topEdge === "RIGHT"
        ? 270
        : topEdge === "LEFT"
        ? 90
        : topEdge === "BOTTOM"
        ? 180
        : Number(result.rotation_needed) || 0;
    if (rot === 90 || rot === 180 || rot === 270) {
      const makeRotated = (deg: number) =>
        basePipeline()
          .rotate(deg)
          .resize(1800, 1800, { fit: "inside", withoutEnlargement: true })
          .sharpen()
          .jpeg({ quality: 88 })
          .toBuffer();

      const uprightBuffer = await makeRotated(rot);
      const uprightResult = await callDeepSeekVision(
        deepseekKey,
        baseUrl,
        model,
        uprightBuffer
      );

      // If Pass 2 read fewer fields than expected (e.g. rotated 90° instead of 270°), try the opposite 180° orientation
      if (countExtractedFields(uprightResult) < 3 && (rot === 90 || rot === 270)) {
        const altRot = (rot + 180) % 360;
        const altBuffer = await makeRotated(altRot);
        const altResult = await callDeepSeekVision(deepseekKey, baseUrl, model, altBuffer);
        if (countExtractedFields(altResult) > countExtractedFields(uprightResult)) {
          result = altResult;
          finalBuffer = altBuffer;
          appliedRot = altRot;
        } else {
          result = uprightResult;
          finalBuffer = uprightBuffer;
          appliedRot = rot;
        }
      } else {
        result = uprightResult;
        finalBuffer = uprightBuffer;
        appliedRot = rot;
      }
    }

    const validated = mapCompactToCanonical(result);
    // Keep preview returned to mobile light (~90KB) for fast rendering over mobile data
    const previewBuffer = await sharp(finalBuffer)
      .resize(1200, 1200, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();
    const uprightImageDataUrl = `data:image/jpeg;base64,${previewBuffer.toString("base64")}`;

    return NextResponse.json({
      success: true,
      engine: "Certificate Scanner",
      data: validated,
      uprightImageDataUrl,
      autoRotatedDeg: appliedRot,
    });
  } catch (error: any) {
    console.error("Certificate OCR error:", error);
    return NextResponse.json(
      {
        error:
          error?.message ||
          "Failed to scan vehicle certificate. Please try again.",
      },
      { status: 500 }
    );
  }
}
