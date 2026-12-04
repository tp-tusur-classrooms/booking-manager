from datetime import datetime
import uuid

from sqlalchemy.exc import IntegrityError

from src.domain.bookings.repositories import BookingRepository
from src.domain.bookings.schemas import (
    Booking,
    BookingList,
    BookingSection,
    BookingWrite,
    SortOrder,
)
from src.domain.common.models import Booking as BookingRow
from src.domain.schedule.periods import UNIVERSITY_TIMEZONE, Period
from src.domain.schedule.repositories import ScheduleRepository
from src.domain.schedule.schemas import RoomSummary, TeachingPeriod
from src.domain.schedule.services import SlotConflictException
from src.low.database import UnitOfWork
from src.low.exceptions import FieldError, NotFoundException, UserException


class BookingService:
    def __init__(
        self,
        uow: UnitOfWork,
        repository: BookingRepository,
        schedule: ScheduleRepository,
    ) -> None:
        self.uow = uow
        self.repository = repository
        self.schedule = schedule

    async def list_owned(
        self,
        owner_id: uuid.UUID,
        section: BookingSection | None,
        sort_order: SortOrder,
        page: int,
        page_size: int,
    ) -> BookingList:
        now = datetime.now(UNIVERSITY_TIMEZONE)
        rows, total = await self.repository.list_owned(
            owner_id, section, sort_order, page, page_size, now
        )
        return BookingList(
            items=[self._response(row, now) for row in rows],
            total=total,
            page=page,
            page_size=page_size,
        )

    async def _owned(
        self, owner_id: uuid.UUID, booking_id: uuid.UUID, *, lock: bool = False
    ) -> BookingRow:
        row = await self.repository.owned(owner_id, booking_id, lock=lock)
        if row is None:
            raise NotFoundException("Бронь не найдена")
        return row

    async def get(self, owner_id: uuid.UUID, booking_id: uuid.UUID) -> Booking:
        row = await self._owned(owner_id, booking_id)
        return self._response(row, datetime.now(UNIVERSITY_TIMEZONE))

    @staticmethod
    def _section(row: BookingRow, now: datetime) -> BookingSection:
        if row.status == "cancelled":
            return "cancelled"
        return "upcoming" if row.starts_at > now else "past"

    @classmethod
    def _require_upcoming(cls, row: BookingRow, now: datetime) -> None:
        if cls._section(row, now) != "upcoming":
            raise UserException(
                "Бронь больше недоступна для изменения",
                status_code=409,
                code="booking_not_editable",
            )

    @classmethod
    def _response(cls, row: BookingRow, now: datetime) -> Booking:
        return Booking(
            id=row.id,
            owner_id=row.owner_id,
            room=RoomSummary.model_validate(row.room),
            period=TeachingPeriod.model_validate(row.period),
            date=row.date,
            starts_at=row.starts_at.astimezone(UNIVERSITY_TIMEZONE),
            ends_at=row.ends_at.astimezone(UNIVERSITY_TIMEZONE),
            title=row.title,
            participants=row.participants,
            comment=row.comment,
            status=row.status,
            section=cls._section(row, now),
        )

    async def cancel(self, owner_id: uuid.UUID, booking_id: uuid.UUID) -> None:
        async with self.uow:
            row = await self._owned(owner_id, booking_id, lock=True)
            if row.status == "cancelled":
                return
            self._require_upcoming(row, datetime.now(UNIVERSITY_TIMEZONE))
            row.status = "cancelled"

    async def save(
        self,
        owner_id: uuid.UUID,
        data: BookingWrite,
        booking_id: uuid.UUID | None = None,
    ) -> Booking:
        try:
            async with self.uow:
                row = (
                    BookingRow(owner_id=owner_id)
                    if booking_id is None
                    else await self._owned(owner_id, booking_id, lock=True)
                )
                room = await self.schedule.published_room(data.room_id, lock=True)
                if room is None:
                    raise NotFoundException("Аудитория не найдена")
                period = await self.schedule.period_for_write(data.period_id)
                if period is None:
                    raise self._invalid("period_id", "Выберите период из справочника")
                interval = Period.on_date(data.date, period.start_time, period.end_time)
                now = datetime.now(UNIVERSITY_TIMEZONE)
                if booking_id is not None:
                    self._require_upcoming(row, now)
                if interval.starts_at <= now:
                    raise self._invalid("period_id", "Выбранный период уже начался")
                assert room.capacity is not None
                if data.participants > room.capacity:
                    raise self._invalid(
                        "participants",
                        "Число участников превышает вместимость аудитории",
                    )

                row.room = room
                row.period = period
                row.date = data.date
                row.starts_at = interval.starts_at
                row.ends_at = interval.ends_at
                row.title = data.title
                row.participants = data.participants
                row.comment = data.comment
                await self.repository.save(row)
                return self._response(row, now)
        except IntegrityError as exc:
            constraint = getattr(exc.orig.__cause__, "constraint_name", None)
            if constraint == "ex_room_occupancy_overlap":
                raise SlotConflictException() from exc
            if constraint == "ck_booking_future_period":
                raise self._invalid(
                    "period_id", "Выбранный период уже начался"
                ) from exc
            raise

    @staticmethod
    def _invalid(field: str, message: str) -> UserException:
        return UserException(
            "Проверьте заполнение полей",
            errors=[FieldError(field=field, message=message)],
        )
