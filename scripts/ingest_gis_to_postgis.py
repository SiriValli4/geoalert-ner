"""Ingest Sikkim GIS shapefiles and Google Earth landslide inventory into PostGIS.

Run from repo root:
    python -m scripts.ingest_gis_to_postgis
"""

from __future__ import annotations

import geopandas as gpd
from sqlalchemy import create_engine, text

from app.core.config import PROJECT_ROOT, settings


def _sync_db_url() -> str:
    return settings.DATABASE_URL.replace("postgresql+asyncpg://", "postgresql+psycopg2://")


def ingest() -> None:
    engine = create_engine(_sync_db_url())
    with engine.begin() as conn:
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS postgis;"))

    inventory_dir = PROJECT_ROOT / "data" / "gis" / "inventory"
    susceptibility_dir = PROJECT_ROOT / "data" / "gis" / "susceptibility"

    # 1. Google Earth Landslide Inventory Polygons + Centroid Points -> PostGIS
    poly_shp = inventory_dir / "Google_Earth_landslides_polygon_21Dec2021.shp"
    if poly_shp.exists():
        gdf_poly = gpd.read_file(poly_shp)
        gdf_poly.columns = [c.strip().lower() for c in gdf_poly.columns]
        if gdf_poly.crs is not None:
            gdf_poly = gdf_poly.to_crs("EPSG:4326")
        gdf_poly.to_postgis("gis_landslide_inventory_polygons", engine, if_exists="replace", index=True)
        print(f"[OK] Loaded {len(gdf_poly)} inventory polygons -> gis_landslide_inventory_polygons")

        # Derive exact WGS84 point locations (centroids in UTM 45N -> back to EPSG:4326)
        gdf_pts = gdf_poly.copy()
        gdf_pts["geometry"] = gdf_pts.to_crs("EPSG:32645").geometry.centroid.to_crs("EPSG:4326")
        gdf_pts["longitude"] = gdf_pts.geometry.x
        gdf_pts["latitude"] = gdf_pts.geometry.y
        gdf_pts.to_postgis("gis_landslide_inventory_points", engine, if_exists="replace", index=True)
        print(f"[OK] Generated {len(gdf_pts)} inventory points -> gis_landslide_inventory_points")
    else:
        print(f"[WARN] Polygon shapefile not found at {poly_shp}")

  # 2. Sikkim Geology Shapefile -> PostGIS (case-insensitive recursive match)
    geol_matches = [
        p for p in susceptibility_dir.rglob("*.shp")
        if "geol" in p.name.lower() or "geol" in p.parent.name.lower()
    ]
    if geol_matches:
        geol_shp = geol_matches[0]
        gdf_geol = gpd.read_file(geol_shp)
        gdf_geol.columns = [c.strip().lower() for c in gdf_geol.columns]
        if gdf_geol.crs is not None:
            gdf_geol = gdf_geol.to_crs("EPSG:4326")
        gdf_geol.to_postgis("gis_sikkim_geology", engine, if_exists="replace", index=True)
        print(f"[OK] Loaded {len(gdf_geol)} geology polygons from {geol_shp.name} -> gis_sikkim_geology")
    else:
        all_shps = [str(p.relative_to(susceptibility_dir)) for p in susceptibility_dir.rglob("*.shp")]
        print(f"[WARN] No geology .shp matched. Found shapefiles: {all_shps}")


if __name__ == "__main__":
    ingest()