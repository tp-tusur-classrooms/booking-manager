import { isAxiosError } from 'axios';
import { useCallback, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import type { ApiError } from '../api';
import type { Flash } from '../flash';
import { FormField, inputClass, Notice, primaryButton, secondaryButton, textareaClass } from '../ui';
import type { Classroom } from './classrooms/api';
import { seats } from './classrooms/room-view';
import { useRequest } from './classrooms/use-request';
import { periodTime } from './schedule/api';
import { formatDate, formatDayMonth, isDate, today } from './schedule/dates';

import { bookingsApi } from './bookings/api';

const labels = {
  free: 'Свободно',
  lesson: 'Учебное занятие',
  booking: 'Занято бронью',
  past: 'Период завершён',
};

type Field = 'title' | 'participants' | 'comment';
type Errors = Partial<Record<Field, string>>;
type Problem = { title: string; text: string };

const conflictProblem: Problem = { title: 'Выбранное время уже занято', text: 'Выберите другой учебный период или аудиторию.' };
const pastProblem: Problem = { title: 'Нельзя забронировать прошедшее время', text: 'Выберите будущую дату и доступный учебный период.' };

function validate(title: string, participants: string, capacity: number): Errors {
  const errors: Errors = {};
  const count = Number(participants);
  if (!title) errors.title = 'Введите название занятия';
  if (!participants || !Number.isInteger(count) || count < 1) errors.participants = 'Введите целое число больше 0';
  else if (count > capacity) errors.participants = `Не больше ${seats(capacity)}`;
  return errors;
}

function failure(error: unknown): { errors: Errors; problem: Problem; conflict?: boolean } {
  if (!isAxiosError<ApiError>(error) || !error.response) {
    return {
      errors: {},
      problem: { title: 'Не удалось создать бронь', text: 'Сервер недоступен. Проверьте подключение и попробуйте снова — введённые данные сохранены.' },
    };
  }
  const { status, data } = error.response;
  if (status === 409) return { errors: {}, conflict: true, problem: conflictProblem };
  if (status === 400 && data?.errors?.length) {
    const errors: Errors = {};
    const other: string[] = [];
    for (const item of data.errors) {
      if (item.field === 'title' || item.field === 'participants' || item.field === 'comment') errors[item.field] = item.message;
      else other.push(item.message);
    }
    return { errors, problem: { title: 'Проверьте заполнение полей', text: other.join(' ') || 'Исправьте отмеченные поля и попробуйте снова.' } };
  }
  if (status === 404) {
    return { errors: {}, problem: { title: 'Аудитория недоступна', text: 'Её убрали из каталога. Выберите другую аудиторию.' } };
  }
  return { errors: {}, problem: { title: 'Не удалось создать бронь', text: data?.message ?? 'Попробуйте ещё раз.' } };
}

export function RoomBooking({ room }: { room: Classroom }) {
  const navigate = useNavigate();
  const [date, setDate] = useState(today);
  const [period, setPeriod] = useState('');
  const [editing, setEditing] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const load = useCallback((signal: AbortSignal) => bookingsApi.availability(room.id, date, signal), [date, room.id]);
  const { result, retry } = useRequest(load);
  const slots = result.status === 'ready' && result.data.date === date ? result.data.periods : [];
  const selected = slots.find((slot) => slot.period.id === period && slot.status === 'free');
  const past = date < today();
  const notice = problem ?? (past ? pastProblem : null);

  function clearError(name: string) {
    if (name in errors) setErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || sending.current) return;
    const data = new FormData(event.currentTarget);
    const title = String(data.get('title') ?? '').trim();
    const participants = String(data.get('participants') ?? '').trim();
    const comment = String(data.get('comment') ?? '').trim();
    const found = validate(title, participants, room.capacity);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setProblem(null);
      return;
    }

    sending.current = true;
    setPending(true);
    setProblem(null);
    try {
      await bookingsApi.create({
        room_id: room.id, date, period_id: selected.period.id, title, participants: Number(participants), comment: comment || null,
      });
      const flash: Flash = { title: 'Бронь создана', text: `Аудитория ${room.number} · ${formatDayMonth(date)} · ${periodTime(selected.period)}` };
      navigate('/bookings', { state: { flash } });
    } catch (error) {
      const outcome = failure(error);
      setErrors(outcome.errors);
      setProblem(outcome.problem);
      if (outcome.conflict) {
        setPeriod('');
        retry();
      }
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="room-availability" className="mt-8 rounded-2xl border border-line bg-white p-6 sm:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="room-availability" className="text-[22px] font-bold">Расписание аудитории</h2>
          <p className="mt-1 text-sm text-muted first-letter:uppercase">{formatDate(date)}</p>
        </div>
        <FormField label="Дата" className="w-full sm:w-56">
          <input type="date" value={date} disabled={pending} className={inputClass} onChange={(event) => {
            if (!isDate(event.target.value)) return;
            setDate(event.target.value);
            setPeriod('');
            setProblem(null);
            retry();
          }} />
        </FormField>
      </div>
      {notice && <div className="mt-5"><Notice tone={notice === pastProblem ? 'warning' : 'error'} title={notice.title} text={notice.text} /></div>}
      {result.status === 'loading' && <p role="status" className="mt-5 text-sm text-muted">Загружаем доступность…</p>}
      {result.status === 'error' && <div role="alert" className="mt-5 flex flex-wrap items-center gap-3 text-sm">
        Не удалось загрузить доступность.
        <button type="button" onClick={retry} className={secondaryButton}>Повторить</button>
      </div>}
      {result.status === 'ready' && slots.length === 0 && <p className="mt-5 text-sm text-muted">На эту дату нет учебных периодов.</p>}
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Учебные периоды">
        {slots.map((slot) => (
          <button key={slot.period.id} type="button" disabled={pending || slot.status !== 'free'}
            aria-pressed={selected?.period.id === slot.period.id}
            onClick={() => { setPeriod(slot.period.id); setProblem(null); }}
            className={`min-h-20 rounded-xl border p-3 text-left text-sm aria-pressed:border-accent aria-pressed:bg-accent-soft ${slot.status === 'free' ? 'border-line enabled:cursor-pointer enabled:hover:border-accent' : 'border-line bg-page'}`}>
            <span className="block font-bold">{periodTime(slot.period)}</span>
            <span className="mt-1 block text-muted">{labels[slot.status] ?? 'Недоступно'}</span>
            {slot.lesson?.subject && <span className="block text-xs text-muted">{slot.lesson.subject}</span>}
          </button>
        ))}
      </div>
      {!editing && <button type="button" disabled={!selected} onClick={() => setEditing(true)}
        className={`${primaryButton} mt-5`}>Перейти к бронированию</button>}
      {editing && (
        <form noValidate onSubmit={(event) => void submit(event)} onInput={(event) => clearError((event.target as HTMLInputElement).name)}
          aria-busy={pending} className="mt-6 border-t border-line pt-6">
          <h3 className="text-xl font-bold">Оформить бронирование</h3>
          <p className="mt-2 text-sm text-muted">Ауд. {room.number} · {formatDate(date)} · {selected ? periodTime(selected.period) : 'выберите свободный период'}</p>
          <fieldset disabled={pending} className="mt-5 grid max-w-[640px] gap-4">
            <FormField label="Название занятия" error={errors.title}><input name="title" maxLength={200} className={inputClass} /></FormField>
            <FormField label="Число участников" error={errors.participants}><input name="participants" type="number" inputMode="numeric" min={1} max={room.capacity} step={1} className={inputClass} /></FormField>
            <FormField label="Комментарий" error={errors.comment}><textarea name="comment" maxLength={1000} rows={1} placeholder="Необязательно" className={textareaClass} /></FormField>
            <div className="flex flex-wrap gap-3">
              <button type="submit" disabled={!selected || pending} className={primaryButton}>{pending ? 'Сохраняем…' : 'Забронировать'}</button>
              <button type="button" onClick={() => { setEditing(false); setErrors({}); setProblem(null); }} className={secondaryButton}>Отмена</button>
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
