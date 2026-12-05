"""GeoJSON map overlay endpoints backed by PostGIS spatial tables."""

from __future__ import annotations

import json
import math
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db

router = APIRouter(prefix="/gis", tags=["gis"])

LayerName = Literal["landslides_polygons", "landslides_points", "geology"]

_LAYER_CONFIG: dict[LayerName, dict[str, Any]] = {
    "landslides_polygons": {
        "table": "gis_landslide_inventory_polygons",
        "simplify_deg": 0.0001,
    },
    "landslides_points": {
        "table": "gis_landslide_inventory_points",
        "simplify_deg": None,
    },
    "geology": {
        "table": "gis_sikkim_geology",
        "simplify_deg": 0.0005,
    },
}


def _clean_props(raw: dict[str, Any]) -> dict[str, Any]:
    """Replace NaN/Inf floats with None so FastAPI strict JSON serialization never fails."""
    cleaned: dict[str, Any] = {}
    for k, v in raw.items():
        if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
            cleaned[k] = None
        else:
            cleaned[k] = v
    return cleaned


@router.get("/layers", summary="Fetch PostGIS spatial layers as a GeoJSON FeatureCollection")
async def get_gis_layer(
    layer: LayerName = Query(
        "landslides_polygons",
        description="Spatial layer to return: landslides_polygons, landslides_points, or geology.",
    ),
    limit: int = Query(500, ge=1, le=2000, description="Maximum number of features to return."),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    cfg = _LAYER_CONFIG[layer]
    table_name: str = cfg["table"]
    simplify_deg: float | None = cfg["simplify_deg"]

    exists_res = await db.execute(
        text(
            "SELECT EXISTS ("
            "  SELECT 1 FROM information_schema.tables "
            "  WHERE table_schema = 'public' AND table_name = :tbl"
            ")"
        ),
        {"tbl": table_name},
    )
    if not exists_res.scalar():
        raise HTTPException(
            status_code=404,
            detail=f"Spatial table '{table_name}' not found. Run scripts.ingest_gis_to_postgis first.",
        )

    geom_expr = (
        f"ST_AsGeoJSON(ST_SimplifyPreserveTopology(ST_Force2D(geometry), {simplify_deg}), 6)"
        if simplify_deg
        else "ST_AsGeoJSON(ST_Force2D(geometry), 6)"
    )

    sql = text(
        f"""
        SELECT
            {geom_expr} AS geojson,
            to_jsonb(t) - 'geometry' AS props
        FROM {table_name} AS t
        WHERE geometry IS NOT NULL
        LIMIT :limit
        """
    )
    rows = (await db.execute(sql, {"limit": limit})).mappings().all()

    features: list[dict[str, Any]] = []
    for row in rows:
        if not row["geojson"]:
            continue
        props = _clean_props(dict(row["props"])) if row["props"] else {}
        features.append(
            {
                "type": "Feature",
                "geometry": json.loads(row["geojson"]),
                "properties": props,
            }
        )

    return {
        "type": "FeatureCollection",
        "layer": layer,
        "count": len(features),
        "features": features,
    }