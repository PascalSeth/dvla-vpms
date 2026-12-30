"""
Self-Hosted DVLA Vehicle Certificate OCR Service (Option 3)
Runs 100% locally on your own server — no external APIs or per-scan costs.

Quick start:
  cd scripts/ocr-service
  pip install -r requirements.txt
  uvicorn server:app --host 0.0.0.0 --port 8001

Then add to your .env:
  OCR_SERVICE_URL=http://localhost:8001/scan
"""

import base64
import io
import easyocr
import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from PIL import Image, ImageOps

app = FastAPI(title="DVLA Self-Hosted Certificate OCR")

# Load English reader once at startup (CPU works out-of-the-box; set gpu=True if CUDA is available)
reader = easyocr.Reader(["en"], gpu=False)


class ScanRequest(BaseModel):
    imageBase64: str
    mimeType: str | None = "image/jpeg"


@app.get("/health")
def health():
    return {"status": "ok", "engine": "easyocr"}


@app.post("/scan")
def scan_certificate(req: ScanRequest):
    try:
        raw_b64 = req.imageBase64.split(",", 1)[1] if "," in req.imageBase64 else req.imageBase64
        img_bytes = base64.b64decode(raw_b64)
        img = Image.open(io.BytesIO(img_bytes))
        img = ImageOps.exif_transpose(img).convert("RGB")

        # Try original orientation first; if very few lines found, try 90° and 270°
        best_text = ""
        best_score = 0

        for angle in (0, 90, 270, 180):
            rotated = img.rotate(angle, expand=True) if angle else img
            results = reader.readtext(np.array(rotated), detail=1, paragraph=False)
            text = "\n".join([r[1] for r in results if r[2] >= 0.25])
            score = len(text)
            if score > best_score:
                best_score = score
                best_text = text
            # Stop early if we got a strong read on the first pass
            if score > 250 and ("VEHICLE" in text.upper() or "CHASSIS" in text.upper() or "OWNER" in text.upper()):
                break

        return {"success": True, "rawText": best_text, "engine": "easyocr"}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"OCR failed: {exc}")
