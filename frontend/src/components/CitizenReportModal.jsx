import React, { useState } from "react";

const API_BASE = process.env.REACT_APP_API_BASE_URL || "http://localhost:8000/api/v1";

export default function CitizenReportModal({ isOpen, onClose, onReportSubmitted, t = {} }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [locationName, setLocationName] = useState("Rangpo - NH10 Corridor, East Sikkim");
  const [latitude, setLatitude] = useState("27.1774");
  const [longitude, setLongitude] = useState("88.5335");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  if (!isOpen) return null;

  const handleFileChange = (e) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    setFile(selected);
    setPreview(URL.createObjectURL(selected));
    setResult(null);
    setError(null);
  };

  const handleUseCurrentGPS = () => {
    if (!navigator.geolocation) {
      setError("Geolocation is not supported by this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(4));
        setLongitude(pos.coords.longitude.toFixed(4));
        setLocationName("Live Field GPS Location");
      },
      () => setError("GPS permission denied—using Sikkim corridor coordinates.")
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!file) {
      setError("Please select or capture a field photo first.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      // 1. Run YOLOv8 image screening
      const verifyForm = new FormData();
      verifyForm.append("file", file);

      const verifyRes = await fetch(`${API_BASE}/hazards/verify-image`, {
        method: "POST",
        body: verifyForm,
      });

      if (!verifyRes.ok) {
        const errData = await verifyRes.json().catch(() => ({}));
        throw new Error(errData.detail || `YOLOv8 screening error (${verifyRes.status})`);
      }

      const verifyData = await verifyRes.json();

      // 2. Persist report + photo to PostgreSQL/PostGIS via POST /hazard-reports
      const detectedClass = (verifyData.hazard_class || "landslide").toLowerCase();
      const hazardType =
        detectedClass.includes("block") || detectedClass.includes("debris")
          ? "road_blockage"
          : detectedClass.includes("crack")
          ? "crack"
          : "landslide";

      const combinedNotes = [
        locationName ? `[${locationName}]` : "",
        notes.trim() || "Citizen mobile field hazard report",
        verifyData.hazard_detected
          ? `(AI Verified: ${verifyData.hazard_class || "landslide"} @ ${(
              (verifyData.confidence || 0) * 100
            ).toFixed(0)}%)`
          : "(AI Screened: Low visual obstruction)",
      ]
        .filter(Boolean)
        .join(" ");

      const persistForm = new FormData();
      persistForm.append("hazardType", hazardType);
      persistForm.append("latitude", String(parseFloat(latitude) || 27.1774));
      persistForm.append("longitude", String(parseFloat(longitude) || 88.5335));
      persistForm.append("notes", combinedNotes);
      persistForm.append("capturedAt", new Date().toISOString());
      persistForm.append("photo", file);

      const persistRes = await fetch(`${API_BASE}/hazard-reports`, {
        method: "POST",
        body: persistForm,
      });

      if (!persistRes.ok) {
        const errData = await persistRes.json().catch(() => ({}));
        throw new Error(errData.detail || `Database save error (${persistRes.status})`);
      }

      const savedReport = await persistRes.json();
      setResult(verifyData);

      if (onReportSubmitted) {
        onReportSubmitted({
          apiResponse: verifyData,
          savedReport,
          formValues: { locationName, latitude, longitude, notes },
        });
      }
    } catch (err) {
      setError(err.message || "Failed to verify and save field report.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={styles.overlay}>
      <div style={styles.modal}>
        <div style={styles.header}>
          <h3 style={{ margin: 0, color: "#f8fafc" }}>
            {t.modalTitle || "📸 One-Tap Citizen Hazard Report"}
          </h3>
          <button onClick={onClose} style={styles.closeBtn}>✕</button>
        </div>

        <form onSubmit={handleSubmit} style={styles.form}>
          <label style={styles.uploadBox}>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              style={{ display: "none" }}
            />
            {preview ? (
              <img src={preview} alt="Hazard preview" style={styles.previewImg} />
            ) : (
              <div style={{ textAlign: "center", color: "#94a3b8" }}>
                <div style={{ fontSize: "28px", marginBottom: "6px" }}>📷</div>
                <strong>{t.modalUploadPrompt || "Tap to Snap or Upload Road Photo"}</strong>
                <div style={{ fontSize: "12px", marginTop: "4px" }}>
                  Screened instantly by YOLOv8 (cracks, mudslides, blocked roads)
                </div>
              </div>
            )}
          </label>

          <div style={styles.row}>
            <input
              type="text"
              value={locationName}
              onChange={(e) => setLocationName(e.target.value)}
              placeholder="Corridor / Village Name"
              style={styles.input}
            />
            <button type="button" onClick={handleUseCurrentGPS} style={styles.gpsBtn}>
              📍 Auto GPS
            </button>
          </div>

          <div style={styles.row}>
            <input
              type="text"
              value={latitude}
              onChange={(e) => setLatitude(e.target.value)}
              placeholder="Latitude"
              style={styles.input}
            />
            <input
              type="text"
              value={longitude}
              onChange={(e) => setLongitude(e.target.value)}
              placeholder="Longitude"
              style={styles.input}
            />
          </div>

          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional note (e.g., boulders blocking single lane)"
            style={styles.input}
          />

          {error && <div style={styles.errorBox}>{error}</div>}

          {result && (
            <div style={styles.resultBox}>
              <div>
                <strong>YOLOv8 Result & DB Save:</strong>{" "}
                <span style={{ color: result.hazard_detected ? "#f87171" : "#4ade80" }}>
                  {result.hazard_detected
                    ? `⚠️ HAZARD DETECTED (${result.hazard_class || "landslide"})`
                    : "✅ Saved to PostGIS"}
                </span>
              </div>
              {result.confidence !== undefined && (
                <div style={{ fontSize: "12px", color: "#cbd5e1", marginTop: "4px" }}>
                  Confidence: {(result.confidence * 100).toFixed(1)}% • Persisted to PostGIS
                </div>
              )}
            </div>
          )}

          <button type="submit" disabled={loading} style={styles.submitBtn}>
            {loading
              ? "Screening & Saving to PostGIS..."
              : t.modalSubmitBtn || "Verify & Submit Field Report"}
          </button>
        </form>
      </div>
    </div>
  );
}

const styles = {
  overlay: {
    position: "fixed", inset: 0, backgroundColor: "rgba(2, 6, 23, 0.78)",
    display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999,
  },
  modal: {
    backgroundColor: "#0f172a", border: "1px solid #334155", borderRadius: "12px",
    width: "92%", maxWidth: "460px", padding: "20px", color: "#e2e8f0",
  },
  header: {
    display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px",
  },
  closeBtn: {
    background: "transparent", border: "none", color: "#94a3b8", fontSize: "18px", cursor: "pointer",
  },
  form: { display: "flex", flexDirection: "column", gap: "10px" },
  uploadBox: {
    border: "2px dashed #475569", borderRadius: "10px", padding: "18px",
    cursor: "pointer", backgroundColor: "#1e293b", display: "flex", justifyContent: "center",
  },
  previewImg: { maxHeight: "170px", borderRadius: "8px", objectFit: "cover" },
  row: { display: "flex", gap: "8px" },
  input: {
    flex: 1, padding: "9px 12px", borderRadius: "8px", border: "1px solid #334155",
    backgroundColor: "#1e293b", color: "#f8fafc", fontSize: "13px",
  },
  gpsBtn: {
    padding: "9px 12px", borderRadius: "8px", border: "1px solid #0ea5e9",
    backgroundColor: "#0284c7", color: "#fff", fontSize: "12px", cursor: "pointer", whiteSpace: "nowrap",
  },
  submitBtn: {
    marginTop: "6px", padding: "11px", borderRadius: "8px", border: "none",
    backgroundColor: "#ef4444", color: "#fff", fontWeight: "600", fontSize: "14px", cursor: "pointer",
  },
  errorBox: {
    padding: "8px 12px", borderRadius: "6px", backgroundColor: "rgba(239,68,68,0.15)",
    border: "1px solid #ef4444", color: "#fca5a5", fontSize: "12px",
  },
  resultBox: {
    padding: "10px 12px", borderRadius: "8px", backgroundColor: "rgba(15,23,42,0.9)",
    border: "1px solid #38bdf8", fontSize: "13px",
  },
};