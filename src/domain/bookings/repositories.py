from datetime import date, datetime
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from src.domain.bookings.schemas import BookingSection, SortOrder
from src.domain.common.models import Booking, Room

DETAILS = (
    joinedload(Booking.room).joinedload(Room.building),
    joinedload(Booking.period),
)


class BookingRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def active_on_day(
        self, day: date, *, room_id: uuid.UUID | None = None
    ) -> list[Booking]:
        query = (
            select(Booking)
            .where(Booking.status == "active", Booking.date == day)
            .options(selectinload(Booking.period))
            .order_by(Booking.starts_at, Booking.id)
        )
        if room_id is not None:
            query = query.where(Booking.room_id == room_id)
        return list(await self.session.scalars(query))

    async def owned(
        self, owner_id: uuid.UUID, booking_id: uuid.UUID, *, lock: bool
    ) -> Booking | None:
        query = (
            select(Booking)
            .where(Booking.owner_id == owner_id, Booking.id == booking_id)
            .options(*DETAILS)
        )
        if lock:
            query = query.with_for_update(of=Booking)
        return await self.session.scalar(query)

    async def list_owned(
        self,
        owner_id: uuid.UUID,
        section: BookingSection | None,
        sort_order: SortOrder,
        page: int,
        page_size: int,
        now: datetime,
    ) -> tuple[list[Booking], int]:
        filters = [Booking.owner_id == owner_id]
        if section == "cancelled":
            filters.append(Booking.status == "cancelled")
        elif section is not None:
            filters.extend(
                [
                    Booking.status == "active",
                    Booking.starts_at > now
                    if section == "upcoming"
                    else Booking.starts_at <= now,
                ]
            )
        total = (
            await self.session.scalar(
                select(func.count()).select_from(Booking).where(*filters)
            )
            or 0
        )
        offset = (page - 1) * page_size
        if offset >= total:
            return [], total
        order = (
            Booking.starts_at.asc() if sort_order == "asc" else Booking.starts_at.desc()
        )
        query = (
            select(Booking)
            .where(*filters)
            .options(*DETAILS)
            .order_by(order, Booking.id)
            .limit(page_size)
            .offset(offset)
        )
        return list(await self.session.scalars(query)), total

    async def save(self, booking: Booking) -> None:
        self.session.add(booking)
        await self.session.flush()
        await self.session.refresh(booking, attribute_names=["starts_at", "ends_at"])
