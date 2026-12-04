import { useCallback, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useFlash } from '../../flash';
import { Badge, ConfirmDialog, Notice, primaryButton, secondaryButton, StatePanel, tertiaryButton, type Tone } from '../../ui';
import { requestStatus } from '../classrooms/api';
import { useRequest } from '../classrooms/use-request';
import { periodTime } from '../schedule/api';
import { formatDay } from '../schedule/dates';
import { bookingsApi, type Booking, type BookingSection } from './api';

const sections: { id: BookingSection; label: string }[] = [
  { id: 'upcoming', label: 'Предстоящие' },
  { id: 'past', label: 'Прошедшие' },
  { id: 'cancelled', label: 'Отменённые' },
];

const badges: Record<BookingSection, { label: string; tone: Tone }> = {
  upcoming: { label: 'Подтверждена', tone: 'success' },
  past: { label: 'Завершена', tone: 'neutral' },
  cancelled: { label: 'Отменена', tone: 'danger' },
};

const empty: Record<BookingSection, { title: string; text: string }> = {
  upcoming: { title: 'Предстоящих бронирований нет', text: 'Найдите подходящую аудиторию и выберите свободное время.' },
  past: { title: 'Прошедших бронирований нет', text: 'Здесь появятся брони, время которых уже наступило.' },
  cancelled: { title: 'Отменённых бронирований нет', text: 'Здесь появятся брони, которые вы отменили.' },
};

const columns = [
  { label: 'Аудитория', width: 'w-[13%]' },
  { label: 'Занятие', width: 'w-[23%]' },
  { label: 'Дата', width: 'w-[15%]' },
  { label: 'Время', width: 'w-[12%]' },
  { label: 'Статус', width: 'w-[13%]' },
  { label: 'Действия', width: 'w-[24%]' },
];

const panel = 'rounded-2xl border border-line bg-white';

function readSection(value: string | null): BookingSection {
  return sections.some((section) => section.id === value) ? (value as BookingSection) : 'upcoming';
}

function when(booking: Booking) {
  return `${formatDay(booking.date)} · ${periodTime(booking.period)}`;
}

