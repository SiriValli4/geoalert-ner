"""Emergency alert dispatch endpoints with Internet -> SMS -> USSD fallback."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.services.alert_dispatcher import AlertDispatcherService

router = APIRouter(prefix="/alerts", tags=["alerts"])
_dispatcher = AlertDispatcherService()


class AlertDispatchRequest(BaseModel):
    location: str = Field(..., min_length=1, max_length=120)
    district: str = Field(..., min_length=1, max_length=80)
    risk_score: int = Field(..., ge=0, le=100)
    people_at_risk: int = Field(0, ge=0)
    recipient_phone: str = Field("+919434000112", max_length=25)
    simulate_blackout: bool = Field(
        False,
        description="Force Internet & SMS failure to test USSD blackout fallback.",
    )


@router.post("/dispatch", status_code=201, summary="Dispatch emergency alert with tiered failover")
async def dispatch_alert(payload: AlertDispatchRequest) -> dict[str, Any]:
    return await _dispatcher.dispatch(
        location=payload.location,
        district=payload.district,
        risk_score=payload.risk_score,
        people_at_risk=payload.people_at_risk,
        recipient_phone=payload.recipient_phone,
        simulate_blackout=payload.simulate_blackout,
    )


@router.get("/history", summary="List recently dispatched emergency alerts")
async def list_alert_history() -> dict[str, Any]:
    return {"count": len(_dispatcher.history), "alerts": _dispatcher.history}