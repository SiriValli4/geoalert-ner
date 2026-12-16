from pathlib import Path
import geopandas as gpd
from sqlalchemy import create_engine
from app.core.config import PROJECT_ROOT, settings

shp_files = list((PROJECT_ROOT / "data" / "gis" / "ner_pan_india").glob("*.shp"))
if not shp_files:
    raise FileNotFoundError("No .shp file found in data/gis/ner_pan_india/")

gdf = gpd.read_file(shp_files[0])
if gdf.crs is None:
    gdf = gdf.set_crs(epsg=4326)
else:
    gdf = gdf.to_crs(epsg=4326)

# Filter to North Eastern Region (all 8 states: Sikkim, Assam, Meghalaya, Arunachal, Nagaland, Manipur, Mizoram, Tripura)
ner_gdf = gdf.cx[88.0:97.5, 21.5:29.5].copy()
if ner_gdf.geometry.name != "geometry":
    ner_gdf = ner_gdf.rename_geometry("geometry")

# Drop shapefile bounding-box columns that conflict with PostgreSQL system columns (xmin, xmax)
reserved_cols = [c for c in ner_gdf.columns if c.lower() in {"xmin", "ymin", "xmax", "ymax"}]
if reserved_cols:
    ner_gdf = ner_gdf.drop(columns=reserved_cols)

sync_url = (
    str(settings.DATABASE_URL)
    .replace("+asyncpg", "+psycopg2")
    .replace("postgresql://", "postgresql+psycopg2://")
)
engine = create_engine(sync_url)
ner_gdf.to_postgis("gis_landslide_inventory_points", engine, if_exists="replace", index=False)
print(f"Imported {len(ner_gdf)} NER historical landslide points across all 8 states into PostGIS!")