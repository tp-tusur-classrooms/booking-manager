import { useCallback, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { primaryButton, secondaryButton, StatePanel } from '../../ui';
import { useRequest } from '../classrooms/use-request';
import { periodTime } from '../schedule/api';
import { formatDay } from '../schedule/dates';
import { bookingsApi, type Booking, type BookingSection } from './api';

const sections: { id: BookingSection; label: string }[] = [
  { id: 'upcoming', label: 'Предстоящие' },
  { id: 'past', label: 'Прошедшие' },
  { id: 'cancelled', label: 'Отменённые' },
];

const badges: Record<BookingSection, { label: string; className: string }> = {
  upcoming: { label: 'Подтверждена', className: 'bg-[#e7f3ed] text-[#246447]' },
  past: { label: 'Завершена', className: 'bg-line text-muted' },
  cancelled: { label: 'Отменена', className: 'bg-error-soft text-danger' },
};

const empty: Record<BookingSection, { title: string; text: string }> = {
  upcoming: { title: 'Предстоящих бронирований нет', text: 'Найдите подходящую аудиторию и выберите свободное время.' },
  past: { title: 'Прошедших бронирований нет', text: 'Здесь появятся брони, время которых уже наступило.' },
  cancelled: { title: 'Отменённых бронирований нет', text: 'Здесь появятся брони, которые вы отменили.' },
};

const columns = [
  { label: 'Аудитория', width: 'w-[16%]' },
  { label: 'Занятие', width: 'w-[32%]' },
  { label: 'Дата', width: 'w-[20%]' },
  { label: 'Время', width: 'w-[16%]' },
  { label: 'Статус', width: 'w-[16%]' },
];

const panel = 'rounded-2xl border border-line bg-white';

function readSection(value: string | null): BookingSection {
  return sections.some((section) => section.id === value) ? (value as BookingSection) : 'upcoming';
}

function SectionTabs({ active }: { active: BookingSection }) {
  return (
    <nav aria-label="Разделы бронирований" className="mt-8 -mx-6 overflow-x-auto px-6 lg:mx-0 lg:px-0">
      <ul className="flex w-max gap-2">
        {sections.map((section) => (
          <li key={section.id}>
            <Link
              to={`?section=${section.id}`}
              aria-current={section.id === active ? 'page' : undefined}
              className="inline-flex h-11 min-w-32 items-center justify-center rounded-[10px] border border-transparent px-5 text-sm leading-5 text-ink outline-accent hover:bg-white/70 focus-visible:outline-2 focus-visible:outline-offset-2 aria-[current=page]:border-line aria-[current=page]:bg-white sm:min-w-40"
            >
              {section.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function BookingRow({ booking }: { booking: Booking }) {
  const badge = badges[booking.section];

  return (
    <tr className="align-middle">
      <th scope="row" className="py-6 pr-4 text-left font-normal">
        <span className="block">Ауд. {booking.room.number}</span>
        <span className="mt-1 block truncate text-xs leading-[18px] text-muted">{booking.room.building.name}</span>
      </th>
      <td className="py-6 pr-6 break-words">{booking.title}</td>
      <td className="py-6 pr-4 whitespace-nowrap">{formatDay(booking.date)}</td>
      <td className="py-6 pr-4 whitespace-nowrap">{periodTime(booking.period)}</td>
      <td className="py-6 pr-4">
        <span className={`inline-flex h-[26px] items-center rounded-full px-3 text-xs whitespace-nowrap ${badge.className}`}>
          {badge.label}
        </span>
      </td>
    </tr>
  );
}

function BookingTable({ bookings }: { bookings: Booking[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] table-fixed text-left text-sm leading-[22px]">
        <thead className="border-b border-line text-xs leading-[18px] text-muted">
          <tr>
            {columns.map((column) => (
              <th key={column.label} scope="col" className={`pt-5 pr-4 pb-5 font-normal ${column.width}`}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {bookings.map((booking) => (
            <BookingRow key={booking.id} booking={booking} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TableSkeleton() {
  return (
    <div role="status" className={`${panel} px-6 pt-5 pb-2`}>
      <span className="sr-only">Загружаем бронирования</span>
      <div aria-hidden="true" className="motion-safe:animate-pulse">
        <div className="h-3 w-1/3 rounded bg-line" />
        {[0, 1, 2].map((item) => (
          <div key={item} className="flex items-center gap-6 border-t border-line py-7 first:mt-5">
            <div className="h-4 w-[12%] rounded bg-line" />
            <div className="h-4 w-[28%] rounded bg-line" />
            <div className="h-4 w-[16%] rounded bg-line" />
            <div className="h-4 w-[12%] rounded bg-line" />
            <div className="h-6 w-[12%] rounded-full bg-line" />
          </div>
        ))}
      </div>
    </div>
  );
}

function SectionList({ section }: { section: BookingSection }) {
  const load = useCallback((signal: AbortSignal) => bookingsApi.list(section, 1, signal), [section]);
  const { result, retry } = useRequest(load);
  const [more, setMore] = useState<{ items: Booking[]; page: number }>({ items: [], page: 1 });
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);

  if (result.status === 'loading') return <TableSkeleton />;
  if (result.status === 'error') {
    return (
      <StatePanel alert title="Не удалось загрузить бронирования" text="Проверьте подключение к интернету и повторите попытку.">
        <button type="button" onClick={retry} className={primaryButton}>
          Повторить
        </button>
      </StatePanel>
    );
  }

  const first = result.data;
  if (first.total === 0 || first.items.length === 0) {
    const { title, text } = empty[section];
    return (
      <StatePanel title={title} text={text}>
        {section === 'upcoming' && (
          <Link to="/rooms" className={primaryButton}>
            Найти аудиторию
          </Link>
        )}
      </StatePanel>
    );
  }

  const known = new Set(first.items.map((item) => item.id));
  const bookings = [...first.items, ...more.items.filter((item) => !known.has(item.id))];
  const hasMore = bookings.length < first.total;

  async function showMore() {
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const next = await bookingsApi.list(section, more.page + 1, new AbortController().signal);
      setMore((current) => ({ items: [...current.items, ...next.items], page: next.page }));
    } catch {
      setMoreFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <section aria-label={sections.find((item) => item.id === section)?.label} className={`${panel} px-6 pt-1 pb-2`}>
      <BookingTable bookings={bookings} />
      {hasMore && (
        <div className="flex flex-col items-center gap-3 border-t border-line py-6">
          <p className="text-xs leading-[18px] text-muted">
            Показано {bookings.length} из {first.total}
          </p>
          {moreFailed && (
            <p role="alert" className="text-xs leading-[18px] text-danger">
              Не удалось загрузить следующие брони. Повторите попытку.
            </p>
          )}
          <button type="button" disabled={loadingMore} onClick={() => void showMore()} className={secondaryButton}>
            {loadingMore ? 'Загружаем…' : 'Показать ещё'}
          </button>
        </div>
      )}
    </section>
  );
}

export function BookingsPage() {
  const [params] = useSearchParams();
  const section = readSection(params.get('section'));

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div>
          <h1 className="text-[32px] leading-10 font-bold">Мои бронирования</h1>
          <p className="mt-2 text-sm leading-[22px] text-muted">Ваши занятия и встречи — в одном месте.</p>
        </div>
        <Link to="/rooms" className={`${primaryButton} sm:mt-2.5`}>
          Найти аудиторию
        </Link>
      </div>
      <SectionTabs active={section} />
      <div className="mt-8">
        <SectionList key={section} section={section} />
      </div>
    </>
  );
}
