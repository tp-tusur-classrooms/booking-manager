from fastapi import APIRouter, HTTPException, Request
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from src.api.v1 import auth, bookings, rooms, schedule, user

ROUTERS: list[APIRouter] = [
    auth.router,
    user.router,
    rooms.router,
    schedule.router,
    bookings.router,
]

api_router = APIRouter()

for router in ROUTERS:
    api_router.include_router(router)


@api_router.get("/health", tags=["Health"])
async def health() -> dict[str, str]:
    """Report that the HTTP API is running."""
    return {"status": "ok"}


@api_router.get("/ready", include_in_schema=False)
async def readiness(request: Request) -> dict[str, str]:
    """Report that the API can connect to PostgreSQL."""
    try:
        async with request.app.state.db.connection() as connection:
            await connection.execute(text("SELECT 1"))
    except (OSError, SQLAlchemyError) as exc:
        raise HTTPException(status_code=503, detail="Database unavailable") from exc
    return {"status": "ok"}
