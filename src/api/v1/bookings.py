import uuid

from dependency_injector.wiring import Provide, inject
from fastapi import APIRouter, Depends, Query, Security

from src.api.v1.common import get_current_user_id
from src.domain.bookings.schemas import (
    Booking,
    BookingList,
    BookingSection,
    BookingWrite,
    SortOrder,
)
from src.domain.bookings.services import BookingService
from src.domain.schedule.schemas import SlotConflictError
from src.low.container import Container
from src.low.exceptions import APIException

router = APIRouter(tags=["Bookings"])


@router.post(
    "/bookings",
    operation_id="createBooking",
    status_code=201,
    responses={
        **{status: {"model": APIException} for status in (400, 401, 404)},
        409: {"model": SlotConflictError},
    },
)
@inject
async def create_booking(
    data: BookingWrite,
    owner_id: uuid.UUID = Security(get_current_user_id),
    service: BookingService = Depends(Provide[Container.booking_service]),
) -> Booking:
    """Создаёт бронь на учебный период от имени текущего пользователя."""
    return await service.save(owner_id, data)


@router.get("/bookings", operation_id="listMyBookings")
@inject
async def list_my_bookings(
    section: BookingSection | None = None,
    sort_order: SortOrder = "asc",
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    owner_id: uuid.UUID = Security(get_current_user_id),
    service: BookingService = Depends(Provide[Container.booking_service]),
) -> BookingList:
    return await service.list_owned(owner_id, section, sort_order, page, page_size)


@router.get("/bookings/{booking_id}", operation_id="getMyBooking")
@inject
async def get_my_booking(
    booking_id: uuid.UUID,
    owner_id: uuid.UUID = Security(get_current_user_id),
    service: BookingService = Depends(Provide[Container.booking_service]),
) -> Booking:
    return await service.get(owner_id, booking_id)


@router.put("/bookings/{booking_id}", operation_id="updateMyBooking")
@inject
async def update_my_booking(
    booking_id: uuid.UUID,
    data: BookingWrite,
    owner_id: uuid.UUID = Security(get_current_user_id),
    service: BookingService = Depends(Provide[Container.booking_service]),
) -> Booking:
    return await service.save(owner_id, data, booking_id)


@router.post(
    "/bookings/{booking_id}/cancel", operation_id="cancelMyBooking", status_code=204
)
@inject
async def cancel_my_booking(
    booking_id: uuid.UUID,
    owner_id: uuid.UUID = Security(get_current_user_id),
    service: BookingService = Depends(Provide[Container.booking_service]),
) -> None:
    await service.cancel(owner_id, booking_id)
