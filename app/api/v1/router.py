from fastapi import APIRouter

from app.api.v1.endpoints import (
    alerts,
    auth,
    gis,
    hazards,
    health,
    risk,
    risk_zones,
    sensors,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(risk.router)
api_router.include_router(hazards.verify_router)
api_router.include_router(hazards.router)
api_router.include_router(sensors.router)
api_router.include_router(risk_zones.router)
api_router.include_router(gis.router)
api_router.include_router(alerts.router)