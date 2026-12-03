import logging
import uuid

from fastapi import UploadFile
from sqlalchemy.exc import IntegrityError

from src.domain.common import models
from src.domain.file.repositories import FileRepository
from src.domain.rooms.photos import prepare_photo
from src.domain.rooms.query import RoomQuery
from src.domain.rooms.repositories import RoomRepository
from src.domain.rooms.schemas import (
    Reference,
    ReferenceList,
    Room,
    RoomCreate,
    RoomList,
    RoomUpdate,
)
from src.low.database import UnitOfWork
from src.low.exceptions import FieldError, ForbiddenException, UserException

logger = logging.getLogger(__name__)


class RoomService:
    def __init__(
        self,
        uow: UnitOfWork,
        room_repository: RoomRepository,
        file_repository: FileRepository,
        public_url: str,
    ) -> None:
        self.uow = uow
        self.repository = room_repository
        self.files = file_repository
        self.public_url = public_url.rstrip("/")

    def _to_business(self, room: models.Room) -> Room:
        photo_url = None
        if room.photo:
            photo_url = "/".join(
                (self.public_url, room.photo.sub_folder, room.photo.stored_filename)
            )
        return Room(
            id=room.id,
            number=room.number,
            building=Reference.model_validate(room.building),
            floor=room.floor,
            capacity=room.capacity,
            equipment=[Reference.model_validate(item) for item in room.equipment],
            description=room.description,
            photo_url=photo_url,
            status=room.status,
        )

    @staticmethod
    def _validate_publication(room: models.Room) -> None:
        # Номер и корпус проверяются при каждом сохранении и обязательны в БД.
        errors = [
            FieldError(field=field, message="Поле обязательно для публикации")
            for field in ("floor", "capacity")
            if getattr(room, field) is None
        ]
        if errors:
            raise UserException("Проверьте заполнение полей", errors=errors)

    async def buildings(self) -> ReferenceList:
        return ReferenceList(
            items=[
                Reference.model_validate(item)
                for item in await self.repository.buildings()
            ]
        )

    async def equipment(self) -> ReferenceList:
        return ReferenceList(
            items=[
                Reference.model_validate(item)
                for item in await self.repository.equipment()
            ]
        )

    async def list(self, query: RoomQuery, *, include_drafts: bool) -> RoomList:
        if query.status is not None and not include_drafts:
            raise ForbiddenException("Фильтр по статусу доступен только администратору")
        rooms, total = await self.repository.list(query, include_drafts=include_drafts)
        return RoomList(
            items=[self._to_business(room) for room in rooms],
            total=total,
            page=query.page,
            page_size=query.page_size,
        )

    async def get(self, room_id: uuid.UUID, *, include_drafts: bool) -> Room:
        return self._to_business(
            await self.repository.get(room_id, include_drafts=include_drafts)
        )

    async def save(
        self, data: RoomCreate | RoomUpdate, room_id: uuid.UUID | None = None
    ) -> Room:
        try:
            async with self.uow:
                room = (
                    await self.repository.get(room_id, include_drafts=True, lock=True)
                    if room_id is not None
                    else models.Room(status="draft", equipment=[], photo=None)
                )
                await self.repository.apply(room, data)
                if room.status == "published":
                    self._validate_publication(room)
                self.repository.session.add(room)
                await self.uow.flush()
                return self._to_business(room)
        except IntegrityError as exc:
            constraint = getattr(exc.orig.__cause__, "constraint_name", None)
            if constraint == "uq_room_building_number":
                raise UserException(
                    "Аудитория с таким номером уже есть в этом корпусе",
                    status_code=409,
                    code="room_number_taken",
                    errors=[
                        FieldError(
                            field="number", message="Номер уже занят в этом корпусе"
                        )
                    ],
                ) from exc
            if constraint == "ck_room_booking_capacity":
                message = "Вместимость меньше числа участников будущей брони"
                raise UserException(
                    message,
                    status_code=409,
                    code="room_capacity_conflict",
                    errors=[FieldError(field="capacity", message=message)],
                ) from exc
            raise

    async def publish(self, room_id: uuid.UUID) -> Room:
        async with self.uow:
            room = await self.repository.get(room_id, include_drafts=True, lock=True)
            self._validate_publication(room)
            room.status = "published"
            return self._to_business(room)

    async def _remove_file(self, filename: str) -> None:
        try:
            await self.files.delete("rooms", filename)
        except OSError:
            logger.warning("Не удалось удалить фотографию %s", filename, exc_info=True)

    async def upload_photo(
        self, room_id: uuid.UUID, owner_id: uuid.UUID, file: UploadFile
    ) -> Room:
        stored_name = None
        previous = None
        try:
            async with self.uow:
                room = await self.repository.get(
                    room_id, include_drafts=True, lock=True
                )
                content, extension = await prepare_photo(file)
                stored_name = f"{uuid.uuid4().hex}{extension}"
                await self.files.save("rooms", stored_name, content)
                previous = room.photo
                room.photo = models.File(
                    user_id=owner_id,
                    sub_folder="rooms",
                    original_filename=(file.filename or "photo")[:255],
                    stored_filename=stored_name,
                    size=len(content),
                )
                await self.repository.session.flush()
                if previous:
                    await self.repository.session.delete(previous)
                    await self.repository.session.flush()
                result = self._to_business(room)
        except BaseException:
            # Удаляем незакоммиченный файл также при отмене запроса.
            if stored_name:
                await self._remove_file(stored_name)
            raise
        if previous:
            await self._remove_file(previous.stored_filename)
        return result
