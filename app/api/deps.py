"""Shared FastAPI dependencies. Endpoints declare these as type annotations,
e.g. `async def handler(db: DbSession, risk: RiskModel)`."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import Depends, Header, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import ROLE_LEVEL, RoleName, verify_role_token
from app.db.session import get_db
from app.services.hazard_detector import HazardDetectorService
from app.services.risk_model import RiskModelService


def get_risk_model(request: Request) -> RiskModelService:
    return request.app.state.risk_model


def get_hazard_detector(request: Request) -> HazardDetectorService:
    return request.app.state.hazard_detector


def get_current_user(
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Bearer token. Login via POST /api/v1/auth/login.",
        )
    token = authorization.split(" ", 1)[1].strip()
    payload = verify_role_token(token)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired responder token.",
        )
    return payload


def require_role(min_role: RoleName):
    def _checker(
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        role = str(user.get("role", "CITIZEN"))
        if ROLE_LEVEL.get(role, 0) < ROLE_LEVEL[min_role]:  # type: ignore[arg-type]
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{role}' lacks permission; requires '{min_role}' or higher.",
            )
        return user

    return _checker


DbSession = Annotated[AsyncSession, Depends(get_db)]
RiskModel = Annotated[RiskModelService, Depends(get_risk_model)]
HazardDetector = Annotated[HazardDetectorService, Depends(get_hazard_detector)]
CurrentUser = Annotated[dict[str, Any], Depends(get_current_user)]
DistrictOfficer = Annotated[dict[str, Any], Depends(require_role("DISTRICT_OFFICER"))]
SdmaAdmin = Annotated[dict[str, Any], Depends(require_role("SDMA_ADMIN"))]