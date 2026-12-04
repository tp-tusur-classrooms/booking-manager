import { isAxiosError } from 'axios';
import { useCallback, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { ApiError } from '../../api';
import { FormField, inputClass, MenuSelect, Notice, primaryButton, secondaryButton, StatePanel, textareaClass, type MenuOption } from '../../ui';
import { requestStatus, type Classroom } from '../classrooms/api';
import { equipmentText, RoomPhoto, roomSummary, seats } from '../classrooms/room-view';
import { useRequest } from '../classrooms/use-request';
import { periodTime, scheduleApi, type Period } from '../schedule/api';
import { formatDayWeekday, isDate, today } from '../schedule/dates';
import { bookingsApi, type Booking, type PeriodAvailability, type RoomAvailability } from './api';
import type { Flash } from '../../flash';

type Field = 'room_id' | 'date' | 'period_id' | 'title' | 'participants' | 'comment';

interface Values {
  room_id: string;
  date: string;
  period_id: string;
  title: string;
  participants: string;
  comment: string;
}

type Errors = Partial<Record<Field, string>>;

interface Problem {
  title: string;
  text: string;
}

interface EditData {
  booking: Booking;
  rooms: Classroom[];
  periods: Period[];
}

const slotNotes: Record<PeriodAvailability['status'], string> = {
  free: 'Свободно',
  lesson: 'Учебное занятие',
  booking: 'Занято бронью',
  past: 'Прошло',
};

const back = '/bookings';

const conflictProblem: Problem = { title: 'Выбранное время уже занято', text: 'Выберите другой учебный период или аудиторию.' };

function minutes(time: string) {
  const [hours, mins] = time.split(':').map(Number);
  return hours * 60 + mins;
}

function duration(period: Period) {
  const total = minutes(period.end_time) - minutes(period.start_time);
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return [hours ? `${hours} ч` : '', rest ? `${rest} мин` : ''].filter(Boolean).join(' ');
}

function roomLabel(room: Classroom) {
  const building = room.building.name.charAt(0).toLowerCase() + room.building.name.slice(1);
  return `${room.number} · ${building} · ${seats(room.capacity)}`;
}

function isOwnSlot(booking: Booking, roomId: string, date: string, periodId: string) {
  return roomId === booking.room.id && date === booking.date && periodId === booking.period.id;
}

function periodOptions(booking: Booking, periods: Period[], values: Values, availability: RoomAvailability | null): MenuOption[] {
  if (!availability) {
    return periods.map((period) => ({
      value: period.id,
      label: periodTime(period),
      note: period.id === values.period_id ? 'Выбрано' : undefined,
    }));
  }
  return availability.periods.map((slot) => {
    const free = slot.status === 'free' || isOwnSlot(booking, values.room_id, values.date, slot.period.id);
    const note = slot.period.id === values.period_id ? 'Выбрано' : free ? slotNotes.free : (slotNotes[slot.status] ?? 'Недоступно');
    return { value: slot.period.id, label: periodTime(slot.period), note, disabled: !free };
  });
}

function roomOptions(booking: Booking, rooms: Classroom[], values: Values, freeIds: Set<string> | null): MenuOption[] {
  return rooms.map((room) => {
    let suffix = '';
    if (room.id === values.room_id) suffix = ' · выбрана';
    else if (freeIds) {
      const free = freeIds.has(room.id) || isOwnSlot(booking, room.id, values.date, values.period_id);
      suffix = free ? ' · свободна' : ' · занята';
    }
    return { value: room.id, label: `${roomLabel(room)}${suffix}`, display: roomLabel(room) };
  });
}

function validate(values: Values, room: Classroom | undefined, blocked: boolean): Errors {
  const errors: Errors = {};
  const participants = Number(values.participants);
  if (!room) errors.room_id = 'Выберите аудиторию';
  if (!isDate(values.date)) errors.date = 'Укажите дату';
  else if (values.date < today()) errors.date = 'Дата уже прошла';
  if (!values.period_id) errors.period_id = 'Выберите учебный период';
  else if (blocked) errors.period_id = 'Выберите доступный учебный период';
  if (!values.title.trim()) errors.title = 'Введите название занятия';
  if (!values.participants.trim() || !Number.isInteger(participants) || participants < 1) {
    errors.participants = 'Введите целое число больше 0';
  } else if (room && participants > room.capacity) {
    errors.participants = `Не больше ${seats(room.capacity)}`;
  }
  return errors;
}

function failure(error: unknown): { errors: Errors; problem: Problem; conflict?: boolean; locked?: boolean } {
  if (!isAxiosError<ApiError>(error) || !error.response) {
    return {
      errors: {},
      problem: { title: 'Не удалось сохранить изменения', text: 'Сервер недоступен. Проверьте подключение и попробуйте снова — введённые данные сохранены.' },
    };
  }
  const { status, data } = error.response;
  if (status === 409 && data?.code === 'booking_not_editable') {
    return {
      errors: {},
      locked: true,
      problem: { title: 'Бронь больше нельзя изменить', text: 'Её время уже наступило или она отменена. Вернитесь к списку бронирований.' },
    };
  }
  if (status === 409) return { errors: { period_id: 'Выберите доступный учебный период' }, conflict: true, problem: conflictProblem };
  if (status === 400 && data?.errors?.length) {
    const errors: Errors = {};
    for (const item of data.errors) errors[item.field as Field] = item.message;
    return { errors, problem: { title: 'Проверьте заполнение полей', text: 'Исправьте отмеченные поля и сохраните снова.' } };
  }
  if (status === 404) {
    return {
      errors: {},
      problem: { title: 'Аудитория или бронь недоступны', text: 'Выберите другую аудиторию или вернитесь к списку бронирований.' },
    };
  }
  return { errors: {}, problem: { title: 'Не удалось сохранить изменения', text: data?.message ?? 'Попробуйте ещё раз.' } };
}

function changeFlash(before: Booking, after: Booking): Flash {
  const title = 'Бронь изменена';
  if (after.room.id !== before.room.id) {
    return { title, text: `Аудитория изменена на ${after.room.number}. Бронь аудитории ${before.room.number} освобождена.` };
  }
  if (after.date !== before.date) return { title, text: 'Дата изменена. Прежнее время снова доступно.' };
  if (after.period.id !== before.period.id) return { title, text: 'Период изменён. Прежний период снова доступен.' };
  return { title, text: 'Изменения сохранены.' };
}

interface Suggestions {
  periods: Period[] | null;
  room: Classroom | undefined;
  onPeriod: (period: Period) => void;
  onRoom: (room: Classroom) => void;
}

function RoomCard({ room, date, period, suggestions }: { room: Classroom | undefined; date: string; period: Period | undefined; suggestions: Suggestions | null }) {
  if (!room) return null;
  return (
    <aside aria-label="Выбранная аудитория" className="flex flex-col rounded-2xl border border-line bg-white p-6 sm:p-8">
      <RoomPhoto room={room} className="aspect-[2/1] w-full rounded-xl" />
      <h2 className="mt-6 text-[22px] leading-[30px] font-bold">Аудитория {room.number}</h2>
      <p className="mt-6 text-sm leading-[22px] text-muted">{roomSummary(room)}</p>
      <p className="mt-6 text-xs leading-[18px] text-muted">{equipmentText(room)}</p>
      <div className="mt-6 border-t border-line pt-6">
        {suggestions ? (
          <>
            {suggestions.periods && (
              <>
                <h3 className="text-lg leading-[26px] font-bold">Доступные периоды</h3>
                {suggestions.periods.length > 0 ? (
                  <ul className="mt-6 flex flex-col gap-6">
                    {suggestions.periods.map((item) => (
                      <li key={item.id}>
                        <button type="button" onClick={() => suggestions.onPeriod(item)} className={`${secondaryButton} w-full`}>
                          {periodTime(item)}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-sm leading-[22px] text-muted">На эту дату в аудитории свободных периодов нет.</p>
                )}
              </>
            )}
            {suggestions.room && (
              <>
                <p className={`${suggestions.periods ? 'mt-6' : ''} text-sm leading-5`}>Другая аудитория</p>
                <button type="button" onClick={() => suggestions.room && suggestions.onRoom(suggestions.room)} className={`${secondaryButton} mt-6 w-full`}>
                  {roomLabel(suggestions.room)}
                </button>
              </>
            )}
          </>
        ) : (
          isDate(date) && (
            <>
              <p className="text-lg leading-[26px] font-bold">{formatDayWeekday(date)}</p>
              <p className="mt-6 text-sm leading-[22px]">{period ? `${periodTime(period)} · ${duration(period)}` : 'Период не выбран'}</p>
            </>
          )
        )}
      </div>
    </aside>
  );
}

function EditForm({ data }: { data: EditData }) {
  const { booking, rooms, periods } = data;
  const navigate = useNavigate();
  const [values, setValues] = useState<Values>(() => ({
    room_id: booking.room.id,
    date: booking.date,
    period_id: booking.period.id,
    title: booking.title,
    participants: String(booking.participants),
    comment: booking.comment ?? '',
  }));
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saving, setSaving] = useState(false);
  const [locked, setLocked] = useState(false);
  const [conflict, setConflict] = useState(false);

  const room = rooms.find((item) => item.id === values.room_id);
  const validDate = isDate(values.date);

  const canCheckSlots = Boolean(room) && validDate;
  const loadSlots = useCallback(
    (signal: AbortSignal) => (canCheckSlots ? bookingsApi.availability(values.room_id, values.date, signal) : Promise.resolve(null)),
    [canCheckSlots, values.room_id, values.date],
  );
  const { result: slots, retry: recheckSlots } = useRequest(loadSlots);
  const slotsFresh = slots.status === 'ready' && slots.data?.room_id === values.room_id && slots.data.date === values.date;
  const availability = slotsFresh ? slots.data : null;

  const canCheckRooms = validDate && Boolean(values.period_id);
  const loadRooms = useCallback(
    (signal: AbortSignal) => (canCheckRooms ? bookingsApi.freeRooms(values.date, values.period_id, signal) : Promise.resolve(null)),
    [canCheckRooms, values.date, values.period_id],
  );
  const { result: free, retry: recheckRooms } = useRequest(loadRooms);
  const freeIds =
    free.status === 'ready' && free.data?.date === values.date && free.data.periodId === values.period_id ? new Set(free.data.ids) : null;

  const periodsMenu = periodOptions(booking, periods, values, availability);
  const selectedPeriod = periods.find((item) => item.id === values.period_id);
  const blocked = Boolean(periodsMenu.find((option) => option.value === values.period_id)?.disabled);

  const setField = (field: Field, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined, ...(field === 'room_id' || field === 'date' ? { period_id: undefined } : {}) }));
    if (field === 'room_id' || field === 'date' || field === 'period_id') {
      setConflict(false);
      setProblem((current) => (current === conflictProblem ? null : current));
    }
  };
  const change = (field: Field) => (event: { target: { value: string } }) => setField(field, event.target.value);

  const taken = conflict || blocked;
  const notice = problem ?? (blocked ? conflictProblem : null);
  const suggestions: Suggestions | null = taken
    ? {
        periods: availability
          ? availability.periods
              .filter((slot) => slot.period.id !== values.period_id && (slot.status === 'free' || isOwnSlot(booking, values.room_id, values.date, slot.period.id)))
              .map((slot) => slot.period)
          : null,
        room: freeIds
          ? rooms.find(
              (item) => item.id !== values.room_id && (freeIds.has(item.id) || isOwnSlot(booking, item.id, values.date, values.period_id)),
            )
          : undefined,
        onPeriod: (period) => setField('period_id', period.id),
        onRoom: (next) => setField('room_id', next.id),
      }
    : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || locked) return;
    const found = validate(values, room, blocked);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setProblem(found.period_id === 'Выберите доступный учебный период' ? conflictProblem : { title: 'Проверьте заполнение полей', text: 'Исправьте отмеченные поля и сохраните снова.' });
      setConflict(found.period_id === 'Выберите доступный учебный период');
      return;
    }
    setSaving(true);
    setProblem(null);
    try {
      const updated = await bookingsApi.update(booking.id, {
        room_id: values.room_id,
        date: values.date,
        period_id: values.period_id,
        title: values.title.trim(),
        participants: Number(values.participants),
        comment: values.comment.trim() || null,
      });
      navigate(back, { state: { flash: changeFlash(booking, updated) } });
    } catch (error) {
      const result = failure(error);
      setErrors(result.errors);
      setProblem(result.problem);
      if (result.locked) setLocked(true);
      if (result.conflict) {
        setConflict(true);
        recheckSlots();
        recheckRooms();
      }
      setSaving(false);
    }
  }

  return (
    <div className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_416px]">
      <form noValidate onSubmit={(event) => void submit(event)} aria-busy={saving} className="flex flex-col gap-6 rounded-2xl border border-line bg-white p-6 sm:p-8">
        <h2 className="text-[22px] leading-[30px] font-bold">Детали бронирования</h2>
        <fieldset disabled={saving || locked} className="flex flex-col gap-6">
          <FormField label="Аудитория" error={errors.room_id}>
            <MenuSelect
              value={values.room_id}
              options={roomOptions(booking, rooms, values, freeIds)}
              placeholder="Выберите аудиторию"
              markSelected={false}
              onChange={(value) => setField('room_id', value)}
            />
          </FormField>
          <div className="grid gap-6 sm:grid-cols-[minmax(0,251fr)_minmax(0,525fr)]">
            <FormField label="Дата" error={errors.date}>
              <input type="date" value={values.date} min={today()} onChange={change('date')} className={inputClass} />
            </FormField>
            <div className="flex flex-col gap-2">
              <FormField label="Учебный период" error={errors.period_id ?? (blocked ? 'Выберите доступный учебный период' : undefined)}>
                <MenuSelect
                  value={values.period_id}
                  options={periodsMenu}
                  placeholder="Выберите период"
                  onChange={(value) => setField('period_id', value)}
                />
              </FormField>
              {canCheckSlots && slots.status === 'error' && (
                <p className="text-xs leading-[18px] text-muted">
                  Не удалось проверить занятость. Она будет проверена при сохранении.{' '}
                  <button type="button" onClick={recheckSlots} className="cursor-pointer rounded text-accent underline outline-accent focus-visible:outline-2">
                    Проверить снова
                  </button>
                </p>
              )}
            </div>
          </div>
          <FormField label="Название занятия" error={errors.title}>
            <input value={values.title} maxLength={200} onChange={change('title')} className={inputClass} />
          </FormField>
          <div className="grid gap-6 sm:grid-cols-2">
            <FormField label="Число участников" error={errors.participants}>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={room?.capacity}
                step={1}
                value={values.participants}
                onChange={change('participants')}
                className={inputClass}
              />
            </FormField>
            <FormField label="Комментарий" error={errors.comment}>
              <textarea rows={1} value={values.comment} maxLength={1000} onChange={change('comment')} placeholder="Необязательно" className={textareaClass} />
            </FormField>
          </div>
        </fieldset>
        {notice && <Notice title={notice.title} text={notice.text} />}
        <div className="flex flex-wrap gap-3">
          {!locked && (
            <button type="submit" disabled={saving || taken} className={primaryButton}>
              {saving ? 'Сохраняем…' : 'Сохранить изменения'}
            </button>
          )}
          <Link to={back} className={secondaryButton}>
            {locked ? 'К моим бронированиям' : 'Отмена'}
          </Link>
        </div>
      </form>
      <RoomCard room={room} date={values.date} period={selectedPeriod} suggestions={suggestions} />
    </div>
  );
}

