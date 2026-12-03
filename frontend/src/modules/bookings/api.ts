import { api } from '../../api';
import type { Classroom } from '../classrooms/api';
import type { Period, RoomSummary } from '../schedule/api';

export type BookingSection = 'upcoming' | 'past' | 'cancelled';

export interface Booking {
  id: string;
  owner_id: string;
  room: RoomSummary;
  date: string;
  period: Period;
  starts_at: string;
  ends_at: string;
  title: string;
  participants: number;
  comment: string | null;
  status: 'active' | 'cancelled';
  section: BookingSection;
}

export interface BookingWrite {
  room_id: string;
  date: string;
  period_id: string;
  title: string;
  participants: number;
  comment: string | null;
}

export interface BookingPage {
  items: Booking[];
  page: number;
  page_size: number;
  total: number;
}

export type SlotStatus = 'free' | 'lesson' | 'booking' | 'past';

export interface PeriodAvailability {
  period: Period;
  status: SlotStatus;
  lesson: { id: string; subject: string; group: string | null; teacher: string | null } | null;
}

export interface RoomAvailability {
  room_id: string;
  date: string;
  periods: PeriodAvailability[];
}

const sortOrder: Record<BookingSection, 'asc' | 'desc'> = {
  upcoming: 'asc',
  past: 'desc',
  cancelled: 'desc',
};

export const PAGE_SIZE = 20;

export const bookingsApi = {
  async list(section: BookingSection, page: number, signal: AbortSignal) {
    const { data } = await api.get<BookingPage>('/bookings', {
      params: { section, sort_order: sortOrder[section], page, page_size: PAGE_SIZE },
      signal,
    });
    if (!Array.isArray(data?.items) || typeof data.total !== 'number') throw new Error('Некорректный список броней');
    return data;
  },
  async get(id: string, signal: AbortSignal) {
    const { data } = await api.get<Booking>(`/bookings/${encodeURIComponent(id)}`, { signal });
    if (!data?.id) throw new Error('Некорректная бронь');
    return data;
  },
  async update(id: string, booking: BookingWrite) {
    const { data } = await api.put<Booking>(`/bookings/${encodeURIComponent(id)}`, booking);
    return data;
  },
  async cancel(id: string) {
    await api.post(`/bookings/${encodeURIComponent(id)}/cancel`);
  },
  async availability(roomId: string, date: string, signal: AbortSignal) {
    const { data } = await api.get<RoomAvailability>(`/rooms/${encodeURIComponent(roomId)}/availability`, {
      params: { date },
      signal,
    });
    if (data?.date !== date || !Array.isArray(data.periods)) throw new Error('Некорректная занятость аудитории');
    return data;
  },
  async rooms(signal: AbortSignal) {
    const { data } = await api.get<{ items: Classroom[] }>('/rooms', { params: { page_size: 100 }, signal });
    if (!Array.isArray(data?.items)) throw new Error('Некорректный список аудиторий');
    return data.items.filter((room) => room.status === 'published');
  },
  async freeRooms(date: string, periodId: string, signal: AbortSignal) {
    const { data } = await api.get<{ items: Classroom[] }>('/rooms', {
      params: { date, period_id: periodId, page_size: 100 },
      signal,
    });
    if (!Array.isArray(data?.items)) throw new Error('Некорректный список аудиторий');
    return { date, periodId, ids: data.items.map((room) => room.id) };
  },
};
