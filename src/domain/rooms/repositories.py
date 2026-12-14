from datetime import datetime
import uuid

from sqlalchemy import Select, func, literal, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from src.domain.common.models import (
    Building,
    Equipment,
    Room,
    TeachingPeriodTemplate,
    room_equipment,
    room_occupancy,
)
from src.domain.rooms.query import RoomQuery
from src.domain.rooms.schemas import RoomCreate, RoomUpdate
from src.domain.schedule.periods import UNIVERSITY_TIMEZONE, Period
from src.low.exceptions import FieldError, NotFoundException, UserException


class RoomRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def buildings(self) -> list[Building]:
        return list(
            await self.session.scalars(select(Building).order_by(Building.name))
        )

    async def equipment(self) -> list[Equipment]:
        return list(
            await self.session.scalars(select(Equipment).order_by(Equipment.name))
        )

    @staticmethod
    def _loaded() -> tuple:
        return (
            selectinload(Room.building),
            selectinload(Room.equipment),
            selectinload(Room.photo),
        )

    async def _available(self, query: Select, filters: RoomQuery) -> Select:
        if filters.date is None or filters.period_id is None:
            return query
        period = await self.session.get(TeachingPeriodTemplate, filters.period_id)
        if period is None:
            raise UserException(
                "Проверьте параметры запроса",
                errors=[
                    FieldError(
                        field="period_id", message="Выберите период из справочника"
                    )
                ],
            )
        interval = Period.on_date(filters.date, period.start_time, period.end_time)
        if interval.starts_at <= datetime.now(UNIVERSITY_TIMEZONE):
            return query.where(False)
        occupied = (
            select(room_occupancy.c.source_id)
            .where(
                room_occupancy.c.room_id == Room.id,
                room_occupancy.c.starts_at < interval.ends_at,
                room_occupancy.c.ends_at > interval.starts_at,
            )
            .exists()
        )
        return query.where(Room.status == "published", ~occupied)

    async def list(
        self, filters: RoomQuery, *, include_drafts: bool
    ) -> tuple[list[Room], int]:
        query = select(Room).join(Room.building)
        number = func.lower(Room.number.collate("pg_unicode_fast"))
        building = func.lower(Building.name.collate("pg_unicode_fast"))
        status = filters.status if include_drafts else "published"
        if status is not None:
            query = query.where(Room.status == status)
        if filters.q is not None:
            needle = func.lower(literal(filters.q).collate("pg_unicode_fast"))
            query = query.where(func.strpos(number, needle) > 0)
        if filters.building_id is not None:
            query = query.where(Room.building_id == filters.building_id)
        if filters.min_capacity is not None:
            query = query.where(Room.capacity >= filters.min_capacity)
        if filters.equipment_ids:
            equipped = (
                select(room_equipment.c.room_id)
                .where(room_equipment.c.equipment_id.in_(filters.equipment_ids))
                .group_by(room_equipment.c.room_id)
                .having(func.count() == len(filters.equipment_ids))
            )
            query = query.where(Room.id.in_(equipped))
        query = await self._available(query, filters)
        total = (
            await self.session.scalar(
                query.with_only_columns(func.count(), maintain_column_froms=True)
            )
            or 0
        )
        offset = (filters.page - 1) * filters.page_size
        if offset >= total:
            return [], total
        primary = {"building": building, "number": number, "capacity": Room.capacity}[
            filters.sort_by
        ]
        order = primary.desc() if filters.sort_order == "desc" else primary.asc()
        query = (
            query.options(*self._loaded())
            .order_by(order.nulls_last(), building, number, Room.id)
            .offset(offset)
            .limit(filters.page_size)
        )
        return list(await self.session.scalars(query)), total

    async def get(
        self, room_id: uuid.UUID, *, include_drafts: bool, lock: bool = False
    ) -> Room:
        query = select(Room).where(Room.id == room_id).options(*self._loaded())
        if not include_drafts:
            query = query.where(Room.status == "published")
        if lock:
            query = query.with_for_update()
        room = await self.session.scalar(query)
        if room is None:
            raise NotFoundException("Аудитория не найдена")
        return room

    async def apply(self, room: Room, data: RoomCreate | RoomUpdate) -> None:
        changes = data.model_dump(exclude_unset=True)
        building_id = changes.pop("building_id", None)
        equipment_ids = changes.pop("equipment_ids", None)
        errors = []
        building = None
        if building_id is not None:
            building = await self.session.get(Building, building_id)
            if building is None:
                errors.append(
                    FieldError(field="building_id", message="Выберите корпус из списка")
                )
        equipment = None
        if equipment_ids is not None:
            equipment = list(
                await self.session.scalars(
                    select(Equipment)
                    .where(Equipment.id.in_(equipment_ids))
                    .order_by(Equipment.name)
                )
            )
            if len(equipment) != len(equipment_ids):
                errors.append(
                    FieldError(
                        field="equipment_ids", message="Выберите оборудование из списка"
                    )
                )
        if errors:
            raise UserException("Проверьте заполнение полей", errors=errors)
        if building is not None:
            room.building = building
        if equipment is not None:
            room.equipment = equipment
        for field, value in changes.items():
            setattr(room, field, value)
