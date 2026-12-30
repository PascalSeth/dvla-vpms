"use client";

import { useState } from "react";
import {
  DvlaCertificateExtraction,
  FieldVerificationStatus,
} from "@/lib/dvlaCertificateSchema";

interface Props {
  imageDataUrl: string;
  extraction: DvlaCertificateExtraction;
  onClose: () => void;
  onApply: (verified: DvlaCertificateExtraction) => void;
}

interface SectionConfig {
  key:
    | "vehicle_description"
    | "additional_vehicle_details"
    | "registered_owner_particulars"
    | "registration_certification"
    | "registered_owner_seller"
    | "new_owner_buyer"
    | "official_use_only";
  page: 2 | 3;
  title: string;
  fields: Array<{ key: string; label: string }>;
}

const CANONICAL_SECTIONS: SectionConfig[] = [
  {
    key: "vehicle_description",
    page: 2,
    title: "Vehicle Description",
    fields: [
      { key: "vehicle_registration_number", label: "VEHICLE REG. No." },
      { key: "chassis_number_or_vin", label: "CHASSIS NUMBER OR V.I.N." },
      { key: "make", label: "MAKE" },
      { key: "model_name_or_number", label: "MODEL NAME OR No." },
      { key: "body_type_or_style", label: "BODY TYPE / STYLE" },
      { key: "use", label: "USE / CLASSIFICATION" },
    ],
  },
  {
    key: "additional_vehicle_details",
    page: 2,
    title: "Vehicle Specs",
    fields: [
      { key: "year_manufactured", label: "YEAR MFTD" },
      { key: "fuel_type", label: "FUEL TYPE" },
      { key: "engine_capacity_cc", label: "CC" },
      { key: "number_of_cylinders", label: "NO. OF CYL." },
    ],
  },
  {
    key: "registered_owner_particulars",
    page: 2,
    title: "Registered Owner (Old / Current Owner)",
    fields: [
      { key: "full_name", label: "FULL NAME OF OWNER(S)" },
      { key: "telephone_number", label: "TEL. NO.(s)" },
      { key: "residential_location_address", label: "RESIDENTIAL / LOCATION ADDRESS" },
      { key: "postal_address", label: "POSTAL ADDRESS" },
    ],
  },
  {
    key: "registered_owner_seller",
    page: 3,
    title: "New Owner / Transferee (Seller Section)",
    fields: [
      { key: "name_of_buyer", label: "NAME OF BUYER" },
      { key: "residential_location_address", label: "RESIDENTIAL / LOCATION ADDRESS" },
      { key: "postal_address", label: "POSTAL ADDRESS" },
    ],
  },
  {
    key: "new_owner_buyer",
    page: 3,
    title: "New Owner / Transferee Phone",
    fields: [
      { key: "telephone_number", label: "BUYER TEL. No." },
    ],
  },
];

