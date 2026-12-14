from typing import Annotated, Literal, Self
import uuid

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)
from pydantic.json_schema import SkipJsonSchema

RoomNumber = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)
]
RoomFloor = Annotated[int, Field(strict=True, ge=-5, le=50)]
RoomCapacity = Annotated[int, Field(strict=True, ge=1, le=1000)]
RoomStatus = Literal["draft", "published"]


def unique_equipment(value: list[uuid.UUID]) -> list[uuid.UUID]:
    if len(value) != len(set(value)):
        raise ValueError("Оборудование не должно повторяться")
    return value


EquipmentIds = Annotated[
    list[uuid.UUID],
    AfterValidator(unique_equipment),
    Field(json_schema_extra={"uniqueItems": True}),
]


class Reference(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str


class ReferenceList(BaseModel):
    items: list[Reference]


class RoomFields(BaseModel):
    model_config = ConfigDict(extra="forbid")

    floor: RoomFloor | None = None
    capacity: RoomCapacity | None = None
    equipment_ids: EquipmentIds = Field(default_factory=list)
    description: str | None = Field(default=None, max_length=1000)


class RoomCreate(RoomFields):
    number: RoomNumber
    building_id: uuid.UUID


class RoomUpdate(RoomFields):
    model_config = ConfigDict(json_schema_extra={"minProperties": 1})

    number: RoomNumber | SkipJsonSchema[None] = None
    building_id: uuid.UUID | SkipJsonSchema[None] = None

    @field_validator("number", "building_id")
    @classmethod
    def reject_null_identity(cls, value: str | uuid.UUID | None) -> str | uuid.UUID:
        if value is None:
            raise ValueError("Обязательное поле нельзя очистить")
        return value

    @model_validator(mode="after")
    def require_changes(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("Укажите хотя бы одно поле для изменения")
        return self


class Room(BaseModel):
    id: uuid.UUID
    number: str
    building: Reference
    floor: RoomFloor | None
    capacity: RoomCapacity | None
    equipment: list[Reference]
    description: str | None
    photo_url: str | None
    status: RoomStatus


class RoomList(BaseModel):
    items: list[Room]
    page: int
    page_size: int
    total: int
