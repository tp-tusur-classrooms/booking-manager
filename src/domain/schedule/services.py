from collections import defaultdict
from datetime import date, datetime
import uuid

from sqlalchemy.exc import IntegrityError

from src.domain.bookings.repositories import BookingRepository
from src.domain.common.models import ScheduledLesson
from src.domain.schedule.periods import UNIVERSITY_TIMEZONE, Period
from src.domain.schedule.repositories import ScheduleRepository
from src.domain.schedule.schemas import (
    BookingCalendarEntry,
    ClassroomCalendar,
    DaySchedule,
    Lesson,
    LessonBrief,
    LessonConflictError,
    LessonList,
    LessonWrite,
    PeriodAvailability,
    RoomAvailability,
    RoomSummary,
    TeachingPeriod,
    TeachingPeriodList,
)
from src.low.database import UnitOfWork
from src.low.exceptions import FieldError, NotFoundException, UserException


class LessonConflictException(UserException):
    def __init__(self, conflicts: list[Lesson]) -> None:
        super().__init__(
            "Аудитория уже занята в это время", status_code=409, code="lesson_conflict"
        )
        self.conflicts = conflicts

    def to_api(self) -> LessonConflictError:
        return LessonConflictError(
            message=self.public_message,
            status_code=self.status_code,
            code="lesson_conflict",
            conflicts=self.conflicts,
        )


class SlotConflictException(UserException):
    def __init__(self) -> None:
        super().__init__(
            "В это время аудитория уже занята", status_code=409, code="slot_conflict"
        )


class ScheduleService:
    def __init__(
        self,
        uow: UnitOfWork,
        repository: ScheduleRepository,
        bookings: BookingRepository,
    ) -> None:
        self.uow = uow
        self.repository = repository
        self.bookings = bookings

    @staticmethod
    def _to_business(lesson: ScheduledLesson) -> Lesson:
        return Lesson(
            id=lesson.id,
            room=RoomSummary.model_validate(lesson.room),
            period=TeachingPeriod.model_validate(lesson.period),
            date=lesson.date,
            starts_at=lesson.starts_at.astimezone(UNIVERSITY_TIMEZONE),
            ends_at=lesson.ends_at.astimezone(UNIVERSITY_TIMEZONE),
            subject=lesson.subject,
            group=lesson.group,
            teacher=lesson.teacher,
        )

    async def periods(self) -> TeachingPeriodList:
        return TeachingPeriodList(
            items=[
                TeachingPeriod.model_validate(period)
                for period in await self.repository.periods()
            ]
        )

    async def lessons(self, day: date | None = None) -> LessonList:
        return LessonList(
            items=[
                self._to_business(lesson)
                for lesson in await self.repository.lessons(day)
            ]
        )

    async def get(self, lesson_id: uuid.UUID) -> Lesson:
        return self._to_business(await self.repository.get(lesson_id))

    async def availability(self, room_id: uuid.UUID, day: date) -> RoomAvailability:
        if await self.repository.published_room(room_id) is None:
            raise NotFoundException("Аудитория не найдена")
        periods = await self.periods()
        lessons = await self.repository.lessons(day, room_id=room_id)
        bookings = await self.bookings.active_on_day(day, room_id=room_id)
        lesson_intervals = [
            (Period(lesson.starts_at, lesson.ends_at), lesson) for lesson in lessons
        ]
        booking_intervals = [
            Period(booking.starts_at, booking.ends_at) for booking in bookings
        ]
        now = datetime.now(UNIVERSITY_TIMEZONE)
        slots = []
        for period in periods.items:
            interval = Period.on_date(day, period.start_time, period.end_time)
            first_lesson = next(
                (
                    lesson
                    for times, lesson in lesson_intervals
                    if interval.overlaps(times)
                ),
                None,
            )
            lesson_brief = None
            if first_lesson is not None:
                status = "lesson"
                lesson_brief = LessonBrief.model_validate(first_lesson)
            elif any(interval.overlaps(times) for times in booking_intervals):
                status = "booking"
            elif interval.starts_at <= now:
                status = "past"
            else:
                status = "free"
            slots.append(
                PeriodAvailability(period=period, status=status, lesson=lesson_brief)
            )
        return RoomAvailability(room_id=room_id, date=day, periods=slots)

    async def schedule(self, day: date) -> DaySchedule:
        periods = await self.periods()
        rooms = await self.repository.rooms()
        lessons = await self.lessons(day)
        lessons_by_room: dict[uuid.UUID, list[Lesson]] = defaultdict(list)
        for lesson in lessons.items:
            lessons_by_room[lesson.room.id].append(lesson)
        bookings_by_room: dict[uuid.UUID, list[BookingCalendarEntry]] = defaultdict(
            list
        )
        for booking in await self.bookings.active_on_day(day):
            bookings_by_room[booking.room_id].append(
                BookingCalendarEntry(
                    id=booking.id,
                    period=TeachingPeriod.model_validate(booking.period),
                    title=booking.title,
                )
            )
        bounds = Period.day(day)
        return DaySchedule(
            date=day,
            timezone=UNIVERSITY_TIMEZONE.key,
            starts_at=bounds.starts_at,
            ends_at=bounds.ends_at,
            periods=periods.items,
            items=[
                ClassroomCalendar(
                    room=RoomSummary.model_validate(room),
                    lessons=lessons_by_room[room.id],
                    bookings=bookings_by_room[room.id],
                )
                for room in rooms
            ],
        )

    async def save(
        self, data: LessonWrite, lesson_id: uuid.UUID | None = None
    ) -> Lesson:
        interval = None
        try:
            async with self.uow:
                lesson = (
                    await self.repository.get(lesson_id, lock=True)
                    if lesson_id
                    else None
                )
                room, period = await self.repository.references(
                    data, previous_room_id=lesson.room_id if lesson else None
                )
                interval = Period.on_date(data.date, period.start_time, period.end_time)
                saved = await self.repository.save(data, room, period, interval, lesson)
                return self._to_business(saved)
        except IntegrityError as exc:
            constraint = getattr(exc.orig.__cause__, "constraint_name", None)
            if constraint == "ex_room_occupancy_overlap" and interval is not None:
                conflicts = await self.repository.conflicts(
                    data.room_id, interval, lesson_id
                )
                if conflicts:
                    raise LessonConflictException(
                        [self._to_business(item) for item in conflicts]
                    ) from exc
                raise SlotConflictException() from exc
            field = {
                "fk_scheduled_lesson_room": "room_id",
                "fk_scheduled_lesson_period": "period_id",
            }.get(constraint)
            if field:
                raise UserException(
                    "Проверьте заполнение полей",
                    errors=[
                        FieldError(field=field, message="Запись справочника не найдена")
                    ],
                ) from exc
            raise

    async def delete(self, lesson_id: uuid.UUID) -> None:
        async with self.uow:
            await self.repository.delete(
                await self.repository.get(lesson_id, lock=True)
            )
