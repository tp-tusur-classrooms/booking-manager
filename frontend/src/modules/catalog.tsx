import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  FormField,
  inputClass,
  MenuSelect,
  Pagination,
  plural,
  primaryButton,
  secondaryButton,
  StatePanel,
  type MenuOption,
} from '../ui';
import { classroomsApi, type Classroom, type Reference } from './classrooms/api';
import { getClassroomOptions } from './classrooms/create-api';
import { writeRoomQuery, hasConditions, readRoomQuery, type RoomQuery } from './classrooms/query';
import { equipmentText, RoomPhoto, roomSummary } from './classrooms/room-view';
import { useRequest } from './classrooms/use-request';
import { useRoomQuery } from './classrooms/use-room-query';
import { periodTime, scheduleApi, type Period } from './schedule/api';
import { isDate, today } from './schedule/dates';

const PAGE_SIZE = 12;

const grid = 'grid gap-6 sm:grid-cols-2 xl:grid-cols-3';
const panel = 'rounded-2xl border border-line bg-white';

const sorts: MenuOption[] = [
  { value: 'building:asc', label: 'По корпусу' },
  { value: 'number:asc', label: 'По номеру' },
  { value: 'capacity:desc', label: 'Сначала вместительные' },
  { value: 'capacity:asc', label: 'Сначала небольшие' },
];

interface Options {
  buildings: Reference[];
  equipment: Reference[];
  periods: Period[];
}

async function loadOptions(signal: AbortSignal): Promise<Options> {
  const [references, periods] = await Promise.all([getClassroomOptions(signal), scheduleApi.periods(signal)]);
  return { ...references, periods };
}

