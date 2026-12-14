import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Flash } from '../../flash';
import {
  Checkbox,
  FormField,
  inputClass,
  MenuSelect,
  Notice,
  primaryButton,
  secondaryButton,
  StatePanel,
  tertiaryButton,
  textareaClass,
} from '../../ui';
import { requestStatus, type Classroom } from './api';
import { createClassroom, getClassroomOptions, publishClassroom, updateClassroom, uploadClassroomPhoto, validationDetails } from './create-api';
import { useRequest } from './use-request';

const fields = ['number', 'building', 'floor', 'capacity', 'equipment', 'description', 'photo'] as const;
type FieldName = (typeof fields)[number];
type Errors = Partial<Record<FieldName, string>>;
type Stage = 'create' | 'update' | 'photo' | 'publish';
type Action = 'publish' | 'save';

interface Problem {
  title: string;
  text: string;
}

const panel = 'rounded-2xl border border-line bg-white p-6 sm:p-8';

const problems: Record<Stage, Problem> = {
  create: { title: 'Не удалось сохранить аудиторию', text: 'Проверьте подключение и повторите попытку — введённые данные сохранены.' },
  update: { title: 'Не удалось сохранить изменения', text: 'Проверьте подключение и повторите попытку — введённые данные сохранены.' },
  photo: { title: 'Фото не загружено', text: 'Данные аудитории сохранены. Загрузите фото ещё раз или продолжите без него.' },
  publish: { title: 'Аудитория не опубликована', text: 'Данные сохранены как черновик. Повторите публикацию.' },
};

function photoError(file: File) {
  if (!['image/jpeg', 'image/png'].includes(file.type)) return 'Выберите файл JPG или PNG';
  if (file.size === 0 || file.size > 10 * 1024 * 1024) return 'Выберите файл размером до 10 МБ';
}

function floorError(value: number | null, required: boolean) {
  if (value === null) return required ? 'Укажите этаж' : undefined;
  if (!Number.isInteger(value) || value < -5 || value > 50) return 'Введите целое число от −5 до 50';
}

function capacityError(value: number | null, required: boolean) {
  if (value === null) return required ? 'Укажите вместимость' : undefined;
  if (!Number.isInteger(value) || value < 1) return 'Введите число больше 0';
  if (value > 1000) return 'Не больше 1000 мест';
}

function savedFlash(number: string, outcome: 'added' | 'published' | 'updated' | 'draft'): Flash {
  if (outcome === 'updated') return { title: 'Изменения сохранены', text: `Характеристики аудитории ${number} обновлены.` };
  if (outcome === 'draft') return { title: 'Черновик сохранён', text: `Аудитория ${number} не видна в каталоге, пока вы её не опубликуете.` };
  return {
    title: outcome === 'added' ? 'Аудитория добавлена' : 'Аудитория опубликована',
    text: `Аудитория ${number} появилась в каталоге и доступна для бронирования.`,
  };
}

function FormSkeleton() {
  return (
    <div role="status" className="grid items-start gap-8 lg:grid-cols-[minmax(0,864fr)_minmax(0,416fr)]">
      <span className="sr-only">Загружаем справочники</span>
      <div aria-hidden="true" className="h-[700px] rounded-2xl border border-line bg-white motion-safe:animate-pulse" />
      <div aria-hidden="true" className="hidden h-[370px] rounded-2xl border border-line bg-white motion-safe:animate-pulse lg:block" />
    </div>
  );
}

