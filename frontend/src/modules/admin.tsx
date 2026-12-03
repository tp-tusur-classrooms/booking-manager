import { useCallback } from 'react';
import { Link, Route, Routes, useParams } from 'react-router';
import { Badge, primaryButton, StatePanel } from '../ui';
import { ClassroomList } from './classrooms/admin-list';
import { classroomsApi, requestStatus, type Classroom } from './classrooms/api';
import { ClassroomCreate } from './classrooms/create';
import { equipmentText, RoomPhoto, roomPlace, roomStatus, seats } from './classrooms/room-view';
import { useRequest } from './classrooms/use-request';
import { UserCreate } from './user-create';

const backLink =
  'inline-flex rounded text-sm leading-5 text-accent outline-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2';

function LoadFailure({ error, retry }: { error: unknown; retry: () => void }) {
  const status = requestStatus(error);
  if (status === 404 || status === 400) {
    return (
      <StatePanel title="Аудитория не найдена" text="Возможно, ссылка устарела. Найдите аудиторию в списке.">
        <Link to="/admin" className={primaryButton}>
          К списку аудиторий
        </Link>
      </StatePanel>
    );
  }
  return (
    <StatePanel alert title="Не удалось загрузить аудиторию" text="Проверьте подключение к интернету и повторите попытку.">
      <button type="button" onClick={retry} className={primaryButton}>
        Повторить
      </button>
    </StatePanel>
  );
}

function PageSkeleton() {
  return (
    <div role="status" className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,760fr)_minmax(0,520fr)]">
      <span className="sr-only">Загружаем аудиторию</span>
      <div aria-hidden="true" className="aspect-[19/8] rounded-2xl bg-illustration motion-safe:animate-pulse" />
      <div aria-hidden="true" className="h-80 rounded-2xl border border-line bg-white motion-safe:animate-pulse" />
    </div>
  );
}

function Details({ room }: { room: Classroom }) {
  const status = roomStatus[room.status];
  const facts = [
    { label: 'Расположение', value: typeof room.floor === 'number' ? roomPlace(room) : `${room.building.name} · этаж не указан` },
    { label: 'Вместимость', value: typeof room.capacity === 'number' ? seats(room.capacity) : 'Не указана' },
    { label: 'Оборудование', value: room.equipment.length > 0 ? equipmentText(room) : 'Не указано' },
    { label: 'Описание', value: room.description ?? 'Не указано' },
  ];

  return (
    <>
      <div className="mt-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[32px] leading-10 font-bold break-words">Аудитория {room.number}</h1>
            <Badge tone={status.tone}>{status.label}</Badge>
          </div>
          <p className="mt-2 text-sm leading-[22px] text-muted">
            {room.status === 'draft' ? 'Черновик не виден в каталоге, пока вы его не опубликуете.' : 'Аудитория видна в каталоге и доступна для бронирования.'}
          </p>
        </div>
        <Link to="edit" className={`${primaryButton} sm:mt-1`}>
          {room.status === 'draft' ? 'Редактировать и опубликовать' : 'Редактировать'}
        </Link>
      </div>
      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,760fr)_minmax(0,520fr)]">
        <RoomPhoto room={room} className="aspect-[19/8] w-full rounded-2xl" />
        <section aria-label="Характеристики" className="rounded-2xl border border-line bg-white p-6 sm:p-8">
          <dl className="flex flex-col gap-6">
            {facts.map((fact) => (
              <div key={fact.label} className="flex flex-col gap-1">
                <dt className="text-xs leading-[18px] text-muted">{fact.label}</dt>
                <dd className="text-sm leading-[22px] break-words">{fact.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </>
  );
}

function ClassroomDetails() {
  const { id = '' } = useParams();
  const load = useCallback((signal: AbortSignal) => classroomsApi.get(id, signal), [id]);
  const { result, retry } = useRequest(load);

  return (
    <>
      <Link to="/admin" className={backLink}>
        К списку аудиторий
      </Link>
      {result.status === 'loading' && <PageSkeleton />}
      {result.status === 'error' && (
        <div className="mt-6">
          <LoadFailure error={result.error} retry={retry} />
        </div>
      )}
      {result.status === 'ready' && <Details room={result.data} />}
    </>
  );
}

function ClassroomEdit() {
  const { id = '' } = useParams();
  const load = useCallback((signal: AbortSignal) => classroomsApi.get(id, signal), [id]);
  const { result, retry } = useRequest(load);
  if (result.status === 'loading') return <PageSkeleton />;
  if (result.status === 'error') return <LoadFailure error={result.error} retry={retry} />;
  return <ClassroomCreate key={id} room={result.data} />;
}

export function AdminPage() {
  return (
    <Routes>
      <Route index element={<ClassroomList />} />
      <Route path="users/new" element={<UserCreate />} />
      <Route path="new" element={<ClassroomCreate />} />
      <Route path=":id" element={<ClassroomDetails />} />
      <Route path=":id/edit" element={<ClassroomEdit />} />
    </Routes>
  );
}