function EditPage({ bookingId }: { bookingId: string }) {
  const load = useCallback(
    async (signal: AbortSignal): Promise<EditData> => {
      const [booking, rooms, periods] = await Promise.all([
        bookingsApi.get(bookingId, signal),
        bookingsApi.rooms(signal),
        scheduleApi.periods(signal),
      ]);
      return { booking, rooms, periods };
    },
    [bookingId],
  );
  const { result, retry } = useRequest(load);
  const status = result.status === 'error' ? requestStatus(result.error) : undefined;

  return (
    <>
      <h1 className="text-[32px] leading-10 font-bold">Изменить бронирование</h1>
      {result.status === 'loading' && (
        <div role="status" className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_416px]">
          <span className="sr-only">Загружаем бронь</span>
          <div aria-hidden="true" className="h-[604px] rounded-2xl border border-line bg-white motion-safe:animate-pulse" />
          <div aria-hidden="true" className="hidden h-[545px] rounded-2xl border border-line bg-white motion-safe:animate-pulse lg:block" />
        </div>
      )}
      {result.status === 'error' && (
        <div className="mt-8">
          {status === 404 || status === 400 ? (
            <StatePanel title="Бронь не найдена" text="Возможно, ссылка устарела. Найдите бронь в списке своих бронирований.">
              <Link to={back} className={primaryButton}>
                К моим бронированиям
              </Link>
            </StatePanel>
          ) : (
            <StatePanel alert title="Не удалось загрузить бронь" text="Проверьте подключение к интернету и повторите попытку.">
              <button type="button" onClick={retry} className={primaryButton}>
                Повторить
              </button>
            </StatePanel>
          )}
        </div>
      )}
      {result.status === 'ready' &&
        (result.data.booking.section === 'upcoming' ? (
          <EditForm data={result.data} />
        ) : (
          <div className="mt-8">
            <StatePanel title="Эту бронь нельзя изменить" text="Изменять можно только предстоящие брони. Прошедшие и отменённые остаются в истории.">
              <Link to={back} className={primaryButton}>
                К моим бронированиям
              </Link>
            </StatePanel>
          </div>
        ))}
    </>
  );
}

export function EditBookingRoute() {
  const { bookingId = '' } = useParams();
  return <EditPage key={bookingId} bookingId={bookingId} />;
}
