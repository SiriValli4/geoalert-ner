"""Emergency alert dispatch endpoints with 10-language Internet -> SMS -> USSD fallback."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.api.deps import DistrictOfficer
from app.services.alert_dispatcher import AlertDispatcherService

router = APIRouter(prefix="/alerts", tags=["alerts"])
_dispatcher = AlertDispatcherService()


class AlertDispatchRequest(BaseModel):
    location: str = Field(..., min_length=1, max_length=120)
    district: str = Field(..., min_length=1, max_length=80)
    risk_score: int = Field(..., ge=0, le=100)
    people_at_risk: int = Field(0, ge=0)
    recipient_phone: str = Field("+919434000112", max_length=25)
    language: str = Field(
        "en",
        max_length=10,
        description="ISO/NER language code (en, hi, bn, ne, nag, lus, as, mni, kha, grt)",
    )
    simulate_blackout: bool = Field(
        False,
        description="Force Internet & SMS failure to test USSD blackout fallback.",
    )


@router.post(
    "/dispatch",
    status_code=201,
    summary="Dispatch localized emergency alert with tiered failover (Officer/Admin)",
)
async def dispatch_alert(
    payload: AlertDispatchRequest,
    user: DistrictOfficer,
) -> dict[str, Any]:
    result = await _dispatcher.dispatch(
        location=payload.location,
        district=payload.district,
        risk_score=payload.risk_score,
        people_at_risk=payload.people_at_risk,
        recipient_phone=payload.recipient_phone,
        language=payload.language,
        simulate_blackout=payload.simulate_blackout,
    )
    result["dispatched_by"] = user.get("name")
    result["dispatched_role"] = user.get("role")
    return result


@router.get("/history", summary="List recently dispatched emergency alerts")
async def list_alert_history() -> dict[str, Any]:
    return {"count": len(_dispatcher.history), "alerts": _dispatcher.history}