function useDebounced(value: string, apply: (value: string) => void, delay = 500) {
  const latest = useRef(apply);
  useEffect(() => {
    latest.current = apply;
  });
  useEffect(() => {
    const timer = setTimeout(() => latest.current(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
}

function RoomCard({ room, free }: { room: Classroom; free: boolean }) {
  return (
    <li>
      <Link
        to={`/rooms/${encodeURIComponent(room.id)}`}
        className="flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-white outline-accent hover:border-accent/40 focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <RoomPhoto room={room} className="h-44 w-full" />
        <span className="flex flex-1 flex-col gap-2.5 p-5">
          <span className="text-xl leading-7 font-bold">Аудитория {room.number}</span>
          <span className="text-xs leading-[18px] text-muted">{roomSummary(room)}</span>
          <span className="text-xs leading-[18px] text-muted">{equipmentText(room)}</span>
          {free && (
            <span className="mt-1.5 inline-flex h-[26px] w-fit items-center rounded-full bg-[#e7f3ed] px-3 text-xs text-[#246447]">
              Свободна
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

function CardsSkeleton() {
  return (
    <div role="status" className={grid}>
      <span className="sr-only">Загружаем аудитории</span>
      {[0, 1, 2].map((item) => (
        <div key={item} aria-hidden="true" className="overflow-hidden rounded-2xl border border-line bg-white motion-safe:animate-pulse">
          <div className="h-44 bg-illustration" />
          <div className="flex flex-col gap-3 p-5">
            <div className="h-6 w-2/3 rounded bg-line" />
            <div className="h-3 w-5/6 rounded bg-line" />
            <div className="h-3 w-1/2 rounded bg-line" />
          </div>
        </div>
      ))}
    </div>
  );
}

function SearchPanel({ query, options, onSearch }: { query: RoomQuery; options: Options | null; onSearch: (patch: Partial<RoomQuery>) => void }) {
  const [date, setDate] = useState(query.date || today());
  const [period, setPeriod] = useState(query.period_id);
  const [building, setBuilding] = useState(query.building_id);
  const [error, setError] = useState<string | undefined>();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (period && !isDate(date)) return setError('Укажите дату');
    if (period && date < today()) return setError('Дата уже прошла');
    setError(undefined);
    onSearch({ date: period ? date : '', period_id: period, building_id: building });
  }

  const periodOptions: MenuOption[] = [
    { value: '', label: 'Любое время' },
    ...(options?.periods ?? []).map((item) => ({
      value: item.id,
      label: periodTime(item),
      note: item.id === period ? 'Выбрано' : undefined,
    })),
  ];
  const buildingOptions: MenuOption[] = [
    { value: '', label: 'Все корпуса' },
    ...(options?.buildings ?? []).map((item) => ({ value: item.id, label: item.name })),
  ];

  return (
    <form
      role="search"
      noValidate
      aria-label="Подбор по времени и корпусу"
      onSubmit={submit}
      className={`${panel} mt-8 grid items-start gap-6 p-6 sm:grid-cols-2 lg:grid-cols-[280fr_392fr_280fr_240fr]`}
    >
      <FormField label="Дата" error={error}>
        <input
          type="date"
          value={date}
          min={today()}
          onChange={(event) => {
            setDate(event.target.value);
            setError(undefined);
          }}
          className={inputClass}
        />
      </FormField>
      <FormField label="Учебный период">
        <MenuSelect value={period} options={periodOptions} placeholder="Любое время" onChange={setPeriod} />
      </FormField>
      <FormField label="Корпус">
        <MenuSelect value={building} options={buildingOptions} placeholder="Все корпуса" markSelected={false} onChange={setBuilding} />
      </FormField>
      <button type="submit" className={`${primaryButton} w-full sm:mt-7`}>
        Найти
      </button>
    </form>
  );
}

function FiltersPanel({
  query,
  options,
  optionsFailed,
  onRetryOptions,
  onChange,
  onReset,
}: {
  query: RoomQuery;
  options: Options | null;
  optionsFailed: boolean;
  onRetryOptions: () => void;
  onChange: (patch: Partial<RoomQuery>) => void;
  onReset: () => void;
}) {
  const urlCapacity = query.min_capacity ? String(query.min_capacity) : '';
  const [number, setNumber] = useState(query.q);
  const [capacity, setCapacity] = useState(urlCapacity);
  const [seen, setSeen] = useState({ q: query.q, capacity: urlCapacity });
  if (seen.q !== query.q || seen.capacity !== urlCapacity) {
    setSeen({ q: query.q, capacity: urlCapacity });
    if (number.trim() !== query.q) setNumber(query.q);
    if (capacity.trim() !== urlCapacity) setCapacity(urlCapacity);
  }
  const capacityValid = capacity.trim() === '' || (/^\d+$/.test(capacity.trim()) && Number(capacity) >= 1 && Number(capacity) <= 1000);
  const capacityError = capacityValid ? undefined : /^-|^0+$/.test(capacity.trim()) ? 'Введите положительное число' : 'Введите целое число от 1 до 1000';

  useDebounced(number, (value) => {
    const next = value.trim().slice(0, 20);
    if (next !== query.q) onChange({ q: next });
  });
  useDebounced(capacity, (value) => {
    if (!capacityValid) return;
    const next = value.trim() ? Number(value) : null;
    if (next !== query.min_capacity) onChange({ min_capacity: next });
  });

  function toggle(id: string, checked: boolean) {
    const ids = checked ? [...query.equipment_ids, id] : query.equipment_ids.filter((item) => item !== id);
    onChange({ equipment_ids: ids });
  }

  return (
    <aside aria-labelledby="filters-title" className={`${panel} flex flex-col gap-6 p-6`}>
      <h2 id="filters-title" className="text-xl leading-[26px] font-bold">
        Фильтры
      </h2>
      <FormField label="Номер аудитории">
        <input
          type="search"
          value={number}
          maxLength={20}
          placeholder="Например, 405"
          onChange={(event) => setNumber(event.target.value)}
          className={inputClass}
        />
      </FormField>
      <FormField label="Количество мест" error={capacityError}>
        <input
          type="text"
          inputMode="numeric"
          value={capacity}
          placeholder="Не меньше"
          onChange={(event) => setCapacity(event.target.value)}
          className={inputClass}
        />
      </FormField>
      <div role="group" aria-labelledby="equipment-title" className="flex flex-col gap-6 border-t border-line pt-6">
        <p id="equipment-title" className="text-sm leading-5">
          Оборудование
        </p>
        {optionsFailed ? (
          <p className="text-xs leading-[18px] text-muted">
            Не удалось загрузить список.{' '}
            <button type="button" onClick={onRetryOptions} className="cursor-pointer rounded text-accent underline outline-accent focus-visible:outline-2">
              Повторить
            </button>
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {(options?.equipment ?? []).map((item) => (
              <li key={item.id}>
                <label className="flex cursor-pointer items-center gap-3 text-sm leading-[22px]">
                  <input
                    type="checkbox"
                    checked={query.equipment_ids.includes(item.id)}
                    onChange={(event) => toggle(item.id, event.target.checked)}
                    className="size-[18px] shrink-0 cursor-pointer rounded accent-accent"
                  />
                  {item.name}
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
      <button
        type="button"
        onClick={onReset}
        className="h-11 w-full cursor-pointer rounded-[10px] text-sm leading-5 text-ink outline-accent hover:bg-page focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        Сбросить
      </button>
    </aside>
  );
}

export function CatalogPage() {
  const { query, update, reset } = useRoomQuery();
  const key = writeRoomQuery(query).toString();
  const results = useRef<HTMLElement>(null);

  const { result: optionsResult, retry: retryOptions } = useRequest(loadOptions);
  const options = optionsResult.status === 'ready' ? optionsResult.data : null;

  const load = useCallback(
    async (signal: AbortSignal) => ({ key, page: await classroomsApi.search(readRoomQuery(new URLSearchParams(key)), PAGE_SIZE, signal) }),
    [key],
  );
  const { result, retry } = useRequest(load);
  const ready = result.status === 'ready' ? result.data : null;
  const stale = ready !== null && ready.key !== key;
  const withTime = Boolean(query.date && query.period_id);
  const filtered = hasConditions(query);

  const lastPage = ready ? Math.max(1, Math.ceil(ready.page.total / PAGE_SIZE)) : 1;
  useEffect(() => {
    if (ready && !stale && ready.page.items.length === 0 && ready.page.total > 0 && query.page > lastPage) {
      update({ page: lastPage });
    }
  }, [ready, stale, query.page, lastPage, update]);

  function resetAll() {
    reset();
  }

  function goTo(page: number) {
    update({ page });
    results.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  const sortValue = `${query.sort_by}:${query.sort_order}`;
  const total = ready?.page.total ?? 0;
  const empty = ready !== null && !stale && total === 0;

  return (
    <>
      <h1 className="text-[32px] leading-10 font-bold">Подберите аудиторию</h1>
      <SearchPanel key={`${query.date}|${query.period_id}|${query.building_id}`} query={query} options={options} onSearch={update} />
      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[248px_minmax(0,1fr)]">
        <FiltersPanel
          query={query}
          options={options}
          optionsFailed={optionsResult.status === 'error'}
          onRetryOptions={retryOptions}
          onChange={update}
          onReset={resetAll}
        />
        <section ref={results} aria-labelledby="results-title" aria-busy={result.status === 'loading' || stale} className="scroll-mt-6">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <h2 id="results-title" className="text-xl leading-[26px] font-bold">
              {empty && filtered ? 'Нет подходящих аудиторий' : 'Доступные аудитории'}
            </h2>
            <div className="flex items-center gap-4">
              {ready && (
                <p role="status" className="text-xs leading-[18px] whitespace-nowrap text-muted">
                  {stale ? 'Обновляем…' : `${total} ${plural(total, ['результат', 'результата', 'результатов'])}`}
                </p>
              )}
              <div className="w-60">
                <MenuSelect
                  value={sorts.some((item) => item.value === sortValue) ? sortValue : ''}
                  options={sorts}
                  placeholder="Сортировка"
                  markSelected={false}
                  aria-label="Сортировка"
                  onChange={(value) => {
                    const [sortBy, sortOrder] = value.split(':') as [RoomQuery['sort_by'], RoomQuery['sort_order']];
                    update({ sort_by: sortBy, sort_order: sortOrder });
                  }}
                />
              </div>
            </div>
          </div>
          <div className="mt-6">
            {result.status === 'loading' && !ready && <CardsSkeleton />}
            {result.status === 'error' && (
              <StatePanel alert title="Не удалось загрузить аудитории" text="Проверьте подключение к интернету и повторите попытку.">
                <button type="button" onClick={retry} className={primaryButton}>
                  Повторить
                </button>
              </StatePanel>
            )}
            {ready && result.status !== 'error' &&
              (empty ? (
                filtered ? (
                  <StatePanel
                    title="Попробуйте изменить условия"
                    text={withTime ? 'На выбранное время свободных аудиторий нет.' : 'По выбранным условиям аудиторий нет.'}
                  >
                    <button type="button" onClick={resetAll} className={secondaryButton}>
                      Сбросить фильтры
                    </button>
                  </StatePanel>
                ) : (
                  <StatePanel title="Аудитории пока не добавлены" text="Каталог появится после добавления аудиторий администратором." />
                )
              ) : (
                <div className={stale ? 'opacity-60 transition-opacity motion-reduce:transition-none' : ''}>
                  <ul className={grid}>
                    {ready.page.items.map((room) => (
                      <RoomCard key={room.id} room={room} free={withTime} />
                    ))}
                  </ul>
                  <Pagination page={query.page} total={total} pageSize={PAGE_SIZE} onPage={goTo} />
                </div>
              ))}
          </div>
        </section>
      </div>
    </>
  );
}
