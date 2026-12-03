import { isAxiosError } from 'axios';
import { api } from '../../api';
import { writeRoomQuery, type RoomQuery } from './query';

export type Reference = { id: string; name: string };

export type Classroom = {
  id: string;
  number: string;
  building: Reference;
  floor: number;
  capacity: number;
  equipment: Reference[];
  description: string | null;
  photo_url: string | null;
  status: 'draft' | 'published';
};

export interface ClassroomPage {
  items: Classroom[];
  page: number;
  page_size: number;
  total: number;
}

export const classroomsApi = {
  async search(query: RoomQuery, pageSize: number, signal: AbortSignal) {
    const params = writeRoomQuery(query);
    params.set('page', String(query.page));
    params.set('page_size', String(pageSize));
    const { data } = await api.get<ClassroomPage>('/rooms', { params, signal });
    if (!Array.isArray(data?.items)) throw new Error('Некорректный список аудиторий');
    const items = data.items;
    const total = typeof data.total === 'number' ? data.total : items.length;
    return { items, total, page: data.page ?? query.page, page_size: data.page_size ?? pageSize };
  },
  async list(signal: AbortSignal) {
    const { data } = await api.get<{ items: Classroom[] }>('/rooms', { signal });
    if (!Array.isArray(data?.items)) throw new Error('Некорректный список аудиторий');
    return data.items;
  },
  async get(id: string, signal: AbortSignal) {
    const { data } = await api.get<Classroom>(`/rooms/${encodeURIComponent(id)}`, { signal });
    if (!data?.id) throw new Error('Некорректная карточка аудитории');
    return data;
  },
};

export function requestStatus(error: unknown) {
  return isAxiosError(error) ? error.response?.status : undefined;
}
