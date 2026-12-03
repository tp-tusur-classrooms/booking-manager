import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from src.domain.common.models import Building, Equipment, Room
from src.domain.rooms.schemas import RoomCreate, RoomUpdate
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

    async def list(self, *, include_drafts: bool) -> list[Room]:
        query = (
            select(Room)
            .join(Room.building)
            .options(*self._loaded())
            .order_by(Building.name, Room.number, Room.id)
        )
        if not include_drafts:
            query = query.where(Room.status == "published")
        return list(await self.session.scalars(query))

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
