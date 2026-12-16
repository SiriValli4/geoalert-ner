"""Retrospective 12-Event Historical Back-Test for GeoAlert-NER."""

from __future__ import annotations

import json
import sys
from datetime import datetime, timedelta
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.schemas.risk import RiskRequest
from app.services.risk_model import RiskModelService

HISTORICAL_EVENTS = [
    {"id": "EVT-01", "date": "2022-06-30", "location": "Tupul Railway Site, Noney", "state": "Manipur", "lat": 24.872, "lon": 93.694, "slope": 34.5, "elev": 980.0, "lc": 1, "lith": 2},
    {"id": "EVT-02", "date": "2022-05-14", "location": "Haflong / New Haflong, Dima Hasao", "state": "Assam", "lat": 25.165, "lon": 93.017, "slope": 31.2, "elev": 680.0, "lc": 2, "lith": 2},
    {"id": "EVT-03", "date": "2024-05-28", "location": "Melthum / Hlimen, Aizawl", "state": "Mizoram", "lat": 23.688, "lon": 92.719, "slope": 36.0, "elev": 1020.0, "lc": 2, "lith": 2},
    {"id": "EVT-04", "date": "2023-10-04", "location": "Chungthang / Mangan, North Sikkim", "state": "Sikkim", "lat": 27.604, "lon": 88.645, "slope": 38.4, "elev": 1790.0, "lc": 1, "lith": 2},
    {"id": "EVT-05", "date": "2024-06-16", "location": "Mangan - Dzongu Road, North Sikkim", "state": "Sikkim", "lat": 27.510, "lon": 88.532, "slope": 35.1, "elev": 1420.0, "lc": 1, "lith": 2},
    {"id": "EVT-06", "date": "2020-06-02", "location": "Kolalian / Karimganj", "state": "Assam", "lat": 24.660, "lon": 92.420, "slope": 26.4, "elev": 210.0, "lc": 3, "lith": 2},
    {"id": "EVT-07", "date": "2021-07-28", "location": "NH-29 Dzudza / Kohima", "state": "Nagaland", "lat": 25.675, "lon": 94.108, "slope": 32.8, "elev": 1390.0, "lc": 1, "lith": 2},
    {"id": "EVT-08", "date": "2022-06-17", "location": "Mawsynram - Cherrapunji, East Khasi Hills", "state": "Meghalaya", "lat": 25.297, "lon": 91.582, "slope": 33.7, "elev": 1410.0, "lc": 1, "lith": 3},
    {"id": "EVT-09", "date": "2022-06-17", "location": "Lumshnong / NH-06, East Jaintia Hills", "state": "Meghalaya", "lat": 25.176, "lon": 92.375, "slope": 29.5, "elev": 760.0, "lc": 2, "lith": 2},
    {"id": "EVT-10", "date": "2023-06-22", "location": "Itanagar - Naharlagun, Papum Pare", "state": "Arunachal Pradesh", "lat": 27.084, "lon": 93.605, "slope": 30.8, "elev": 440.0, "lc": 2, "lith": 2},
    {"id": "EVT-11", "date": "2024-08-20", "location": "Amarpur / Gomati", "state": "Tripura", "lat": 23.526, "lon": 91.658, "slope": 25.2, "elev": 185.0, "lc": 3, "lith": 2},
    {"id": "EVT-12", "date": "2020-09-24", "location": "Tadong / Gangtok NH-10, East Sikkim", "state": "Sikkim", "lat": 27.315, "lon": 88.598, "slope": 33.0, "elev": 1350.0, "lc": 2, "lith": 2},
]

CONTROL_DATES = [
    "2021-08-12", "2021-07-08", "2023-08-19", "2022-08-25",
    "2023-07-14", "2021-09-05", "2022-08-11", "2021-09-18",
    "2023-09-10", "2022-09-03", "2023-07-29", "2021-08-04",
]


def fetch_hourly_history(client: httpx.Client, lat: float, lon: float, event_date: str) -> dict:
    dt = datetime.strptime(event_date, "%Y-%m-%d")
    start = (dt - timedelta(days=3)).strftime("%Y-%m-%d")
    end = dt.strftime("%Y-%m-%d")
    resp = client.get(
        "https://archive-api.open-meteo.com/v1/archive",
        params={
            "latitude": lat,
            "longitude": lon,
            "start_date": start,
            "end_date": end,
            "hourly": "precipitation,soil_moisture_0_to_7cm",
            "timezone": "UTC",
        },
        timeout=30.0,
    )
    resp.raise_for_status()
    return resp.json()["hourly"]


def compute_window_metrics(hourly: dict) -> tuple[float, float, int]:
    precip = [float(x or 0.0) for x in hourly["precipitation"]]
    sm_raw = [float(x or 0.25) for x in hourly["soil_moisture_0_to_7cm"]]
    sm_pct = [min(max((v / 0.50) * 100.0, 15.0), 98.0) for v in sm_raw]

    n = len(precip)
    max_24h = 0.0
    max_sm = max(sm_pct) if sm_pct else 40.0
    first_breach_idx = None

    for i in range(24, n + 1):
        rain_24h = sum(precip[i - 24 : i])
        if rain_24h > max_24h:
            max_24h = rain_24h
        if first_breach_idx is None and rain_24h >= 65.0:
            first_breach_idx = i

    lead_hours = max(0, n - first_breach_idx) if first_breach_idx is not None else 0
    return round(max_24h, 1), round(max_sm, 1), lead_hours


