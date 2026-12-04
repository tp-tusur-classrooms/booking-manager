import { isAxiosError } from 'axios';
import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api, type ApiError } from '../api';
import { FormField, inputClass, Notice, primaryButton, secondaryButton } from '../ui';

const fields = [
  { name: 'name', label: 'Имя', autocomplete: 'name' },
  { name: 'login', label: 'Логин', autocomplete: 'off' },
  { name: 'password', label: 'Пароль', autocomplete: 'new-password' },
  { name: 'confirm_password', label: 'Подтверждение пароля', autocomplete: 'new-password' },
] as const;

export function UserCreate() {
  const sending = useRef(false);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [created, setCreated] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const name = String(data.get('name') ?? '').trim();
    const login = String(data.get('login') ?? '').trim();
    const password = String(data.get('password') ?? '');
    const confirm_password = String(data.get('confirm_password') ?? '');
    const next: Record<string, string> = {};
    if (!name) next.name = 'Введите имя';
    else if (!/^[A-Za-zА-ЯЁа-яё -]{1,50}$/.test(name)) next.name = 'Только буквы, пробел и дефис, не больше 50 символов';
    if (!login) next.login = 'Введите логин';
    else if (!/^[A-Za-z0-9._-]{3,32}$/.test(login)) next.login = 'От 3 до 32 символов: латинские буквы, цифры и . _ -';
    if (!password) next.password = 'Введите пароль';
    else if (!/^[A-Za-z0-9!#$%&*+\-.<=>?@^_]{8,16}$/.test(password)) next.password = 'От 8 до 16 символов: латинские буквы, цифры и знаки';
    if (!confirm_password || password !== confirm_password) next.confirm_password = 'Пароли должны совпадать';
    setErrors(next);
    setMessage('');
    setCreated('');
    if (Object.keys(next).length) return;

    sending.current = true;
    setPending(true);
    try {
      const { data: user } = await api.post<{ login: string }>('/users', { name, login, password, confirm_password });
      form.reset();
      setCreated(user.login);
    } catch (error) {
      const response = isAxiosError<ApiError>(error) ? error.response : undefined;
      const issues = response?.data?.errors ?? [];
      const fieldErrors = Object.fromEntries(issues.filter((issue) => fields.some(({ name }) => name === issue.field))
        .map(({ field, message }) => [field, message]));
      if (response?.status === 409) fieldErrors.login ??= 'Такой логин уже занят';
      setErrors(fieldErrors);
      if (!Object.keys(fieldErrors).length) setMessage(response?.data?.message || 'Не удалось создать пользователя. Повторите попытку.');
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  return (
    <>
      <Link to="/admin" className="mb-6 inline-block text-sm text-accent">← К управлению</Link>
      <h1 className="text-[32px] leading-10 font-bold">Создать пользователя</h1>
      <p className="mt-2 text-sm text-muted">Новая учётная запись получит роль пользователя.</p>
      <form noValidate onSubmit={(event) => void submit(event)} aria-busy={pending}
        className="mt-8 max-w-[640px] rounded-2xl border border-line bg-white p-6 sm:p-8">
        {created && (
          <div className="mb-6">
            <Notice tone="success" title={`Пользователь ${created} создан`} text="Можно создать следующего или вернуться к списку аудиторий." />
          </div>
        )}
        {message && (
          <div className="mb-6">
            <Notice title="Не удалось создать пользователя" text={message} />
          </div>
        )}
        <fieldset disabled={pending} className="grid gap-5">
          {fields.map(({ name, label, autocomplete }) => (
            <FormField key={name} label={label} error={errors[name]}>
              <input name={name} required className={inputClass} autoComplete={autocomplete}
                type={autocomplete === 'new-password' ? 'password' : 'text'}
                onChange={() => setErrors((previous) => ({ ...previous, [name]: '' }))} />
            </FormField>
          ))}
          <div className="flex flex-wrap gap-3">
            <button type="submit" className={primaryButton}>{pending ? 'Создаём…' : 'Создать пользователя'}</button>
            <Link to="/admin" className={secondaryButton}>К списку аудиторий</Link>
          </div>
        </fieldset>
      </form>
    </>
  );
}
