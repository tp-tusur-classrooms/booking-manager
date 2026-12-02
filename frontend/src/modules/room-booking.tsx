import { isAxiosError } from 'axios';
import { useCallback, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api, type ApiError } from '../api';
import { FormField, inputClass, primaryButton, secondaryButton } from '../ui';
import type { Classroom } from './classrooms/api';
import { useRequest } from './classrooms/use-request';
import { periodTime, type Period } from './schedule/api';
import { formatDate, isDate, today } from './schedule/dates';

type Slot = {
  period: Period;
  status: 'free' | 'lesson' | 'booking' | 'past';
  lesson?: { subject: string } | null;
};

const labels = {
  free: 'Свободно',
  lesson: 'Учебное занятие',
  booking: 'Забронировано',
  past: 'Прошедшее время',
};

const bookingEnabled = import.meta.env.VITE_ROOM_BOOKINGS === 'true';

export function RoomBooking({ room }: { room: Classroom }) {
  const [date, setDate] = useState(today);
  const [period, setPeriod] = useState('');
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState(false);
  const sending = useRef(false);
  const load = useCallback(async (signal: AbortSignal) => {
    const { data } = await api.get<{ date: string; periods: Slot[] }>(`/rooms/${encodeURIComponent(room.id)}/availability`, {
      params: { date }, signal,
    });
    if (data?.date !== date || !Array.isArray(data.periods)) throw new Error('Некорректная доступность аудитории');
    return data;
  }, [date, room.id]);
  const { result, retry } = useRequest(load);
  const slots = result.status === 'ready' && result.data.date === date ? result.data.periods : [];
  const selected = slots.find((slot) => slot.period.id === period && slot.status === 'free');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!bookingEnabled || !selected || sending.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const title = String(data.get('title') ?? '').trim();
    const participants = Number(data.get('participants'));
    const comment = String(data.get('comment') ?? '').trim();
    if (!title || !Number.isInteger(participants) || participants < 1 || participants > room.capacity) {
      setMessage(`Укажите название и число участников от 1 до ${room.capacity}.`);
      return;
    }

    sending.current = true;
    setPending(true);
    setMessage('');
    try {
      await api.post('/bookings', {
        room_id: room.id, date, period_id: selected.period.id, title, participants, comment: comment || null,
      });
      form.reset();
      setPeriod('');
      setEditing(false);
      setCreated(true);
      retry();
    } catch (error) {
      const response = isAxiosError<ApiError>(error) ? error.response : undefined;
      if (response?.status === 409) {
        setPeriod('');
        retry();
        setMessage('Этот период уже занят. Выберите другое время. Данные формы сохранены.');
      } else {
        const details = response?.data?.errors?.map((issue) => issue.message).join(' ');
        setMessage(details || response?.data?.message || 'Не удалось создать бронь. Повторите попытку.');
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
            setCreated(false);
            setMessage('');
            retry();
          }} />
        </FormField>
      </div>
      {created && <p role="status" className="mt-5 rounded-xl bg-[#e7f3ed] p-4 text-sm text-[#246447]">
        Бронь создана. <Link className="underline" to={`/schedule?date=${date}`}>Открыть расписание</Link>
      </p>}
      {result.status === 'loading' && <p role="status" className="mt-5 text-sm text-muted">Загружаем доступность…</p>}
      {result.status === 'error' && <div role="alert" className="mt-5 flex flex-wrap items-center gap-3 text-sm">
        Не удалось загрузить доступность.
        <button type="button" onClick={retry} className={secondaryButton}>Повторить</button>
      </div>}
      {result.status === 'ready' && slots.length === 0 && <p className="mt-5 text-sm text-muted">На эту дату нет учебных периодов.</p>}
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Учебные периоды">
        {slots.map((slot) => (
          <button key={slot.period.id} type="button" disabled={!bookingEnabled || pending || slot.status !== 'free'}
            aria-pressed={selected?.period.id === slot.period.id}
            onClick={() => { setPeriod(slot.period.id); setCreated(false); setMessage(''); }}
            className={`min-h-20 rounded-xl border p-3 text-left text-sm aria-pressed:border-accent aria-pressed:bg-accent-soft ${slot.status === 'free' ? 'border-line enabled:cursor-pointer enabled:hover:border-accent' : 'border-line bg-page'}`}>
            <span className="block font-bold">{periodTime(slot.period)}</span>
            <span className="mt-1 block text-muted">{labels[slot.status] ?? 'Недоступно'}</span>
            {slot.lesson?.subject && <span className="block text-xs text-muted">{slot.lesson.subject}</span>}
          </button>
        ))}
      </div>
      {!editing && bookingEnabled && <button type="button" disabled={!selected} onClick={() => setEditing(true)}
        className={`${primaryButton} mt-5`}>Перейти к бронированию</button>}
      {editing && (
        <form noValidate onSubmit={(event) => void submit(event)} aria-busy={pending} className="mt-6 border-t border-line pt-6">
          <h3 className="text-xl font-bold">Оформить бронирование</h3>
          <p className="mt-2 text-sm text-muted">Ауд. {room.number} · {formatDate(date)} · {selected ? periodTime(selected.period) : 'выберите свободный период'}</p>
          {message && <p role="alert" className="mt-4 text-sm text-danger">{message}</p>}
          <fieldset disabled={pending} className="mt-5 grid max-w-[640px] gap-4">
            <FormField label="Название занятия"><input name="title" className={inputClass} required /></FormField>
            <FormField label="Число участников"><input name="participants" type="number" min={1} max={room.capacity} step={1} className={inputClass} required /></FormField>
            <FormField label="Комментарий"><textarea name="comment" rows={3} className={`${inputClass} h-auto py-3`} /></FormField>
            <div className="flex flex-wrap gap-3">
              <button type="submit" disabled={!selected || pending} className={primaryButton}>{pending ? 'Сохраняем…' : 'Забронировать'}</button>
              <button type="button" onClick={() => { setEditing(false); setMessage(''); }} className={secondaryButton}>Отмена</button>
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
