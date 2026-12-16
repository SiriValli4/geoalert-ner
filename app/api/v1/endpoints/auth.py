"""Role-based authentication & Pan-NER responder pilot directory."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.api.deps import get_current_user
from app.core.security import PILOT_USERS, issue_role_token

router = APIRouter(prefix="/auth", tags=["auth & pilot"])


class LoginRequest(BaseModel):
    username: str = Field(..., examples=["officer.sikkim@sdma.gov.in"])
    passcode: str = Field(..., examples=["sikkim2026"])


@router.post("/login", summary="Authenticate NER responder role and issue bearer token")
async def login(payload: LoginRequest) -> dict[str, Any]:
    user = PILOT_USERS.get(payload.username.strip().lower())
    if not user or user.passcode != payload.passcode:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid pilot credentials.",
        )
    token = issue_role_token(user)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "username": user.username,
            "full_name": user.full_name,
            "role": user.role,
            "state": user.state,
            "district": user.district,
        },
    }


@router.get("/me", summary="Inspect active authenticated responder profile")
async def whoami(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"authenticated": True, "user": current_user}


@router.get("/pilot-roster", summary="List pre-configured Pan-NER responder pilot accounts")
async def pilot_roster() -> dict[str, Any]:
    return {
        "coverage": "8 NER States (10,408 GSI Landslide Points)",
        "accounts": [
            {
                "username": u.username,
                "full_name": u.full_name,
                "role": u.role,
                "state": u.state,
                "district": u.district,
                "passcode_hint": u.passcode,
            }
            for u in PILOT_USERS.values()
        ],
    }