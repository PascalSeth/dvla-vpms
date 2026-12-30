import { NextResponse } from "next/server";
import { validateDvlaExtraction } from "@/lib/dvlaCertificateSchema";

export const maxDuration = 60;

const CANONICAL_DVLA_PROMPT = `You are a high-precision OCR & document vision system for Ghana DVLA Vehicle Registration Certificates (Page 2 & Page 3).

DOCUMENT LAYOUT:
- Page 2: VEHICLE DESCRIPTION (top), ADDITIONAL VEHICLE DETAILS (middle), PARTICULARS OF REGISTERED OWNER(S) (bottom — usually the current or previous/old owner).
- Page 3: TO BE COMPLETED BY THE REGISTERED OWNER (SELLER) (contains "NAME OF BUYER" and buyer's address — the new owner/transferee) and TO BE COMPLETED BY THE BUYER (NEW OWNER) (contains buyer's telephone number).
- Photos may be rotated 90°/180°/270°, angled, or on green security paper with embossed DVLA stamps. Mentally rotate upright before reading.

CRITICAL ACCURACY RULES (READ VERY CAREFULLY):
1. VEHICLE REG. No. (e.g. "AT 5797-26", "GR 1234-25", "GX 4521-24"): Zoom in character by character! Carefully distinguish 7 vs 3, 5 vs 8, 6 vs 8, 9 vs 3, 0 vs O, 1 vs I. Double-check every single digit before outputting.
2. CHASSIS NUMBER OR V.I.N. (17 characters, no I/O/Q): Zoom in character by character! Carefully distinguish 5 vs 8, X vs 8, 6 vs 8, 5 vs S, 2 vs Z.
3. Preserve leading zeros on Ghana phone numbers (e.g. "0244546139", "0206477243").
4. Extract ONLY the fields needed below. Ignore unused fields (official use, certification, odometer, doors, seats, horse power, signatures, engine number, vehicle weights, customs declaration).
5. Never invent missing values — return null if blank or unreadable. Flag low-readability fields in "warnings".

Return ONLY a valid JSON object (no markdown fences, no commentary):
{
  "document_type": "ghana_dvla_vehicle_certificate",
  "template_version": "1.0",
  "pages_detected": [2],
  "extraction_status": "requires_review",
  "vehicle_description": {
    "vehicle_registration_number": string | null,
    "chassis_number_or_vin": string | null,
    "make": string | null,
    "model_name_or_number": string | null,
    "sub_model_number": null,
    "body_type_or_style": string | null,
    "colour": null,
    "use": string | null
  },
  "additional_vehicle_details": {
    "year_manufactured": string | null,
    "customs_declaration_number": null,
    "country_of_origin": null,
    "condition_status": null,
    "engine_number": null,
    "fuel_type": string | null,
    "number_of_cylinders": string | null,
    "engine_capacity_cc": string | null,
    "horse_power": null,
    "number_of_seats": null,
    "gross_weight_kg": null,
    "net_weight_kg": null,
    "permissible_loading_capacity_kg": null,
    "number_of_doors": null
  },
  "registered_owner_particulars": {
    "full_name": string | null,
    "postal_address": string | null,
    "residential_location_address": string | null,
    "telephone_number": string | null,
    "email_address": null
  },
  "registration_certification": {
    "date_issued": null,
    "place_of_issue": null,
    "authorising_officer": null
  },
  "registered_owner_seller": {
    "name_of_buyer": string | null,
    "postal_address": string | null,
    "residential_location_address": string | null,
    "email_address": null,
    "odometer_reading": null,
    "effective_date": null,
    "signature_of_owner": null
  },
  "new_owner_buyer": {
    "telephone_number": string | null,
    "effective_date": null,
    "signature_of_buyer": null,
    "recent_photograph_present": null
  },
  "official_use_only": {
    "vehicle_verification": null,
    "records_verification": null
  },
  "field_confidence": {
    "<section>.<field>": {
      "confidence": number,
      "status": "confirmed" | "uncertain" | "missing",
      "bbox": [x, y, width, height]
    }
  },
  "warnings": [string]
}

For "bbox", provide normalized coordinates [x, y, width, height] in 0..1000 relative to the image for each non-null field.`;

export async function POST(request: Request) {
  try {
    const deepseekKey =
      process.env.DEEPSEEK_API_KEY || process.env.NEXT_DEEPSEEKER_API_KEY;

    if (!deepseekKey) {
      return NextResponse.json(
        {
          error:
            "DeepSeek API key is missing. Add DEEPSEEK_API_KEY or NEXT_DEEPSEEKER_API_KEY to your .env file and restart the server.",
        },
        { status: 503 }
      );
    }

    const body = await request.json();
    const { imageBase64, mimeType, images } = body as {
      imageBase64?: string;
      mimeType?: string;
      images?: Array<{ imageBase64: string; mimeType?: string }>;
    };

    const imageList: Array<{ url: string }> = [];
    if (Array.isArray(images) && images.length > 0) {
      for (const img of images.slice(0, 2)) {
        if (!img?.imageBase64) continue;
        const m = img.mimeType || "image/jpeg";
        const u = img.imageBase64.startsWith("data:")
          ? img.imageBase64
          : `data:${m};base64,${img.imageBase64}`;
        imageList.push({ url: u });
      }
    } else if (imageBase64) {
      const m = mimeType || "image/jpeg";
      const u = imageBase64.startsWith("data:")
        ? imageBase64
        : `data:${m};base64,${imageBase64}`;
      imageList.push({ url: u });
    }

    if (imageList.length === 0) {
      return NextResponse.json(
        { error: "No certificate photograph provided for scanning." },
        { status: 400 }
      );
    }

    const baseUrl = (
      process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com"
    ).replace(/\/$/, "");
    const model = process.env.DEEPSEEK_MODEL || "deepseek-flash";

    const contentParts: any[] = [
      { type: "text", text: CANONICAL_DVLA_PROMPT },
      ...imageList.map((img) => ({
        type: "image_url",
        image_url: { url: img.url },
      })),
    ];

    const dsRes = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${deepseekKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        reasoning_effort: "low",
        max_tokens: 4096,
        messages: [{ role: "user", content: contentParts }],
      }),
    });

    if (!dsRes.ok) {
      const errText = await dsRes.text();
      console.error("DeepSeek Vision API error:", dsRes.status, errText);
      return NextResponse.json(
        {
          error: `DeepSeek Vision error (${dsRes.status}). Please verify your API key/balance or try again.`,
        },
        { status: 502 }
      );
    }

    const dsJson = await dsRes.json();
    const rawText = dsJson?.choices?.[0]?.message?.content || "";

    if (!rawText) {
      return NextResponse.json(
        { error: "DeepSeek returned an empty response. Please try a clearer photo." },
        { status: 422 }
      );
    }

    const cleaned = rawText
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();

    const parsedRaw = JSON.parse(cleaned);
    const validated = validateDvlaExtraction(parsedRaw);

    return NextResponse.json({
      success: true,
      engine: "DeepSeek Flash Vision",
      data: validated,
    });
  } catch (error) {
    console.error("DeepSeek Certificate OCR error:", error);
    return NextResponse.json(
      { error: "Failed to scan vehicle certificate with DeepSeek. Please try again." },
      { status: 500 }
    );
  }
}
