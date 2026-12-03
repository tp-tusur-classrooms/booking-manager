from datetime import date
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from src.domain.common.models import (
    Building,
    Room,
    ScheduledLesson,
    TeachingPeriodTemplate,
)
from src.domain.schedule.periods import Period
from src.domain.schedule.schemas import LessonWrite
from src.low.exceptions import FieldError, NotFoundException, UserException


class ScheduleRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def periods(self) -> list[TeachingPeriodTemplate]:
        return list(
            await self.session.scalars(
                select(TeachingPeriodTemplate).order_by(TeachingPeriodTemplate.order)
            )
        )

    async def rooms(self) -> list[Room]:
        return list(
            await self.session.scalars(
                select(Room)
                .join(Room.building)
                .where(Room.status == "published")
                .options(selectinload(Room.building))
                .order_by(Building.name, Room.number, Room.id)
            )
        )

    async def published_room(
        self, room_id: uuid.UUID, *, lock: bool = False
    ) -> Room | None:
        query = (
            select(Room)
            .where(Room.id == room_id, Room.status == "published")
            .options(selectinload(Room.building))
        )
        if lock:
            # FOR NO KEY UPDATE: сериализует запись занятости, не блокируя FK.
            query = query.with_for_update(key_share=True)
        return await self.session.scalar(query)

    async def period_for_write(
        self, period_id: uuid.UUID
    ) -> TeachingPeriodTemplate | None:
        return await self.session.scalar(
            select(TeachingPeriodTemplate)
            .where(TeachingPeriodTemplate.id == period_id)
            .with_for_update(read=True)
        )

    @staticmethod
    def _loaded() -> tuple:
        return (
            selectinload(ScheduledLesson.room).selectinload(Room.building),
            selectinload(ScheduledLesson.period),
        )

    async def lessons(
        self, day: date | None = None, *, room_id: uuid.UUID | None = None
    ) -> list[ScheduledLesson]:
        query = (
            select(ScheduledLesson)
            .join(ScheduledLesson.room)
            .join(Room.building)
            .options(*self._loaded())
            .order_by(
                ScheduledLesson.date,
                ScheduledLesson.starts_at,
                Building.name,
                Room.number,
                ScheduledLesson.id,
            )
        )
        if day is not None:
            bounds = Period.day(day)
            query = query.where(
                ScheduledLesson.starts_at >= bounds.starts_at,
                ScheduledLesson.starts_at < bounds.ends_at,
            )
        if room_id is not None:
            query = query.where(ScheduledLesson.room_id == room_id)
        return list(await self.session.scalars(query))

    async def get(self, lesson_id: uuid.UUID, *, lock: bool = False) -> ScheduledLesson:
        query = (
            select(ScheduledLesson)
            .where(ScheduledLesson.id == lesson_id)
            .options(*self._loaded())
        )
        if lock:
            query = query.with_for_update()
        lesson = await self.session.scalar(query)
        if lesson is None:
            raise NotFoundException("Занятие не найдено")
        return lesson

    async def references(
        self, data: LessonWrite, *, previous_room_id: uuid.UUID | None
    ) -> tuple[Room, TeachingPeriodTemplate]:
        if previous_room_id is not None and previous_room_id != data.room_id:
            # Встречные переносы должны брать блокировки аудиторий в одном порядке.
            await self.session.execute(
                select(Room.id)
                .where(Room.id.in_((previous_room_id, data.room_id)))
                .order_by(Room.id)
                .with_for_update(key_share=True)
            )
        room = await self.published_room(data.room_id, lock=True)
        period = await self.period_for_write(data.period_id)
        errors = []
        if room is None:
            errors.append(
                FieldError(field="room_id", message="Выберите опубликованную аудиторию")
            )
        if period is None:
            errors.append(
                FieldError(field="period_id", message="Выберите период из справочника")
            )
        if errors:
            raise UserException("Проверьте заполнение полей", errors=errors)
        assert room is not None and period is not None
        return room, period

    async def save(
        self,
        data: LessonWrite,
        room: Room,
        period: TeachingPeriodTemplate,
        interval: Period,
        lesson: ScheduledLesson | None,
    ) -> ScheduledLesson:
        if lesson is None:
            lesson = ScheduledLesson()
        lesson.room = room
        lesson.period = period
        lesson.date = data.date
        lesson.starts_at, lesson.ends_at = interval.starts_at, interval.ends_at
        lesson.subject, lesson.group, lesson.teacher = (
            data.subject,
            data.group,
            data.teacher,
        )
        self.session.add(lesson)
        await self.session.flush()
        await self.session.refresh(lesson, attribute_names=["starts_at", "ends_at"])
        return lesson

    async def conflicts(
        self,
        room_id: uuid.UUID,
        interval: Period,
        exclude_id: uuid.UUID | None,
    ) -> list[ScheduledLesson]:
        query = (
            select(ScheduledLesson)
            .where(
                ScheduledLesson.room_id == room_id,
                ScheduledLesson.starts_at < interval.ends_at,
                ScheduledLesson.ends_at > interval.starts_at,
            )
            .options(*self._loaded())
            .order_by(ScheduledLesson.starts_at, ScheduledLesson.id)
        )
        if exclude_id is not None:
            query = query.where(ScheduledLesson.id != exclude_id)
        return list(await self.session.scalars(query))

    async def delete(self, lesson: ScheduledLesson) -> None:
        await self.session.delete(lesson)
        await self.session.flush()
