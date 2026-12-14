from typing import Literal, Self
import uuid

from pydantic import BaseModel, Field, model_validator

from src.domain.rooms.schemas import EquipmentIds, RoomNumber, RoomStatus
from src.domain.schedule.schemas import CalendarDate


class RoomQuery(BaseModel):
    q: RoomNumber | None = None
    building_id: uuid.UUID | None = None
    min_capacity: int | None = Field(default=None, ge=1, le=1000)
    equipment_ids: EquipmentIds = Field(default_factory=list)
    date: CalendarDate | None = None
    period_id: uuid.UUID | None = None
    status: RoomStatus | None = None
    sort_by: Literal["number", "building", "capacity"] = "building"
    sort_order: Literal["asc", "desc"] = "asc"
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)

    @model_validator(mode="after")
    def require_date_and_period(self) -> Self:
        if (self.date is None) != (self.period_id is None):
            raise ValueError("Укажите дату и учебный период вместе")
        return self
