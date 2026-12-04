import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useFlash } from '../../flash';
import {
  Badge,
  FormField,
  inputClass,
  MenuSelect,
  Notice,
  Pagination,
  plural,
  primaryButton,
  secondaryButton,
  StatePanel,
  tertiaryButton,
  type MenuOption,
} from '../../ui';
import { classroomsApi, type Classroom } from './api';
import { getClassroomOptions } from './create-api';
import { roomPlace, roomStatus, seats } from './room-view';
import { hasConditions, readRoomQuery, writeRoomQuery, type RoomQuery, type SortBy } from './query';
import { useRequest } from './use-request';
import { useDebounced, useRoomQuery } from './use-room-query';

const PAGE_SIZE = 20;

const columns: { label: string; width: string; sort?: SortBy }[] = [
  { label: 'Аудитория', width: 'w-[13%]', sort: 'number' },
  { label: 'Расположение', width: 'w-[15%]', sort: 'building' },
  { label: 'Мест', width: 'w-[8%]', sort: 'capacity' },
  { label: 'Оборудование', width: 'w-[27%]' },
  { label: 'Статус', width: 'w-[15%]' },
  { label: 'Действия', width: 'w-[22%]' },
];

const statuses: MenuOption[] = [
  { value: '', label: 'Все статусы' },
  { value: 'published', label: 'Опубликованные' },
  { value: 'draft', label: 'Черновики' },
];

const sorts: MenuOption[] = [
  { value: 'building:asc', label: 'По корпусу' },
  { value: 'number:asc', label: 'По номеру' },
  { value: 'capacity:desc', label: 'Сначала вместительные' },
  { value: 'capacity:asc', label: 'Сначала небольшие' },
];

function equipmentList(room: Classroom) {
  const names = room.equipment.map(({ name }, index) => (index === 0 ? name : name.charAt(0).toLowerCase() + name.slice(1)));
  return names.join(', ') || 'Не указано';
}

function SortIcon({ direction }: { direction: 'asc' | 'desc' | null }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" className={`size-3 shrink-0 ${direction ? 'text-ink' : 'text-line'}`}>
      <path d="M3 4.5L6 1.5l3 3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" opacity={direction === 'desc' ? 0.3 : 1} />
      <path d="M3 7.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" opacity={direction === 'asc' ? 0.3 : 1} />
    </svg>
  );
}

function Filters({
  query,
  buildings,
  onChange,
  onReset,
}: {
  query: RoomQuery;
  buildings: MenuOption[];
  onChange: (patch: Partial<RoomQuery>) => void;
  onReset: () => void;
}) {
  const [number, setNumber] = useState(query.q);
  const [seen, setSeen] = useState(query.q);
  if (seen !== query.q) {
    setSeen(query.q);
    if (number.trim() !== query.q) setNumber(query.q);
  }

  useDebounced(number, (value) => {
    const next = value.trim().slice(0, 20);
    if (next !== query.q) onChange({ q: next });
  });

  return (
    <div role="search" aria-label="Поиск аудиторий" className="grid items-start gap-6 sm:grid-cols-2 lg:grid-cols-[minmax(0,520px)_minmax(0,280px)_minmax(0,280px)_auto]">
      <FormField label="Поиск по номеру" className="sm:col-span-2 lg:col-span-1">
        <input
          type="search"
          value={number}
          maxLength={20}
          placeholder="Найти аудиторию"
          onChange={(event) => setNumber(event.target.value)}
          className={inputClass}
        />
      </FormField>
      <FormField label="Корпус">
        <MenuSelect
          value={query.building_id}
          options={[{ value: '', label: 'Все корпуса' }, ...buildings]}
          placeholder="Все корпуса"
          markSelected={false}
          onChange={(value) => onChange({ building_id: value })}
        />
      </FormField>
      <FormField label="Статус">
        <MenuSelect
          value={query.status}
          options={statuses}
          placeholder="Все статусы"
          markSelected={false}
          onChange={(value) => onChange({ status: value as RoomQuery['status'] })}
        />
      </FormField>
      <FormField label="Сортировка" className="lg:hidden">
        <MenuSelect
          value={sorts.some((item) => item.value === `${query.sort_by}:${query.sort_order}`) ? `${query.sort_by}:${query.sort_order}` : ''}
          options={sorts}
          placeholder="Сортировка"
          markSelected={false}
          onChange={(value) => {
            const [sortBy, sortOrder] = value.split(':') as [RoomQuery['sort_by'], RoomQuery['sort_order']];
            onChange({ sort_by: sortBy, sort_order: sortOrder });
          }}
        />
      </FormField>
      {hasConditions(query) && (
        <button
          type="button"
          onClick={onReset}
          className={`${tertiaryButton} justify-self-start sm:-ml-4 lg:mt-[30px] lg:ml-0`}
        >
          Сбросить
        </button>
      )}
    </div>
  );
}