def main() -> None:
    model_path = ROOT / "ml" / "models" / "landslide_risk_model.joblib"
    svc = RiskModelService()
    svc.load(model_path)

    event_rows = []
    control_rows = []

    with httpx.Client() as client:
        for idx, ev in enumerate(HISTORICAL_EVENTS):
            hourly = fetch_hourly_history(client, ev["lat"], ev["lon"], ev["date"])
            rain_24h, sm_pct, lead_hrs = compute_window_metrics(hourly)
            req = RiskRequest(
                latitude=ev["lat"],
                longitude=ev["lon"],
                slope_degree=ev["slope"],
                rainfall_24h_mm=rain_24h,
                soil_moisture_percent=sm_pct,
                land_cover_code=ev["lc"],
                lithology_stability_index=ev["lith"],
                elevation_m=ev["elev"],
            )
            res = svc.predict(req)
            flagged = res.severity in ("MEDIUM", "HIGH")
            event_rows.append({
                **ev,
                "rainfall_24h_mm": rain_24h,
                "soil_moisture_percent": sm_pct,
                "predicted_severity": res.severity,
                "lsi": res.landslide_susceptibility_index,
                "flagged": flagged,
                "lead_time_hours": lead_hrs if flagged else 0,
            })

            ctrl_date = CONTROL_DATES[idx]
            ctrl_hourly = fetch_hourly_history(client, ev["lat"], ev["lon"], ctrl_date)
            c_rain, c_sm, _ = compute_window_metrics(ctrl_hourly)
            c_req = RiskRequest(
                latitude=ev["lat"],
                longitude=ev["lon"],
                slope_degree=ev["slope"],
                rainfall_24h_mm=c_rain,
                soil_moisture_percent=c_sm,
                land_cover_code=ev["lc"],
                lithology_stability_index=ev["lith"],
                elevation_m=ev["elev"],
            )
            c_res = svc.predict(c_req)
            false_alarm = c_res.severity in ("MEDIUM", "HIGH")
            control_rows.append({
                "location": ev["location"],
                "state": ev["state"],
                "control_date": ctrl_date,
                "rainfall_24h_mm": c_rain,
                "predicted_severity": c_res.severity,
                "lsi": c_res.landslide_susceptibility_index,
                "false_alarm": false_alarm,
            })

    tp = sum(1 for r in event_rows if r["flagged"])
    fn = len(event_rows) - tp
    fp = sum(1 for r in control_rows if r["false_alarm"])
    tn = len(control_rows) - fp
    recall_pct = round((tp / len(event_rows)) * 100, 1)
    far_pct = round((fp / len(control_rows)) * 100, 1)
    lead_times = [r["lead_time_hours"] for r in event_rows if r["flagged"] and r["lead_time_hours"] > 0]
    avg_lead = round(sum(lead_times) / len(lead_times), 1) if lead_times else 0.0

    summary = {
        "total_landslide_events": len(event_rows),
        "events_flagged_tp": tp,
        "events_missed_fn": fn,
        "recall_percent": recall_pct,
        "total_control_windows": len(control_rows),
        "false_alarms_fp": fp,
        "true_negatives_tn": tn,
        "false_alarm_rate_percent": far_pct,
        "mean_warning_lead_time_hours": avg_lead,
        "events": event_rows,
        "controls": control_rows,
    }

    (ROOT / "data" / "backtest_results.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")

    docs_dir = ROOT / "docs"
    docs_dir.mkdir(exist_ok=True)
    lines = [
        "# GeoAlert-NER Historical Back-Test Validation Report",
        "",
        "## Summary Metrics (12 Documented NER Landslides + 12 Monsoon Control Windows)",
        f"- **Events Flagged (True Positives / Recall):** {tp} / {len(event_rows)} ({recall_pct}%)",
        f"- **Missed Events (False Negatives):** {fn} / {len(event_rows)}",
        f"- **False Alarm Rate (on non-slide monsoon windows):** {fp} / {len(control_rows)} ({far_pct}%)",
        f"- **Mean Warning Lead Time (prior to event day close):** {avg_lead} hours",
        "- **Rainfall Source:** ERA5-Land 0.1 deg Gridded Reanalysis (72h antecedent window)",
        "",
        "## Documented Historical Landslide Events",
        "| ID | Date | Location | State | Peak 24h Rain (mm) | Soil Moist (%) | LSI | Alert Issued | Lead Time |",
        "| :--- | :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: |",
    ]
    for r in event_rows:
        status = f"YES ({r['predicted_severity']})" if r["flagged"] else f"NO ({r['predicted_severity']})"
        lines.append(
            f"| {r['id']} | {r['date']} | {r['location']} | {r['state']} | "
            f"{r['rainfall_24h_mm']} | {r['soil_moisture_percent']} | {r['lsi']} | {status} | {r['lead_time_hours']}h |"
        )
    (docs_dir / "BACKTEST_REPORT.md").write_text("\n".join(lines) + "\n", encoding="utf-8")

    print(f"Back-test complete: {tp}/{len(event_rows)} flagged ({recall_pct}%), False Alarm Rate: {far_pct}%, Mean Lead Time: {avg_lead}h")
    print("Saved data/backtest_results.json and docs/BACKTEST_REPORT.md")


if __name__ == "__main__":
    main()