export function CertificateVerificationModal({
  imageDataUrl,
  extraction,
  onClose,
  onApply,
}: Props) {
  const [draft, setDraft] = useState<DvlaCertificateExtraction>(() =>
    JSON.parse(JSON.stringify(extraction))
  );
  const [selectedField, setSelectedField] = useState<string | null>(
    "vehicle_description.vehicle_registration_number"
  );
  const [viewRotation, setViewRotation] = useState<number>(0);
  const [showEmptyFields, setShowEmptyFields] = useState<boolean>(false);
  const [mobileTab, setMobileTab] = useState<"fields" | "photo">("fields");

  const selectedMeta = selectedField ? draft.field_confidence[selectedField] : null;
  const activeBbox = selectedMeta?.bbox || null;

  const updateFieldValue = (secKey: SectionConfig["key"], fieldKey: string, nextVal: string) => {
    const fullKey = `${secKey}.${fieldKey}`;
    setDraft((prev) => {
      const next = { ...prev, [secKey]: { ...(prev[secKey] as any), [fieldKey]: nextVal || null } };
      const existingMeta = prev.field_confidence[fullKey] || {
        confidence: 1,
        status: "confirmed" as FieldVerificationStatus,
        original_value: null,
      };
      next.field_confidence = {
        ...prev.field_confidence,
        [fullKey]: {
          ...existingMeta,
          status: nextVal.trim() ? "confirmed" : "missing",
        },
      };
      return next;
    });
  };

  const setFieldStatus = (fullKey: string, status: FieldVerificationStatus) => {
    setDraft((prev) => ({
      ...prev,
      field_confidence: {
        ...prev.field_confidence,
        [fullKey]: {
          ...(prev.field_confidence[fullKey] || { confidence: 0, status }),
          status,
        },
      },
    }));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-0 sm:p-5">
      <div className="bg-white rounded-none sm:rounded-2xl border-0 sm:border border-slate-200 shadow-2xl w-full max-w-6xl h-[100dvh] sm:h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-3 sm:px-4 bg-[#103014] text-white shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#81B71A] text-white">
                DVLA v{draft.template_version}
              </span>
              <span className="text-[10px] sm:text-[11px] text-emerald-200 font-mono">
                Pages: {draft.pages_detected.join(", ")}
              </span>
            </div>
            <h2 className="text-sm sm:text-base font-bold mt-0.5 truncate">
              Certificate Verification
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <label className="hidden sm:flex items-center gap-1.5 text-[11px] text-emerald-100 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showEmptyFields}
                onChange={(e) => setShowEmptyFields(e.target.checked)}
                className="rounded accent-[#81B71A]"
              />
              <span>Show blank fields</span>
            </label>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white text-sm font-bold flex items-center justify-center cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Mobile Tab Switcher (< lg) */}
        <div className="flex lg:hidden border-b border-slate-200 bg-slate-100 p-1.5 gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setMobileTab("fields")}
            className={`flex-1 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
              mobileTab === "fields"
                ? "bg-white text-[#103014] shadow-2xs border border-slate-200"
                : "text-slate-600"
            }`}
          >
            Extracted Fields
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("photo")}
            className={`flex-1 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
              mobileTab === "photo"
                ? "bg-white text-[#103014] shadow-2xs border border-slate-200"
                : "text-slate-600"
            }`}
          >
            Certificate Photo
          </button>
        </div>

        {/* Warnings */}
        {draft.warnings.length > 0 && (
          <div className="px-3.5 py-2 bg-amber-50 border-b border-amber-200 text-amber-900 text-[11px] sm:text-xs flex flex-wrap gap-1.5 shrink-0">
            <span className="font-bold">⚠️ Warnings:</span>
            {draft.warnings.map((w, i) => (
              <span key={i}>{w}</span>
            ))}
          </div>
        )}

        {/* Split Body: Left = Original Certificate, Right = Structured Fields */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 min-h-0 overflow-hidden">
          {/* Left Pane: Certificate Viewer + BBox Highlight */}
          <div className={`${mobileTab === "photo" ? "flex" : "hidden"} lg:flex bg-slate-900 flex-col min-h-0 lg:border-r border-slate-200`}>
            <div className="flex items-center justify-between px-3 py-2 bg-slate-800/80 text-slate-200 text-[11px] shrink-0">
              <span className="truncate">Original Certificate</span>
              <button
                type="button"
                onClick={() => setViewRotation((r) => (r + 90) % 360)}
                className="px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 text-white font-semibold cursor-pointer shrink-0"
              >
                ↻ Rotate ({viewRotation}°)
              </button>
            </div>
            <div className="flex-1 overflow-auto flex items-center justify-center p-3 sm:p-4">
              <div
                className="relative inline-block max-w-full transition-transform duration-200"
                style={{ transform: `rotate(${viewRotation}deg)` }}
              >
                <img
                  src={imageDataUrl}
                  alt="Scanned DVLA Certificate"
                  className="max-h-[68vh] w-auto object-contain rounded shadow-lg block"
                />
                {activeBbox && (
                  <div
                    className="absolute border-2 border-[#81B71A] bg-[#81B71A]/20 rounded-xs pointer-events-none transition-all duration-150 shadow-[0_0_0_2px_rgba(16,48,20,0.6)]"
                    style={{
                      left: `${activeBbox[0] / 10}%`,
                      top: `${activeBbox[1] / 10}%`,
                      width: `${Math.max(2, activeBbox[2] / 10)}%`,
                      height: `${Math.max(2, activeBbox[3] / 10)}%`,
                    }}
                  />
                )}
              </div>
            </div>
          </div>

          {/* Right Pane: Canonical Extracted Fields */}
          <div className={`${mobileTab === "fields" ? "block" : "hidden"} lg:block overflow-y-auto p-3 sm:p-4 space-y-4 bg-slate-50/50`}>
            {CANONICAL_SECTIONS.map((section) => {
              const secData = (draft[section.key] as Record<string, any>) || {};
              const visibleFields = section.fields.filter((f) => {
                if (showEmptyFields) return true;
                const v = secData[f.key];
                return v !== null && v !== undefined && String(v).trim() !== "";
              });

              if (visibleFields.length === 0) return null;

              return (
                <div
                  key={section.key}
                  className="bg-white rounded-xl border border-slate-200/90 overflow-hidden shadow-2xs"
                >
                  <div className="px-3.5 py-2 bg-slate-100/80 border-b border-slate-200 flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-800">{section.title}</h3>
                    <span className="text-[10px] font-mono text-slate-500">
                      {visibleFields.length} field{visibleFields.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {visibleFields.map((f) => {
                      const fullKey = `${section.key}.${f.key}`;
                      const val = secData[f.key] ?? "";
                      const meta = draft.field_confidence[fullKey];
                      const isSelected = selectedField === fullKey;
                      const isRejected = meta?.status === "rejected";
                      const isEdited =
                        meta?.original_value !== undefined &&
                        meta?.original_value !== null &&
                        String(val) !== String(meta.original_value);

                      return (
                        <div
                          key={fullKey}
                          onClick={() => setSelectedField(fullKey)}
                          className={`p-3 transition cursor-pointer ${
                            isSelected
                              ? "bg-emerald-50/60 ring-1 ring-inset ring-emerald-300"
                              : "hover:bg-slate-50"
                          } ${isRejected ? "opacity-50" : ""}`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                              {f.label}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {meta && (
                                <span
                                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                    meta.status === "rejected"
                                      ? "bg-rose-100 text-rose-700"
                                      : meta.status === "uncertain" || meta.confidence < 0.8
                                      ? "bg-amber-100 text-amber-800"
                                      : "bg-emerald-100 text-emerald-800"
                                  }`}
                                >
                                  {meta.status === "rejected"
                                    ? "Rejected"
                                    : `${Math.round(meta.confidence * 100)}%`}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setFieldStatus(fullKey, "confirmed");
                                }}
                                title="Confirm value"
                                className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 cursor-pointer"
                              >
                                ✓
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setFieldStatus(fullKey, isRejected ? "confirmed" : "rejected");
                                }}
                                title={isRejected ? "Restore field" : "Reject field"}
                                className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 cursor-pointer"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                          <input
                            type="text"
                            value={String(val)}
                            disabled={isRejected}
                            onChange={(e) =>
                              updateFieldValue(section.key, f.key, e.target.value)
                            }
                            placeholder="Blank"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:bg-slate-100"
                          />
                          {isEdited && (
                            <p className="text-[10px] text-slate-400 mt-1 font-mono">
                              Original OCR: <span className="line-through">{meta.original_value}</span>
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="px-3.5 py-3 sm:px-4 bg-white border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 shrink-0">
          <p className="hidden sm:block text-[11px] text-slate-500">
            Original OCR evidence is preserved. Rejected fields will not be applied to the booking form.
          </p>
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 sm:py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() =>
                onApply({
                  ...draft,
                  extraction_status: "verified",
                })
              }
              className="px-4 py-2.5 sm:py-2 rounded-lg bg-[#81B71A] hover:bg-[#72a316] text-white text-xs font-bold shadow-xs transition cursor-pointer"
            >
              Apply Fields
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
