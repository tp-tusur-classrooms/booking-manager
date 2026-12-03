import uuid

from dependency_injector.wiring import Provide, inject
from fastapi import APIRouter, Depends, Security

from src.api.v1.common import get_current_user_id
from src.domain.bookings.schemas import Booking, BookingWrite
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
    return await service.create(owner_id, data)
