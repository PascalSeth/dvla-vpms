/**
 * Ghana DVLA Vehicle Registration Certificate (Form C — Page 2 & Page 3)
 * Canonical Extraction Schema & Strict Validator (Template v1.0)
 */

export type FieldVerificationStatus = "confirmed" | "uncertain" | "missing" | "rejected";

export interface FieldConfidenceMeta {
  confidence: number; // 0.0 - 1.0
  status: FieldVerificationStatus;
  /** Normalized bounding box [x, y, width, height] in 0..1000 image coordinates */
  bbox?: [number, number, number, number] | null;
  original_value?: string | null;
}

export interface VehicleDescriptionSection {
  vehicle_registration_number: string | null;
  chassis_number_or_vin: string | null;
  make: string | null;
  model_name_or_number: string | null;
  sub_model_number: string | null;
  body_type_or_style: string | null;
  colour: string | null;
  use: string | null;
}

export interface AdditionalVehicleDetailsSection {
  year_manufactured: string | null;
  customs_declaration_number: string | null;
  country_of_origin: string | null;
  condition_status: string | null;
  engine_number: string | null;
  fuel_type: string | null;
  number_of_cylinders: string | null;
  engine_capacity_cc: string | null;
  horse_power: string | null;
  number_of_seats: string | null;
  gross_weight_kg: string | null;
  net_weight_kg: string | null;
  permissible_loading_capacity_kg: string | null;
  number_of_doors: string | null;
}

export interface RegisteredOwnerParticularsSection {
  full_name: string | null;
  postal_address: string | null;
  residential_location_address: string | null;
  telephone_number: string | null;
  email_address: string | null;
}

export interface RegistrationCertificationSection {
  date_issued: string | null;
  place_of_issue: string | null;
  authorising_officer: string | null;
}

export interface RegisteredOwnerSellerSection {
  /** Preserves original printed label "NAME OF BUYER" in the seller section */
  name_of_buyer: string | null;
  postal_address: string | null;
  residential_location_address: string | null;
  email_address: string | null;
  odometer_reading: string | null;
  effective_date: string | null;
  signature_of_owner: string | null;
}

export interface NewOwnerBuyerSection {
  telephone_number: string | null;
  effective_date: string | null;
  signature_of_buyer: string | null;
  recent_photograph_present: boolean | null;
}

export interface OfficialUseOnlySection {
  vehicle_verification: string | null;
  records_verification: string | null;
}

export interface DvlaCertificateExtraction {
  document_type: "ghana_dvla_vehicle_certificate";
  template_version: "1.0";
  pages_detected: number[];
  extraction_status: "verified" | "requires_review" | "failed";
  vehicle_description: VehicleDescriptionSection;
  additional_vehicle_details: AdditionalVehicleDetailsSection;
  registered_owner_particulars: RegisteredOwnerParticularsSection;
  registration_certification: RegistrationCertificationSection;
  registered_owner_seller: RegisteredOwnerSellerSection;
  new_owner_buyer: NewOwnerBuyerSection;
  official_use_only: OfficialUseOnlySection;
  field_confidence: Record<string, FieldConfidenceMeta>;
  warnings: string[];
}

function cleanStr(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || s.toUpperCase() === "NULL" || s.toUpperCase() === "N/A") return null;
  return s;
}

function cleanBool(val: unknown): boolean | null {
  if (typeof val === "boolean") return val;
  if (typeof val === "string") {
    const u = val.trim().toUpperCase();
    if (u === "TRUE" || u === "YES") return true;
    if (u === "FALSE" || u === "NO") return false;
  }
  return null;
}

function normalizeBbox(raw: unknown): [number, number, number, number] | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const nums = raw.map((n) => Number(n));
  if (nums.some((n) => Number.isNaN(n))) return null;
  return [
    Math.max(0, Math.min(1000, nums[0])),
    Math.max(0, Math.min(1000, nums[1])),
    Math.max(0, Math.min(1000, nums[2])),
    Math.max(0, Math.min(1000, nums[3])),
  ];
}

/**
 * Strictly validates and normalizes raw DeepSeek JSON output into the canonical
 * Ghana DVLA Vehicle Certificate v1.0 schema.
 */
