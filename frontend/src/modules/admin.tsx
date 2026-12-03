import { primaryButton } from '../ui';
import { ClassroomList } from './classrooms/admin-list';
import { useCallback, type ReactNode } from 'react';
import { Link, Route, Routes, useParams } from 'react-router';
import { classroomsApi, requestStatus } from './classrooms/api';
import { useRequest } from './classrooms/use-request';
import { ClassroomCreate } from './classrooms/create';
import { UserCreate } from './user-create';

const panel = 'rounded-2xl border border-[#e4e4ea] bg-white p-6';

function RequestFailure({ children, retry }: { children: ReactNode; retry: () => void }) {
  return (
    <div role="alert">
      <p>{children}</p>
      <button type="button" onClick={retry} className="mt-3 cursor-pointer font-medium text-[#6952b3] underline">
        Повторить запрос
      </button>
    </div>
  );
}

function ClassroomDetails() {
  const { id = '' } = useParams();
  const load = useCallback((signal: AbortSignal) => classroomsApi.get(id, signal), [id]);
  const { result, retry } = useRequest(load);

  return (
    <>
      <Link to="/admin" className="mb-6 inline-block text-sm font-medium text-[#6952b3]">← К списку аудиторий</Link>
      <section className={panel}>
        {result.status === 'loading' && <p role="status">Загрузка аудитории…</p>}
        {result.status === 'error' && (requestStatus(result.error) === 404
          ? <p role="alert">Аудитория не найдена.</p>
          : <RequestFailure retry={retry}>Не удалось загрузить аудиторию.</RequestFailure>)}
        {result.status === 'ready' && (
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <h1 className="mb-3 text-[32px] font-bold">Аудитория {result.data.number}</h1>
              <p className="mb-4 text-sm text-muted">{result.data.status === 'published' ? 'Опубликована' : 'Черновик'}</p>
              <Link to="edit" className={`${primaryButton} mb-5`}>Редактировать</Link>
              <dl className="grid gap-4 text-sm">
                <div><dt className="text-[#626674]">Расположение</dt><dd>{result.data.building.name} · {result.data.floor == null ? 'этаж не указан' : result.data.floor + ' этаж'}</dd></div>
                <div><dt className="text-[#626674]">Вместимость</dt><dd>{result.data.capacity ?? 'Не указана'}</dd></div>
                <div><dt className="text-[#626674]">Оборудование</dt><dd>{result.data.equipment.map(({ name }) => name).join(', ') || 'Не указано'}</dd></div>
                {result.data.description && <div><dt className="text-[#626674]">Описание</dt><dd>{result.data.description}</dd></div>}
              </dl>
            </div>
            {result.data.photo_url && <img className="w-full rounded-xl object-cover" src={result.data.photo_url} alt={`Аудитория ${result.data.number}`} />}
          </div>
        )}
      </section>
    </>
  );
}

function ClassroomEdit() {
  const { id = '' } = useParams();
  const load = useCallback((signal: AbortSignal) => classroomsApi.get(id, signal), [id]);
  const { result, retry } = useRequest(load);
  if (result.status === 'loading') return <p role="status">Загрузка аудитории…</p>;
  if (result.status === 'error') return <RequestFailure retry={retry}>Не удалось открыть аудиторию.</RequestFailure>;
  return <ClassroomCreate key={id} room={result.data} />;
}

export function AdminPage() {
  return (
    <Routes>
      <Route index element={<ClassroomList />} />
      <Route path="users/new" element={<UserCreate />} />
      <Route path="new" element={<ClassroomCreate />} />
      <Route path=":id" element={<ClassroomDetails />} />
      <Route path=":id/edit" element={<ClassroomEdit />} />
    </Routes>
  );
}
