from datetime import datetime
import uuid

from sqlalchemy.exc import IntegrityError

from src.domain.bookings.repositories import BookingRepository
from src.domain.bookings.schemas import Booking, BookingWrite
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

    async def create(self, owner_id: uuid.UUID, data: BookingWrite) -> Booking:
        try:
            async with self.uow:
                room = await self.schedule.published_room(data.room_id, lock=True)
                if room is None:
                    raise NotFoundException("Аудитория не найдена")
                period = await self.schedule.period_for_write(data.period_id)
                if period is None:
                    raise self._invalid("period_id", "Выберите период из справочника")
                interval = Period.on_date(data.date, period.start_time, period.end_time)
                if interval.starts_at <= datetime.now(UNIVERSITY_TIMEZONE):
                    raise self._invalid("period_id", "Выбранный период уже начался")
                assert room.capacity is not None
                if data.participants > room.capacity:
                    raise self._invalid(
                        "participants",
                        "Число участников превышает вместимость аудитории",
                    )

                saved = await self.repository.create(owner_id, data, interval)
                return Booking(
                    id=saved.id,
                    owner_id=saved.owner_id,
                    room=RoomSummary.model_validate(room),
                    period=TeachingPeriod.model_validate(period),
                    date=saved.date,
                    starts_at=saved.starts_at.astimezone(UNIVERSITY_TIMEZONE),
                    ends_at=saved.ends_at.astimezone(UNIVERSITY_TIMEZONE),
                    title=saved.title,
                    participants=saved.participants,
                    comment=saved.comment,
                    status=saved.status,
                    section="upcoming",
                )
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