function RoomCard({ room }: { room: Classroom }) {
  const status = roomStatus[room.status];
  return (
    <li className="flex flex-col gap-4 py-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-sm leading-[22px] break-words">Ауд. {room.number}</p>
          <p className="text-xs leading-[18px] break-words text-muted">
            {roomPlace(room)} · {typeof room.capacity === 'number' ? seats(room.capacity) : 'мест не указано'}
          </p>
          <p className="text-xs leading-[18px] break-words text-muted">{equipmentList(room)}</p>
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      <Link to={encodeURIComponent(room.id)} aria-label={`Посмотреть аудиторию ${room.number}`} className={`${secondaryButton} w-fit px-[18px]`}>
        Посмотреть
      </Link>
    </li>
  );
}

function RoomsTable({ rooms, query, onSort }: { rooms: Classroom[]; query: RoomQuery; onSort: (sort: SortBy) => void }) {
  return (
    <>
    <ul aria-label="Аудитории" className="divide-y divide-line lg:hidden">
      {rooms.map((room) => (
        <RoomCard key={room.id} room={room} />
      ))}
    </ul>
    <div className="hidden lg:block">
      <table className="w-full table-fixed text-left text-sm leading-[22px]">
        <thead className="border-b border-line text-xs leading-[18px] text-muted">
          <tr>
            {columns.map((column) => {
              const active = column.sort && query.sort_by === column.sort;
              const direction = active ? query.sort_order : null;
              return (
                <th
                  key={column.label}
                  scope="col"
                  aria-sort={direction === 'asc' ? 'ascending' : direction === 'desc' ? 'descending' : undefined}
                  className={`py-3 pr-4 font-normal ${column.width}`}
                >
                  {column.sort ? (
                    <button
                      type="button"
                      onClick={() => column.sort && onSort(column.sort)}
                      className={`-mx-1 inline-flex cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 outline-accent hover:text-ink focus-visible:outline-2 ${active ? 'text-ink' : ''}`}
                    >
                      {column.label}
                      <SortIcon direction={direction} />
                    </button>
                  ) : (
                    column.label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rooms.map((room) => (
            <tr key={room.id}>
              <th scope="row" className="h-[84px] pr-4 font-normal break-words">
                Ауд. {room.number}
              </th>
              <td className="pr-4">{roomPlace(room)}</td>
              <td className="pr-4">{typeof room.capacity === 'number' ? room.capacity : '—'}</td>
              <td className="pr-4">{equipmentList(room)}</td>
              <td className="pr-4">
                <Badge tone={roomStatus[room.status].tone}>{roomStatus[room.status].label}</Badge>
              </td>
              <td>
                <Link
                  to={encodeURIComponent(room.id)}
                  aria-label={`Посмотреть аудиторию ${room.number}`}
                  className={`${secondaryButton} px-[18px]`}
                >
                  Посмотреть
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

function TableSkeleton() {
  return (
    <div role="status" className="mt-6">
      <span className="sr-only">Загружаем аудитории</span>
      <div aria-hidden="true" className="motion-safe:animate-pulse">
        <div className="h-3 w-1/2 rounded bg-line" />
        {[0, 1, 2].map((item) => (
          <div key={item} className="mt-6 flex items-center gap-6 border-t border-line pt-8 pb-2">
            <div className="h-4 w-[10%] rounded bg-line" />
            <div className="h-4 w-[14%] rounded bg-line" />
            <div className="h-4 w-[5%] rounded bg-line" />
            <div className="h-4 w-[24%] rounded bg-line" />
            <div className="h-6 w-[10%] rounded-full bg-line" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ClassroomList() {
  const [flash] = useFlash();
  const { query, update, reset } = useRoomQuery();
  const key = writeRoomQuery(query).toString();

  const { result: options } = useRequest(getClassroomOptions);
  const buildings = options.status === 'ready' ? options.data.buildings.map((item) => ({ value: item.id, label: item.name })) : [];

  const load = useCallback(
    async (signal: AbortSignal) => ({ key, page: await classroomsApi.search(readRoomQuery(new URLSearchParams(key)), PAGE_SIZE, signal) }),
    [key],
  );
  const { result, retry } = useRequest(load);
  const ready = result.status === 'ready' ? result.data : null;
  const stale = ready !== null && ready.key !== key;
  const total = ready?.page.total ?? 0;
  const filtered = hasConditions(query);
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));

  useEffect(() => {
    if (ready && !stale && ready.page.items.length === 0 && total > 0 && query.page > lastPage) update({ page: lastPage });
  }, [ready, stale, total, query.page, lastPage, update]);

  function sortBy(column: SortBy) {
    const order = query.sort_by === column && query.sort_order === 'asc' ? 'desc' : 'asc';
    update({ sort_by: column, sort_order: order });
  }

  return (
    <>
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[32px] leading-10 font-bold">Управление аудиториями</h1>
          <p className="mt-2 text-sm leading-[22px] text-muted">Каталог помещений и доступность для бронирования.</p>
        </div>
        <div className="flex flex-wrap gap-3 sm:mt-3">
          <Link to="users/new" className={secondaryButton}>Создать пользователя</Link>
          <Link to="new" className={primaryButton}>Добавить аудиторию</Link>
        </div>
      </div>
      {flash && (
        <div className="mb-8">
          <Notice tone="success" title={flash.title} text={flash.text} />
        </div>
      )}
      <section aria-label="Список аудиторий" aria-busy={result.status === 'loading' || stale} className="rounded-2xl border border-line bg-white p-6">
        <Filters query={query} buildings={buildings} onChange={update} onReset={reset} />
        {ready && !stale && total > 0 && (
          <p role="status" className="mt-6 text-xs leading-[18px] text-muted">
            {filtered ? 'Найдено' : 'Всего'} {total} {plural(total, ['аудитория', 'аудитории', 'аудиторий'])}
          </p>
        )}
        {result.status === 'loading' && !ready && <TableSkeleton />}
        {result.status === 'error' && (
          <div className="mt-6">
            <StatePanel alert title="Не удалось загрузить аудитории" text="Проверьте подключение к интернету и повторите попытку.">
              <button type="button" onClick={retry} className={primaryButton}>
                Повторить
              </button>
            </StatePanel>
          </div>
        )}
        {ready && result.status !== 'error' &&
          (total === 0 && !stale ? (
            filtered ? (
              <div className="py-16 text-center">
                <h2 className="text-[22px] leading-[30px] font-bold">Ничего не найдено</h2>
                <p className="mt-4 text-sm leading-[22px] text-muted">Измените номер, корпус или статус.</p>
                <button type="button" onClick={reset} className={`${secondaryButton} mt-6`}>
                  Сбросить фильтры
                </button>
              </div>
            ) : (
              <p className="mt-6">Список пока пуст. Добавьте первую аудиторию.</p>
            )
          ) : (
            <div className={`mt-2 ${stale ? 'opacity-60' : ''}`}>
              {stale && (
                <p role="status" className="sr-only">
                  Обновляем список
                </p>
              )}
              <RoomsTable rooms={ready.page.items} query={query} onSort={sortBy} />
              <Pagination page={query.page} total={total} pageSize={PAGE_SIZE} onPage={(page) => update({ page })} />
            </div>
          ))}
      </section>
    </>
  );
}
