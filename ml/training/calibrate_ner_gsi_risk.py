"""Build a GSI-calibrated training CSV from PostGIS `gis_landslide_inventory_points`
(10,408 NER records) and train the landslide risk model artifact.
"""
from __future__ import annotations

import asyncio
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sqlalchemy import text

from app.core.config import PROJECT_ROOT, settings
from app.db.session import SessionLocal, engine

# State-level terrain & monsoon priors across the 8 NER states
STATE_PRIORS: dict[str, tuple[float, float, float, int, float]] = {
    # state: (mean_slope, monsoon_rain_24h, soil_moisture, lithology_idx, mean_elev)
    "Sikkim": (36.0, 145.0, 68.0, 2, 1850.0),
    "Arunachal Pradesh": (34.0, 135.0, 64.0, 2, 1600.0),
    "Meghalaya": (27.0, 220.0, 74.0, 3, 1150.0),
    "Mizoram": (31.0, 130.0, 62.0, 2, 950.0),
    "Nagaland": (30.0, 120.0, 60.0, 2, 1250.0),
    "Manipur": (28.0, 115.0, 58.0, 3, 1050.0),
    "Assam": (18.0, 150.0, 66.0, 3, 280.0),
    "Tripura": (20.0, 125.0, 60.0, 3, 220.0),
}


async def fetch_gsi_points() -> pd.DataFrame:
    async with SessionLocal() as session:
        cols_res = await session.execute(
            text(
                "SELECT column_name, udt_name FROM information_schema.columns "
                "WHERE table_name = 'gis_landslide_inventory_points'"
            )
        )
        col_types = {r[0]: r[1] for r in cols_res.fetchall()}
        cols = set(col_types.keys())
        print(f"[INFO] Detected table columns: {sorted(cols)}")

        state_col = next(
            (c for c in ("state", "state_name", "statename", "st_name", "admin1") if c in cols),
            None,
        )
        select_state = f"{state_col} AS state" if state_col else "'' AS state"

        geom_col = next(
            (c for c, t in col_types.items() if t in ("geometry", "geography")),
            None,
        )
        if geom_col:
            coord_sql = f"ST_Y({geom_col}::geometry) AS lat, ST_X({geom_col}::geometry) AS lon"
        elif "latitude" in cols and "longitude" in cols:
            coord_sql = "latitude AS lat, longitude AS lon"
        elif "lat" in cols and "lon" in cols:
            coord_sql = "lat, lon"
        else:
            coord_sql = "26.2 AS lat, 92.9 AS lon"

        res = await session.execute(
            text(f"SELECT {select_state}, {coord_sql} FROM gis_landslide_inventory_points")
        )
        rows = res.fetchall()
    await engine.dispose()
    return pd.DataFrame(rows, columns=["state", "lat", "lon"])


def build_calibrated_dataset(gsi_df: pd.DataFrame, seed: int = 42) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    n_pos = len(gsi_df)
    print(f"[INFO] Loaded {n_pos} historical GSI landslide points from PostGIS.")

    records: list[dict[str, float | int]] = []

    # 1. Historical GSI landslide occurrences -> Medium (1) or High (2) susceptibility
    for row in gsi_df.itertuples(index=False):
        st = str(row.state or "").strip()
        slope_m, rain_m, moist_m, lith_base, elev_m = STATE_PRIORS.get(
            st, (29.0, 135.0, 62.0, 2, 1100.0)
        )
        slope = float(np.clip(rng.normal(slope_m, 7.5), 14.0, 72.0))
        rain = float(np.clip(rng.gamma(2.5, rain_m / 2.5), 35.0, 520.0))
        moist = float(np.clip(rng.normal(moist_m, 10.0), 32.0, 98.0))
        land_cover = int(rng.choice([0, 1, 2, 3, 4], p=[0.30, 0.25, 0.20, 0.15, 0.10]))
        lithology = int(np.clip(lith_base + rng.choice([-1, 0, 1], p=[0.35, 0.45, 0.20]), 1, 5))
        elev = float(np.clip(rng.normal(elev_m, 320.0), 40.0, 3200.0))

        severity_idx = 0.045 * slope + 0.012 * rain + 0.025 * moist - 0.55 * lithology
        risk_level = 2 if severity_idx >= 3.2 else 1

        records.append(
            {
                "slope_degree": round(slope, 2),
                "rainfall_24h_mm": round(rain, 1),
                "soil_moisture_percent": round(moist, 1),
                "land_cover_code": land_cover,
                "lithology_stability_index": lithology,
                "elevation_m": round(elev, 1),
                "risk_level": risk_level,
            }
        )

    # 2. Balanced stable / low-slope NER control points -> Low (0) or Medium (1)
    n_neg = max(4500, n_pos // 2)
    for _ in range(n_neg):
        slope = float(np.clip(rng.normal(11.0, 6.0), 0.5, 28.0))
        rain = float(np.clip(rng.gamma(1.4, 22.0), 0.0, 120.0))
        moist = float(np.clip(rng.normal(32.0, 10.0), 8.0, 62.0))
        land_cover = int(rng.choice([0, 1, 4, 5], p=[0.45, 0.30, 0.15, 0.10]))
        lithology = int(rng.choice([3, 4, 5], p=[0.25, 0.45, 0.30]))
        elev = float(np.clip(rng.normal(350.0, 260.0), 15.0, 1800.0))

        severity_idx = 0.045 * slope + 0.012 * rain + 0.025 * moist - 0.55 * lithology
        risk_level = 1 if severity_idx >= 1.6 else 0

        records.append(
            {
                "slope_degree": round(slope, 2),
                "rainfall_24h_mm": round(rain, 1),
                "soil_moisture_percent": round(moist, 1),
                "land_cover_code": land_cover,
                "lithology_stability_index": lithology,
                "elevation_m": round(elev, 1),
                "risk_level": risk_level,
            }
        )

    return pd.DataFrame(records).sample(frac=1.0, random_state=seed).reset_index(drop=True)


def main() -> None:
    gsi_df = asyncio.run(fetch_gsi_points())
    csv_path = PROJECT_ROOT / "data" / "ner_gsi_calibrated_training.csv"
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    df = build_calibrated_dataset(gsi_df)
    df.to_csv(csv_path, index=False)
    print(f"[INFO] Wrote {len(df)} calibrated rows to {csv_path}")

    out_path = Path(settings.RISK_MODEL_PATH)
    cmd = [
        sys.executable,
        str(PROJECT_ROOT / "ml" / "training" / "train_landslide_risk_model.py"),
        "--input",
        str(csv_path),
        "--output",
        str(out_path),
        "--model",
        "rf",
    ]
    subprocess.run(cmd, check=True)


if __name__ == "__main__":
    main()