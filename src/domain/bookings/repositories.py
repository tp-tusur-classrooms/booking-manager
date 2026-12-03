from datetime import date
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.domain.bookings.schemas import BookingWrite
from src.domain.common.models import Booking
from src.domain.schedule.periods import Period


class BookingRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def active_on_day(
        self, day: date, *, room_id: uuid.UUID | None = None
    ) -> list[Booking]:
        bounds = Period.day(day)
        query = (
            select(Booking)
            .where(
                Booking.status == "active",
                Booking.starts_at >= bounds.starts_at,
                Booking.starts_at < bounds.ends_at,
            )
            .order_by(Booking.starts_at, Booking.id)
        )
        if room_id is not None:
            query = query.where(Booking.room_id == room_id)
        return list(await self.session.scalars(query))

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
