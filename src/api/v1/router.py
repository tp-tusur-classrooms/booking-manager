from fastapi import APIRouter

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
