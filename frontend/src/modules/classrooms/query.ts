import { isDate } from '../schedule/dates';

export type SortBy = 'number' | 'building' | 'capacity';
export type SortOrder = 'asc' | 'desc';
export type StatusFilter = '' | 'draft' | 'published';

export interface RoomQuery {
  q: string;
  building_id: string;
  min_capacity: number | null;
  equipment_ids: string[];
  date: string;
  period_id: string;
  status: StatusFilter;
  sort_by: SortBy;
  sort_order: SortOrder;
  page: number;
}

export const emptyRoomQuery: RoomQuery = {
  q: '',
  building_id: '',
  min_capacity: null,
  equipment_ids: [],
  date: '',
  period_id: '',
  status: '',
  sort_by: 'building',
  sort_order: 'asc',
  page: 1,
};

const sortKeys: SortBy[] = ['number', 'building', 'capacity'];

function positive(value: string | null, max: number) {
  if (!value || !/^\d+$/.test(value)) return null;
  const number = Number(value);
  return number >= 1 && number <= max ? number : null;
}

export function readRoomQuery(params: URLSearchParams): RoomQuery {
  const date = params.get('date') ?? '';
  const period = params.get('period_id') ?? '';
  const withTime = isDate(date) && period !== '';
  const status = params.get('status');
  const sortBy = params.get('sort_by') as SortBy | null;
  return {
    q: (params.get('q') ?? '').trim().slice(0, 20),
    building_id: params.get('building_id') ?? '',
    min_capacity: positive(params.get('min_capacity'), 1000),
    equipment_ids: [...new Set(params.getAll('equipment_ids').filter(Boolean))],
    date: withTime ? date : '',
    period_id: withTime ? period : '',
    status: status === 'draft' || status === 'published' ? status : '',
    sort_by: sortBy && sortKeys.includes(sortBy) ? sortBy : emptyRoomQuery.sort_by,
    sort_order: params.get('sort_order') === 'desc' ? 'desc' : 'asc',
    page: positive(params.get('page'), 100000) ?? 1,
  };
}

export function writeRoomQuery(query: RoomQuery) {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.building_id) params.set('building_id', query.building_id);
  if (query.min_capacity) params.set('min_capacity', String(query.min_capacity));
  for (const id of query.equipment_ids) params.append('equipment_ids', id);
  if (query.date && query.period_id) {
    params.set('date', query.date);
    params.set('period_id', query.period_id);
  }
  if (query.status) params.set('status', query.status);
  if (query.sort_by !== emptyRoomQuery.sort_by) params.set('sort_by', query.sort_by);
  if (query.sort_order !== emptyRoomQuery.sort_order) params.set('sort_order', query.sort_order);
  if (query.page > 1) params.set('page', String(query.page));
  return params;
}

export function hasConditions(query: RoomQuery) {
  return writeRoomQuery({ ...query, sort_by: emptyRoomQuery.sort_by, sort_order: emptyRoomQuery.sort_order, page: 1 }).size > 0;
}