function SectionTabs({ active, onSelect }: { active: BookingSection; onSelect: () => void }) {
  return (
    <nav aria-label="Разделы бронирований" className="mt-8 -mx-6 overflow-x-auto px-6 lg:mx-0 lg:px-0">
      <ul className="flex w-max gap-2">
        {sections.map((section) => (
          <li key={section.id}>
            <Link
              to={`?section=${section.id}`}
              onClick={onSelect}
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

type CancelHandler = (booking: Booking) => void;

function BookingActions({ booking, onCancel }: { booking: Booking; onCancel: CancelHandler }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Link
        to={`/bookings/${encodeURIComponent(booking.id)}/edit`}
        aria-label={`Изменить бронь: ауд. ${booking.room.number}, ${when(booking)}`}
        className={`${secondaryButton} px-[18px]`}
      >
        Изменить
      </Link>
      <button
        type="button"
        onClick={() => onCancel(booking)}
        aria-label={`Отменить бронь: ауд. ${booking.room.number}, ${when(booking)}`}
        className={tertiaryButton}
      >
        Отменить
      </button>
    </div>
  );
}

function BookingRow({ booking, onCancel }: { booking: Booking; onCancel: CancelHandler }) {
  const badge = badges[booking.section];

  return (
    <tr className="align-middle">
      <th scope="row" className="py-6 pr-4 text-left font-normal">
        <span className="block break-words">Ауд. {booking.room.number}</span>
        <span className="mt-1 block text-xs leading-[18px] break-words text-muted">{booking.room.building.name}</span>
      </th>
      <td className="py-6 pr-6 break-words">{booking.title}</td>
      <td className="py-6 pr-4 whitespace-nowrap">{formatDay(booking.date)}</td>
      <td className="py-6 pr-4 whitespace-nowrap">{periodTime(booking.period)}</td>
      <td className="py-6 pr-4">
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </td>
      <td className="py-4">
        {booking.section === 'upcoming' ? (
          <BookingActions booking={booking} onCancel={onCancel} />
        ) : (
          <span aria-label="Действия недоступны" className="text-muted">
            —
          </span>
        )}
      </td>
    </tr>
  );
}

function BookingCard({ booking, onCancel }: { booking: Booking; onCancel: CancelHandler }) {
  const badge = badges[booking.section];

  return (
    <li className="flex flex-col gap-4 py-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-sm leading-[22px] break-words">{booking.title}</p>
          <p className="text-xs leading-[18px] break-words text-muted">
            Ауд. {booking.room.number} · {booking.room.building.name}
          </p>
          <p className="text-xs leading-[18px] text-muted">{when(booking)}</p>
        </div>
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </div>
      {booking.section === 'upcoming' && <BookingActions booking={booking} onCancel={onCancel} />}
    </li>
  );
}

function BookingTable({ bookings, onCancel }: { bookings: Booking[]; onCancel: CancelHandler }) {
  return (
    <>
      <ul aria-label="Бронирования" className="divide-y divide-line xl:hidden">
        {bookings.map((booking) => (
          <BookingCard key={booking.id} booking={booking} onCancel={onCancel} />
        ))}
      </ul>
      <div className="hidden xl:block">
      <table className="w-full table-fixed text-left text-sm leading-[22px]">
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
            <BookingRow key={booking.id} booking={booking} onCancel={onCancel} />
          ))}
        </tbody>
      </table>
      </div>
    </>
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

function cancelError(error: unknown) {
  const status = requestStatus(error);
  if (status === 409) return 'Время брони уже наступило, отменить её нельзя.';
  if (status === 404) return 'Бронь не найдена. Обновите список.';
  return 'Не удалось отменить бронь. Проверьте подключение и повторите попытку.';
}

function CancelDialog({
  booking,
  onClose,
  onCancelled,
}: {
  booking: Booking | null;
  onClose: (changed: boolean) => void;
  onCancelled: (booking: Booking) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; changed: boolean } | null>(null);

  function close() {
    const changed = error?.changed ?? false;
    setError(null);
    onClose(changed);
  }

  async function confirm() {
    if (!booking) return;
    setBusy(true);
    setError(null);
    try {
      await bookingsApi.cancel(booking.id);
      onCancelled(booking);
    } catch (reason) {
      const status = requestStatus(reason);
      setError({ text: cancelError(reason), changed: status === 409 || status === 404 });
    } finally {
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      open={booking !== null}
      title="Отменить бронирование?"
      cancelLabel="Оставить бронь"
      confirmLabel={busy ? 'Отменяем…' : 'Отменить бронь'}
      busy={busy}
      onCancel={close}
      onConfirm={() => void confirm()}
    >
      {booking && (
        <div className="flex flex-col">
          <p className="text-sm leading-[22px]">
            Аудитория {booking.room.number} · {booking.room.building.name}
          </p>
          <p className="mt-3 text-sm leading-[22px] text-muted">{when(booking)}</p>
          <p className="mt-3 text-sm leading-[22px] break-words">{booking.title}</p>
          <p className="mt-6 border-t border-line pt-6 text-sm leading-[22px] text-muted">
            После отмены время станет доступно другим пользователям. Бронь сохранится в истории.
          </p>
          {error && (
            <div className="mt-5">
              <Notice title="Бронь не отменена" text={error.text} />
            </div>
          )}
        </div>
      )}
    </ConfirmDialog>
  );
}

function SectionList({ section, onCancelled }: { section: BookingSection; onCancelled: (booking: Booking) => void }) {
  const load = useCallback((signal: AbortSignal) => bookingsApi.list(section, 1, signal), [section]);
  const { result, retry } = useRequest(load);
  const [more, setMore] = useState<{ items: Booking[]; page: number }>({ items: [], page: 1 });
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [cancelling, setCancelling] = useState<Booking | null>(null);

  function reload() {
    setMore({ items: [], page: 1 });
    setMoreFailed(false);
    retry();
  }

  const dialog = (
    <CancelDialog
      booking={cancelling}
      onClose={(changed) => {
        setCancelling(null);
        if (changed) reload();
      }}
      onCancelled={(booking) => {
        setCancelling(null);
        onCancelled(booking);
      }}
    />
  );

  if (result.status === 'loading') return <TableSkeleton />;
  if (result.status === 'error') {
    return (
      <StatePanel alert title="Не удалось загрузить бронирования" text="Проверьте подключение к интернету и повторите попытку.">
        <button type="button" onClick={reload} className={primaryButton}>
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
      <BookingTable bookings={bookings} onCancel={setCancelling} />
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
      {dialog}
    </section>
  );
}

export function BookingsPage() {
  const [params, setParams] = useSearchParams();
  const section = readSection(params.get('section'));
  const [notice, setNotice] = useFlash();

  function cancelled(booking: Booking) {
    setNotice({
      title: 'Бронь отменена',
      text: `Аудитория ${booking.room.number} · ${when(booking)} снова доступна.`,
    });
    setParams({ section: 'cancelled' });
  }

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
      {notice && (
        <div className="mt-8">
          <Notice tone="success" title={notice.title} text={notice.text} />
        </div>
      )}
      <SectionTabs active={section} onSelect={() => setNotice(null)} />
      <div className="mt-8">
        <SectionList key={section} section={section} onCancelled={cancelled} />
      </div>
    </>
  );
}