export function ClassroomCreate({ room }: { room?: Classroom }) {
  const navigate = useNavigate();
  const { result, retry } = useRequest(getClassroomOptions);
  const [errors, setErrors] = useState<Errors>({});
  const [buildingId, setBuildingId] = useState(room?.building.id ?? '');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [pending, setPending] = useState<Action | null>(null);
  const [createdId, setCreatedId] = useState<string | undefined>(room?.id);
  const [photoUploaded, setPhotoUploaded] = useState(false);
  const savedInput = useRef('');
  const submitting = useRef(false);
  const active = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const published = room?.status === 'published';

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  function clear(name: FieldName) {
    setErrors((previous) => ({ ...previous, [name]: undefined }));
  }

  function selectPhoto(file: File | null) {
    const error = file ? photoError(file) : undefined;
    setErrors((previous) => ({ ...previous, photo: error }));
    setPhotoUploaded(false);
    setPhoto(error ? null : file);
    setPreview(file && !error ? URL.createObjectURL(file) : '');
    if (fileInput.current && (!file || error)) fileInput.current.value = '';
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || result.status !== 'ready') return;

    const action: Action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'save' ? 'save' : 'publish';
    const publish = action === 'publish' && !published;
    const form = new FormData(event.currentTarget);
    const read = (name: FieldName) => String(form.get(name) ?? '').trim();
    const floor = read('floor');
    const capacity = read('capacity');
    const requireComplete = publish || published;
    const input = {
      number: read('number'),
      building_id: buildingId,
      floor: floor ? Number(floor) : null,
      capacity: capacity ? Number(capacity) : null,
      equipment_ids: form.getAll('equipment').map(String),
      description: read('description') || null,
    };
    const next: Errors = {};
    if (!input.number) next.number = 'Введите номер аудитории';
    else if (Array.from(input.number).length > 20) next.number = 'Не больше 20 символов';
    if (!input.building_id) next.building = 'Выберите корпус';
    next.floor = floorError(input.floor, requireComplete);
    next.capacity = capacityError(input.capacity, requireComplete);
    if (input.description && Array.from(input.description).length > 1000) next.description = 'Не больше 1000 символов';
    if (errors.photo && !photo) next.photo = errors.photo;
    const found = Object.fromEntries(Object.entries(next).filter(([, value]) => value)) as Errors;
    setErrors(found);
    setProblem(null);
    if (Object.keys(found).length) return;

    submitting.current = true;
    setPending(action);
    let stage: Stage = 'create';
    try {
      const payload = JSON.stringify(input);
      let id = createdId;
      if (!id) {
        const saved = await createClassroom(input);
        id = saved.id;
        setCreatedId(id);
        savedInput.current = payload;
      } else if (savedInput.current !== payload) {
        stage = 'update';
        await updateClassroom(id, input);
        savedInput.current = payload;
      }
      if (photo && !photoUploaded) {
        stage = 'photo';
        await uploadClassroomPhoto(id, photo);
        setPhotoUploaded(true);
      }
      if (publish) {
        stage = 'publish';
        await publishClassroom(id);
      }
      const outcome = publish ? (room ? 'published' : 'added') : published ? 'updated' : 'draft';
      if (active.current) void navigate('/admin', { replace: true, state: { flash: savedFlash(input.number, outcome) } });
    } catch (error) {
      const status = requestStatus(error);
      if ((stage === 'create' || stage === 'update') && status === 409) {
        setErrors({ number: 'Такой номер уже есть в корпусе' });
      } else {
        const serverErrors: Errors = {};
        const fieldAliases: Record<string, FieldName> = { building_id: 'building', equipment_ids: 'equipment', file: 'photo' };
        for (const issue of validationDetails(error)) {
          const key = fields.find((name) => name === (fieldAliases[issue.field] ?? issue.field));
          if (key && issue.message) serverErrors[key] = issue.message;
        }
        setErrors(serverErrors);
        if (!Object.keys(serverErrors).length) {
          setProblem(
            status === 401 || status === 403
              ? { title: 'Нет доступа', text: 'Сохранять аудитории может только администратор.' }
              : problems[stage],
          );
        }
      }
    } finally {
      submitting.current = false;
      setPending(null);
    }
  }

  const title = room ? 'Редактировать аудиторию' : 'Добавить аудиторию';

  return (
    <>
      <h1 className="text-[32px] leading-10 font-bold">{title}</h1>
      <p className="mt-2 text-sm leading-[22px] text-muted">Укажите характеристики помещения для каталога.</p>
      <div className="mt-8">
        {result.status === 'loading' && <FormSkeleton />}
        {result.status === 'error' && (
          <StatePanel alert title="Не удалось загрузить справочники" text="Без списка корпусов и оборудования форму не заполнить. Проверьте подключение и повторите попытку.">
            <button type="button" onClick={retry} className={primaryButton}>
              Повторить
            </button>
          </StatePanel>
        )}
        {result.status === 'ready' && (
          <form
            noValidate
            onSubmit={(event) => void submit(event)}
            aria-busy={pending !== null}
            className="grid items-start gap-8 lg:grid-cols-[minmax(0,864fr)_minmax(0,416fr)]"
          >
            <section className={panel} aria-labelledby="room-info">
              <h2 id="room-info" className="text-[22px] leading-[30px] font-bold">
                Основная информация
              </h2>
              <fieldset disabled={pending !== null} className="mt-6 flex flex-col gap-6">
                <div className="grid gap-6 sm:grid-cols-3">
                  <FormField label="Номер аудитории" error={errors.number}>
                    <input name="number" defaultValue={room?.number} maxLength={20} onChange={() => clear('number')} className={inputClass} />
                  </FormField>
                  <FormField label="Корпус" error={errors.building}>
                    <MenuSelect
                      value={buildingId}
                      options={result.data.buildings.map(({ id, name }) => ({ value: id, label: name }))}
                      placeholder="Выберите корпус"
                      markSelected={false}
                      onChange={(value) => {
                        setBuildingId(value);
                        clear('building');
                      }}
                    />
                  </FormField>
                  <FormField label="Этаж" error={errors.floor}>
                    <input
                      name="floor"
                      type="number"
                      inputMode="numeric"
                      step={1}
                      defaultValue={room?.floor ?? undefined}
                      onChange={() => clear('floor')}
                      className={inputClass}
                    />
                  </FormField>
                </div>
                <FormField label="Вместимость" error={errors.capacity}>
                  <input
                    name="capacity"
                    type="number"
                    inputMode="numeric"
                    step={1}
                    min={1}
                    defaultValue={room?.capacity ?? undefined}
                    onChange={() => clear('capacity')}
                    className={inputClass}
                  />
                </FormField>
                <div role="group" aria-labelledby="equipment-title" className="border-t border-line pt-6">
                  <h3 id="equipment-title" className="text-xl leading-7 font-bold">
                    Оборудование
                  </h3>
                  <div className="mt-6 grid gap-x-6 gap-y-6 sm:grid-cols-2">
                    {result.data.equipment.map(({ id, name }) => (
                      <Checkbox
                        key={id}
                        name="equipment"
                        value={id}
                        label={name}
                        defaultChecked={room?.equipment.some((item) => item.id === id)}
                        onChange={() => clear('equipment')}
                      />
                    ))}
                  </div>
                  {errors.equipment && <p className="mt-2 text-xs leading-[18px] text-danger">{errors.equipment}</p>}
                </div>
                <FormField label="Описание" error={errors.description}>
                  <textarea
                    name="description"
                    rows={1}
                    maxLength={1000}
                    defaultValue={room?.description ?? undefined}
                    placeholder="Необязательно"
                    onChange={() => clear('description')}
                    className={textareaClass}
                  />
                </FormField>
              </fieldset>
              {problem && (
                <div className="mt-6">
                  <Notice title={problem.title} text={problem.text} />
                </div>
              )}
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button type="submit" value="publish" disabled={pending !== null} className={primaryButton}>
                  {pending === 'publish' ? 'Сохраняем…' : published ? 'Сохранить изменения' : room ? 'Опубликовать' : 'Добавить аудиторию'}
                </button>
                {!published && (
                  <button type="submit" value="save" disabled={pending !== null} className={secondaryButton}>
                    {pending === 'save' ? 'Сохраняем…' : 'Сохранить черновик'}
                  </button>
                )}
                {pending ? (
                  <button type="button" disabled className={secondaryButton}>
                    Отмена
                  </button>
                ) : (
                  <Link to="/admin" className={secondaryButton}>
                    {createdId && !room ? 'К списку аудиторий' : 'Отмена'}
                  </Link>
                )}
              </div>
            </section>
            <section className={panel} aria-labelledby="photo-title">
              <h2 id="photo-title" className="text-xl leading-7 font-bold">
                Фотография аудитории
              </h2>
              <div className="mt-6 flex flex-col items-center rounded-2xl border border-line bg-page p-6 text-center">
                {(preview || room?.photo_url) && (
                  <img src={preview || room?.photo_url || undefined} alt="Предпросмотр фотографии аудитории" className="mb-4 max-h-56 w-full rounded-lg object-contain" />
                )}
                <p className="max-w-full truncate text-sm leading-5">{photo ? photo.name : 'Добавьте фотографию'}</p>
                <p id="photo-format" className="mt-3 text-xs leading-[18px] text-muted">
                  JPG или PNG · до 10 МБ
                </p>
                <input
                  ref={fileInput}
                  type="file"
                  id="photo"
                  name="photo"
                  accept="image/jpeg,image/png"
                  className="peer sr-only"
                  disabled={pending !== null || photoUploaded}
                  aria-invalid={Boolean(errors.photo)}
                  aria-describedby={errors.photo ? 'photo-format photo-error' : 'photo-format'}
                  onChange={(event) => selectPhoto(event.currentTarget.files?.[0] ?? null)}
                />
                {!photoUploaded && (
                  <label
                    htmlFor="photo"
                    className={`${secondaryButton} mt-4 w-full max-w-60 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-disabled:cursor-default peer-disabled:text-muted`}
                  >
                    {photo ? 'Заменить файл' : 'Выбрать файл'}
                  </label>
                )}
                {!photoUploaded && (photo || errors.photo) && (
                  <button type="button" disabled={pending !== null} onClick={() => selectPhoto(null)} className={`${tertiaryButton} mt-2`}>
                    {photo ? 'Убрать фото' : 'Продолжить без фото'}
                  </button>
                )}
                {errors.photo && (
                  <p id="photo-error" role="alert" className="mt-2 text-xs leading-[18px] text-danger">
                    {errors.photo}
                  </p>
                )}
              </div>
            </section>
          </form>
        )}
      </div>
    </>
  );
}
