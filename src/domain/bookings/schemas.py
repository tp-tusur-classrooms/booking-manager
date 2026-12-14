from datetime import date, datetime
from typing import Annotated, Literal
import uuid

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from src.domain.schedule.schemas import (
    CalendarDate,
    LessonName,
    RoomSummary,
    TeachingPeriod,
)

BookingStatus = Literal["active", "cancelled"]
BookingSection = Literal["upcoming", "past", "cancelled"]
Participants = Annotated[int, Field(strict=True, ge=1, le=1000)]
Comment = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]


class BookingWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")

    room_id: uuid.UUID
    date: CalendarDate
    period_id: uuid.UUID
    title: LessonName
    participants: Participants
    comment: Comment | None = None

    @field_validator("comment")
    @classmethod
    def empty_comment(cls, value: str | None) -> str | None:
        return value or None


class Booking(BaseModel):
    id: uuid.UUID
    owner_id: uuid.UUID
    room: RoomSummary
    period: TeachingPeriod
    date: date
    starts_at: datetime
    ends_at: datetime
    title: str
    participants: Participants
    comment: str | None
    status: BookingStatus
    section: BookingSection


SortOrder = Literal["asc", "desc"]


class BookingList(BaseModel):
    items: list[Booking]
    page: int
    page_size: int
    total: int