export function validateDvlaExtraction(raw: any): DvlaCertificateExtraction {
  const vd = raw?.vehicle_description || {};
  const avd = raw?.additional_vehicle_details || {};
  const rop = raw?.registered_owner_particulars || {};
  const rc = raw?.registration_certification || {};
  const ros = raw?.registered_owner_seller || {};
  const nob = raw?.new_owner_buyer || {};
  const ouo = raw?.official_use_only || {};

  const pagesRaw = Array.isArray(raw?.pages_detected) ? raw.pages_detected : [2];
  const pages_detected = Array.from(
    new Set(
      pagesRaw
        .map((p: any) => Number(p))
        .filter((p: number) => p === 2 || p === 3)
    )
  ).sort((a: any, b: any) => a - b) as number[];

  const result: DvlaCertificateExtraction = {
    document_type: "ghana_dvla_vehicle_certificate",
    template_version: "1.0",
    pages_detected: pages_detected.length > 0 ? pages_detected : [2],
    extraction_status:
      raw?.extraction_status === "verified" || raw?.extraction_status === "failed"
        ? raw.extraction_status
        : "requires_review",
    vehicle_description: {
      vehicle_registration_number: cleanStr(vd.vehicle_registration_number),
      chassis_number_or_vin: cleanStr(vd.chassis_number_or_vin),
      make: cleanStr(vd.make),
      model_name_or_number: cleanStr(vd.model_name_or_number),
      sub_model_number: cleanStr(vd.sub_model_number),
      body_type_or_style: cleanStr(vd.body_type_or_style),
      colour: cleanStr(vd.colour),
      use: cleanStr(vd.use),
    },
    additional_vehicle_details: {
      year_manufactured: cleanStr(avd.year_manufactured),
      customs_declaration_number: cleanStr(avd.customs_declaration_number),
      country_of_origin: cleanStr(avd.country_of_origin),
      condition_status: cleanStr(avd.condition_status),
      engine_number: cleanStr(avd.engine_number),
      fuel_type: cleanStr(avd.fuel_type),
      number_of_cylinders: cleanStr(avd.number_of_cylinders),
      engine_capacity_cc: cleanStr(avd.engine_capacity_cc),
      horse_power: cleanStr(avd.horse_power),
      number_of_seats: cleanStr(avd.number_of_seats),
      gross_weight_kg: cleanStr(avd.gross_weight_kg),
      net_weight_kg: cleanStr(avd.net_weight_kg),
      permissible_loading_capacity_kg: cleanStr(avd.permissible_loading_capacity_kg),
      number_of_doors: cleanStr(avd.number_of_doors),
    },
    registered_owner_particulars: {
      full_name: cleanStr(rop.full_name),
      postal_address: cleanStr(rop.postal_address),
      residential_location_address: cleanStr(rop.residential_location_address),
      telephone_number: cleanStr(rop.telephone_number),
      email_address: cleanStr(rop.email_address),
    },
    registration_certification: {
      date_issued: cleanStr(rc.date_issued),
      place_of_issue: cleanStr(rc.place_of_issue),
      authorising_officer: cleanStr(rc.authorising_officer),
    },
    registered_owner_seller: {
      name_of_buyer: cleanStr(ros.name_of_buyer),
      postal_address: cleanStr(ros.postal_address),
      residential_location_address: cleanStr(ros.residential_location_address),
      email_address: cleanStr(ros.email_address),
      odometer_reading: cleanStr(ros.odometer_reading),
      effective_date: cleanStr(ros.effective_date),
      signature_of_owner: cleanStr(ros.signature_of_owner),
    },
    new_owner_buyer: {
      telephone_number: cleanStr(nob.telephone_number),
      effective_date: cleanStr(nob.effective_date),
      signature_of_buyer: cleanStr(nob.signature_of_buyer),
      recent_photograph_present: cleanBool(nob.recent_photograph_present),
    },
    official_use_only: {
      vehicle_verification: cleanStr(ouo.vehicle_verification),
      records_verification: cleanStr(ouo.records_verification),
    },
    field_confidence: {},
    warnings: Array.isArray(raw?.warnings)
      ? raw.warnings.map((w: any) => String(w)).filter(Boolean)
      : [],
  };

  // Normalize field_confidence entries and preserve original_value evidence
  const rawConf = raw?.field_confidence && typeof raw.field_confidence === "object" ? raw.field_confidence : {};
  const sections: Record<string, Record<string, any>> = {
    vehicle_description: result.vehicle_description,
    additional_vehicle_details: result.additional_vehicle_details,
    registered_owner_particulars: result.registered_owner_particulars,
    registration_certification: result.registration_certification,
    registered_owner_seller: result.registered_owner_seller,
    new_owner_buyer: result.new_owner_buyer,
    official_use_only: result.official_use_only,
  };

  for (const [secKey, secObj] of Object.entries(sections)) {
    for (const [fieldKey, val] of Object.entries(secObj)) {
      const fullKey = `${secKey}.${fieldKey}`;
      const meta = rawConf[fullKey] || rawConf[fieldKey];
      const hasVal = val !== null && val !== undefined && val !== "";
      const confNum =
        meta && typeof meta.confidence === "number"
          ? Math.max(0, Math.min(1, meta.confidence))
          : hasVal
          ? 0.85
          : 0;

      let status: FieldVerificationStatus = hasVal
        ? confNum >= 0.8
          ? "confirmed"
          : "uncertain"
        : "missing";

      if (meta?.status && ["confirmed", "uncertain", "missing", "rejected"].includes(meta.status)) {
        status = meta.status;
      }

      result.field_confidence[fullKey] = {
        confidence: confNum,
        status,
        bbox: normalizeBbox(meta?.bbox),
        original_value: hasVal ? String(val) : null,
      };
    }
  }

  return result;
}
