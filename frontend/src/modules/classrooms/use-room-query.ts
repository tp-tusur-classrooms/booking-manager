import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { emptyRoomQuery, readRoomQuery, writeRoomQuery, type RoomQuery } from './query';

export function useRoomQuery() {
  const [params, setParams] = useSearchParams();
  const query = useMemo(() => readRoomQuery(params), [params]);

  const update = useCallback(
    (patch: Partial<RoomQuery>) => setParams(writeRoomQuery({ ...query, page: 1, ...patch })),
    [query, setParams],
  );

  const reset = useCallback(
    () => setParams(writeRoomQuery({ ...emptyRoomQuery, sort_by: query.sort_by, sort_order: query.sort_order })),
    [query.sort_by, query.sort_order, setParams],
  );

  return { query, update, reset };
}

export function useDebounced(value: string, apply: (value: string) => void, delay = 500) {
  const latest = useRef(apply);
  useEffect(() => {
    latest.current = apply;
  });
  useEffect(() => {
    const timer = setTimeout(() => latest.current(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
}
