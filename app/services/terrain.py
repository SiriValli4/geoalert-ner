"""Terrain attribute lookup for the risk model.

Resolves land_cover_code, lithology_stability_index, and elevation_m from
Sikkim GIS rasters (lulc_re.tif, geology_re.tif, elevation_re.tif) with
automatic CRS reprojection. Falls back to auditable deterministic estimates
for coordinates outside raster coverage or when rasters are unavailable.
"""

from __future__ import annotations

import logging
import math
from functools import lru_cache
from pathlib import Path

from app.core.config import settings
from app.schemas.risk import RiskRequest

logger = logging.getLogger(__name__)

try:
    import rasterio
    from pyproj import Transformer

    _GIS_LIBS_AVAILABLE = True
except ImportError:  # pragma: no cover
    rasterio = None  # type: ignore[assignment]
    Transformer = None  # type: ignore[assignment]
    _GIS_LIBS_AVAILABLE = False


class _RasterSampler:
    """Wraps a single GeoTIFF with cached WGS84 -> raster CRS transformation."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.dataset = rasterio.open(path)
        self.transformer = (
            Transformer.from_crs("EPSG:4326", self.dataset.crs, always_xy=True)
            if self.dataset.crs is not None
            else None
        )

    def sample(self, latitude: float, longitude: float) -> float | None:
        if self.transformer is not None:
            x, y = self.transformer.transform(longitude, latitude)
        else:
            x, y = longitude, latitude

        bounds = self.dataset.bounds
        if not (bounds.left <= x <= bounds.right and bounds.bottom <= y <= bounds.top):
            return None

        val = float(next(self.dataset.sample([(x, y)]))[0])
        nodata = self.dataset.nodata
        if math.isnan(val) or (nodata is not None and math.isclose(val, float(nodata), rel_tol=1e-5)):
            return None
        return val


@lru_cache(maxsize=8)
def _get_sampler(path_str: str) -> _RasterSampler | None:
    if not _GIS_LIBS_AVAILABLE:
        return None
    path = Path(path_str)
    if not path.exists():
        logger.warning("GIS raster not found at %s; using fallback estimates.", path)
        return None
    try:
        return _RasterSampler(path)
    except Exception as exc:
        logger.warning("Failed to open GIS raster %s: %s", path, exc)
        return None


def _sample_raster(path: Path, latitude: float, longitude: float) -> float | None:
    sampler = _get_sampler(str(path))
    if sampler is None:
        return None
    try:
        return sampler.sample(latitude, longitude)
    except Exception as exc:
        logger.debug("Raster sample error on %s at (%s, %s): %s", path.name, latitude, longitude, exc)
        return None


def _normalize_land_cover(raw_val: float) -> float:
    """Map raw LULC class codes into the model's 0..5 categorical range."""
    code = int(round(raw_val))
    if 0 <= code <= 5:
        return float(code)
    return float(abs(code) % 6)


def _normalize_lithology_stability(raw_val: float) -> float:
    """Map raw geology class IDs into the model's 1..5 stability index."""
    code = int(round(raw_val))
    if 1 <= code <= 5:
        return float(code)
    return float((abs(code) % 5) + 1)


def resolve_terrain_attributes(request: RiskRequest) -> tuple[dict[str, float], list[str]]:
    estimated: list[str] = []
    coord_seed = abs(hash((round(request.latitude, 2), round(request.longitude, 2)))) % 1000

    # 1. Land Cover Code (0..5)
    if request.land_cover_code is not None:
        land_cover_code = float(request.land_cover_code)
    else:
        raw_lulc = _sample_raster(settings.LULC_RASTER_PATH, request.latitude, request.longitude)
        if raw_lulc is not None:
            land_cover_code = _normalize_land_cover(raw_lulc)
        else:
            land_cover_code = float(coord_seed % 6)
            estimated.append("land_cover_code")

    # 2. Lithology Stability Index (1..5)
    if request.lithology_stability_index is not None:
        lithology_stability_index = float(request.lithology_stability_index)
    else:
        raw_geol = _sample_raster(settings.GEOLOGY_RASTER_PATH, request.latitude, request.longitude)
        if raw_geol is not None:
            lithology_stability_index = _normalize_lithology_stability(raw_geol)
        else:
            lithology_stability_index = 3.0
            estimated.append("lithology_stability_index")

    # 3. Elevation (meters)
    if request.elevation_m is not None:
        elevation_m = float(request.elevation_m)
    else:
        raw_elev = _sample_raster(settings.ELEVATION_RASTER_PATH, request.latitude, request.longitude)
        if raw_elev is not None and raw_elev >= -50.0:
            elevation_m = float(round(raw_elev, 2))
        else:
            elevation_m = 500.0 + (coord_seed * 2.5)
            estimated.append("elevation_m")

    return (
        {
            "land_cover_code": land_cover_code,
            "lithology_stability_index": lithology_stability_index,
            "elevation_m": elevation_m,
        },
        estimated,
    )