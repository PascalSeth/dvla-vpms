import { NextResponse } from "next/server";
import sharp from "sharp";
import { validateDvlaExtraction } from "@/lib/dvlaCertificateSchema";

export const maxDuration = 60;

const COMPACT_DVLA_PROMPT = `You are a high-precision OCR extractor for Ghana DVLA Vehicle Registration Certificates (Page 2 & Page 3).

RULES:
1. First determine "rotation_needed": how many degrees CLOCKWISE (0, 90, 180, or 270) the image must be rotated so the printed text "VEHICLE DESCRIPTION" reads upright left-to-right.
   - If text reads top-to-bottom on the right (rotated 90° clockwise), rotation_needed = 270.
   - If text is upside down, rotation_needed = 180.
   - If text reads bottom-to-top on the left (rotated 90° counter-clockwise), rotation_needed = 90.
   - If already upright left-to-right, rotation_needed = 0.
2. Read "VEHICLE REG. No." (e.g. "AT 5797-26") and "CHASSIS NUMBER OR V.I.N." (17 chars, no I/O/Q) carefully character by character. Distinguish 7 vs 3, 9 vs 5, 5 vs 8, 6 vs 8, 0 vs O, 1 vs I.
3. Preserve leading zeros on Ghana phone numbers (e.g. "0244546139").
4. Page 2 "PARTICULARS OF REGISTERED OWNER(S)" -> registeredOwnerName, registeredOwnerPhone, registeredOwnerAddress.
5. Page 3 "TO BE COMPLETED BY THE REGISTERED OWNER (SELLER)" ("NAME OF BUYER") & Buyer Tel -> buyerName, buyerPhone, buyerAddress.
6. STRICT ANTI-HALLUCINATION: Return null for any blank, tiny, or blurry field you cannot clearly read. NEVER guess or invent a vehicle make/model/VIN (like Nissan/Toyota) if unreadable — return null and add a warning telling the officer to take a closer photo. Ignore engine number, weights, customs declaration, doors, seats, HP, certification, and official use.

Return ONLY valid JSON with these exact keys:
{
  "rotation_needed": 0 | 90 | 180 | 270,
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
    throw new Error(`DeepSeek API error (${dsRes.status}): ${errText.slice(0, 200)}`);
  }

  const dsJson = await dsRes.json();
  const rawText = dsJson?.choices?.[0]?.message?.content || "";
  if (!rawText) {
    throw new Error("DeepSeek returned an empty response. Please try a clearer photo.");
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
            "DeepSeek API key is missing. Add NEXT_DEEPSEEKER_API_KEY to your .env file and restart the server.",
        },
        { status: 503 }
      );
    }

    const body = await request.json();
    const { imageBase64 } = body as { imageBase64?: string };

    if (!imageBase64) {
      return NextResponse.json(
        { error: "No certificate photograph provided for scanning." },
        { status: 400 }
      );
    }

    const cleanB64 = imageBase64.includes(",")
      ? imageBase64.split(",")[1]
      : imageBase64;
    const rawBuffer = Buffer.from(cleanB64, "base64");

    // Step 1: Apply EXIF auto-orient, resize to 1800px, and lightly sharpen for crisp digits
    const preparedBuffer = await sharp(rawBuffer)
      .rotate()
      .resize(1800, 1800, { fit: "inside", withoutEnlargement: true })
      .sharpen()
      .jpeg({ quality: 90 })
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
    const rot = Number(result.rotation_needed) || 0;
    if (rot === 90 || rot === 180 || rot === 270) {
      const makeRotated = (deg: number) =>
        sharp(rawBuffer)
          .rotate()
          .rotate(deg)
          .resize(2000, 2000, { fit: "inside", withoutEnlargement: true })
          .sharpen()
          .jpeg({ quality: 90 })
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
    const uprightImageDataUrl = `data:image/jpeg;base64,${finalBuffer.toString("base64")}`;

    return NextResponse.json({
      success: true,
      engine: "DeepSeek Flash Vision",
      data: validated,
      uprightImageDataUrl,
      autoRotatedDeg: appliedRot,
    });
  } catch (error: any) {
    console.error("DeepSeek Certificate OCR error:", error);
    return NextResponse.json(
      {
        error:
          error?.message ||
          "Failed to scan vehicle certificate with DeepSeek. Please try again.",
      },
      { status: 500 }
    );
  }
}
