import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from src.domain.bookings.schemas import BookingWrite
from src.domain.common.models import Booking
from src.domain.schedule.periods import Period


class BookingRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(
        self, owner_id: uuid.UUID, data: BookingWrite, interval: Period
    ) -> Booking:
        booking = Booking(
            owner_id=owner_id,
            room_id=data.room_id,
            period_id=data.period_id,
            date=data.date,
            starts_at=interval.starts_at,
            ends_at=interval.ends_at,
            title=data.title,
            participants=data.participants,
            comment=data.comment,
        )
        self.session.add(booking)
        await self.session.flush()
        await self.session.refresh(booking, attribute_names=["starts_at", "ends_at"])
        return booking
