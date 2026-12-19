import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import AccountSignOutButton from '../components/AccountSignOutButton';
import { useAuth } from '../context/AuthContext';
import {
  barcodeStates, isSupportId, makeSupportDiagnostics, supportCases, supportCategories, supportMailto, supportStatuses,
  SupportRequestError, type SupportCategory, type SupportDiagnostics, type SupportFilter, type SupportPage,
  type SupportStatus, type SupportThread,
} from '../services/supportCasesService';

const card = 'min-w-0 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800';
const muted = 'text-sm text-slate-600 dark:text-slate-300';
const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-700';
const primary = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600 disabled:opacity-50';
const field = 'block w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base dark:border-slate-600 dark:bg-slate-900';
const stamp = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow' });
const caution = 'Не указывайте пароли, коды входа, данные карт или личные медицинские сведения.';
const eventLabels = { created: 'Создано', replied: 'Отправлен ответ', assigned: 'Взято в работу', status_changed: 'Изменён статус' };

function useRemote<T>(key: string, get: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<{ key: string; data?: T; error?: boolean }>();
  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      controller.abort();
      setState({ key, error: true });
    }, 12000);
    void get(controller.signal)
      .then(data => { if (!controller.signal.aborted) setState({ key, data }); })
      .catch(() => { if (!controller.signal.aborted) setState({ key, error: true }); })
      .finally(() => window.clearTimeout(timeout));
    return () => { controller.abort(); window.clearTimeout(timeout); };
    // key represents the request arguments within the keyed account route.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state?.key === key ? state : undefined;
}

function requestError(error: unknown) {
  if (error instanceof SupportRequestError && error.code === '42501') return 'Недостаточно прав. Обновите страницу или войдите снова.';
  if (error instanceof SupportRequestError && error.code === '54000') return 'Слишком много обращений или ответов за короткое время. Повторите позже.';
  if (error instanceof SupportRequestError && error.code === '55000') return 'Статус или ответственный уже изменились. Обновите обращение.';
  if (error instanceof SupportRequestError && error.code === '22023') return 'Проверьте заполненные поля.';
  return 'Не удалось подтвердить действие. Обновите список или переписку, прежде чем повторять.';
}
function SupportHeader({ title, staff, back }: { title: string; staff: boolean; back?: () => void }) {
  return <header className="rounded-2xl bg-slate-900 px-4 py-5 text-white sm:px-6">
    <div className="mb-1 flex flex-wrap items-start justify-between gap-2">
      {back ? <button type="button" onClick={back} className="inline-flex min-h-11 items-center gap-2 text-sm text-slate-200"><ArrowLeft size={16}/>К списку</button>
        : <Link to={staff ? '/support' : '/profile'} className="inline-flex min-h-11 items-center gap-2 text-sm text-slate-200"><ArrowLeft size={16}/>Назад</Link>}
      {staff && <AccountSignOutButton />}
    </div>
    <h1 className="break-words text-2xl font-semibold sm:text-3xl">{title}</h1>
  </header>;
}
function Notice({ children, error }: { children: ReactNode; error?: boolean }) {
  return <p role={error ? 'alert' : 'status'} className={card + ' text-sm'}>{children}</p>;
}
function useAlive() {
  const ref = useRef(false);
  useEffect(() => { ref.current = true; return () => { ref.current = false; }; }, []);
  return ref;
}

function CaseForm({ onCreated, onCancel }: { onCreated: (id: string) => void; onCancel: () => void }) {
  const [category, setCategory] = useState<SupportCategory>('other');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [diagnostics, setDiagnostics] = useState<SupportDiagnostics>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  const alive = useAlive();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (locked.current || subject.trim().length < 4 || !message.trim()) return;
    locked.current = true; setBusy(true); setError('');
    try {
      const id = await supportCases.create(category, subject, message, diagnostics);
      if (alive.current) onCreated(id);
    } catch (e) { if (alive.current) setError(requestError(e)); }
    finally { locked.current = false; if (alive.current) setBusy(false); }
  };
  return <form className={card + ' space-y-4'} onSubmit={submit}>
    <h2 className="text-xl font-semibold">Новое обращение</h2>
    <label className="block text-sm font-medium">Тема обращения
      <select className={field + ' mt-1'} value={category} disabled={busy}
        onChange={e => { setCategory(e.target.value as SupportCategory); setDiagnostics({}); }}>
        {Object.entries(supportCategories).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
      </select>
    </label>
    <label className="block text-sm font-medium">Краткий заголовок
      <input className={field + ' mt-1'} value={subject} onChange={e => setSubject(e.target.value)} disabled={busy} minLength={4} maxLength={120} required />
    </label>
    <label className="block text-sm font-medium">Что произошло?
      <textarea className={field + ' mt-1 resize-y'} value={message} onChange={e => setMessage(e.target.value)}
        disabled={busy} rows={4} maxLength={2000} required aria-describedby="support-private-warning" />
    </label>
    <p className={muted} id="support-private-warning">{caution} Ответ будет в этом обращении.</p>
    {category === 'barcode' && <label className="block text-sm font-medium">Что случилось со штрихкодом? Необязательно
      <select className={field + ' mt-1'} value={diagnostics.barcodeState ?? ''} disabled={busy}
        onChange={e => setDiagnostics({ barcodeState: (e.target.value || undefined) as SupportDiagnostics['barcodeState'] })}>
        <option value="">Не указывать</option>
        {Object.entries(barcodeStates).map(([v, text]) => <option value={v} key={v}>{text}</option>)}
      </select>
    </label>}
    {category === 'login' && <p className={muted}>Если письмо не пришло, укажите в описании примерное время запроса, но не сам код. Если войти не получается, <a href={supportMailto} className="underline">напишите на почту поддержки</a>.</p>}
    {category === 'app' && <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Диагностика, если известна</legend>
      <label className="block text-sm">Версия приложения
        <input className={field} maxLength={32} pattern={"[0-9]{1,4}(\\.[0-9]{1,4}){1,3}"} placeholder="1.0.0" value={diagnostics.appVersion ?? ''}
          onChange={e => setDiagnostics({ ...diagnostics, appVersion: e.target.value })} disabled={busy} autoComplete="off" />
      </label>
      <label className="block text-sm">Код ошибки с экрана
        <input className={field} maxLength={32} pattern="[A-Z][A-Z_]{1,30}(_[0-9]{1,4})?" placeholder="SAVE_ERROR" value={diagnostics.errorCode ?? ''}
          onChange={e => setDiagnostics({ ...diagnostics, errorCode: e.target.value })} disabled={busy} autoComplete="off" />
      </label>
    </fieldset>}
    {error && <Notice error>{error}</Notice>}
    <div className="flex flex-wrap gap-2">
      <button type="submit" className={primary} disabled={busy || subject.trim().length < 4 || !message.trim()}>{busy ? 'Отправляем…' : 'Отправить обращение'}</button>
      <button type="button" className={button} disabled={busy} onClick={onCancel}>Отмена</button>
    </div>
  </form>;
}

function CaseThread({ id, staff, onExit }: { id: string; staff: boolean; onExit: () => void }) {
  const [revision, setRevision] = useState(0);
  const [before, setBefore] = useState<string | null>(null);
  const [newer, setNewer] = useState<SupportThread['messages']>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  const alive = useAlive();
  const data = useRemote((before ?? 'latest') + ':' + revision, signal => supportCases.get(id, staff, before, signal));
  const content = data?.data;
  const refresh = () => { setBefore(null); setNewer([]); setRevision(r => r + 1); };
  const submit = async (action: 'reply' | SupportStatus) => {
    if (locked.current || !content) return;
    locked.current = true; setBusy(true); setError('');
    try {
      if (action === 'reply') await supportCases.reply(id, staff, message);
      else await supportCases.setStatus(id, action);
      if (!alive.current) return;
      if (action === 'reply') setMessage('');
      refresh();
    } catch (e) { if (alive.current) setError(requestError(e)); }
    finally { locked.current = false; if (alive.current) setBusy(false); }
  };
  const diagnostics = content && makeSupportDiagnostics(content.ticket.category, content.diagnostics);
  return <>
    <SupportHeader title={content?.ticket.subject ?? 'Обращение'} staff={staff} back={onExit} />
    <div className="flex justify-end"><button type="button" className={button} onClick={refresh} disabled={busy}><RefreshCw size={16}/>Обновить</button></div>
    {!content ? <Notice error={data?.error}>{data?.error ? 'Не удалось открыть обращение. Возможно, нет доступа.' : 'Загружаем переписку…'}</Notice> : <>
      <div className={card + ' space-y-2'}>
        <p className={muted}>{supportCategories[content.ticket.category]} · {supportStatuses[content.ticket.status]}</p>
        {staff && <p className={muted}>Ответственный: {content.ticket.assigneeCode ?? 'Не назначен'}</p>}
        {staff && <label className="block text-sm font-medium">Статус обращения
          <select className={field + ' mt-1'} value={content.ticket.status} disabled={busy}
            onChange={e => void submit(e.target.value as SupportStatus)}>
            {Object.entries(supportStatuses).filter(([id]) => id === content.ticket.status ||
              (id !== 'new' && (content.ticket.status !== 'closed' || id === 'in_progress')))
              .map(([id, label]) => <option value={id} key={id}>{label}</option>)}
          </select>
        </label>}
        {staff && diagnostics && Object.keys(diagnostics).length > 0 && <div className="text-sm">
          <h2 className="font-semibold">Диагностика от пользователя</h2>
          {diagnostics.barcodeState && <p>{barcodeStates[diagnostics.barcodeState]}</p>}
          {diagnostics.appVersion && <p>Версия: {diagnostics.appVersion}</p>}
          {diagnostics.errorCode && <p>Код ошибки: {diagnostics.errorCode}</p>}
        </div>}
      </div>
      <section className={card + ' space-y-3'} aria-label="Переписка">
        {content.nextBefore && <button className={button} type="button" disabled={busy} onClick={() => {
          setNewer(prior => [...content.messages, ...prior]); setBefore(content.nextBefore);
        }}>Показать более ранние сообщения</button>}
        <ol className="space-y-3">{[...content.messages, ...newer].map(item => <li key={item.id}
          className="rounded-xl bg-slate-100 p-3 dark:bg-slate-900">
          <p className={muted}>{item.author === 'support' ? 'Поддержка' : staff ? 'Пользователь' : 'Вы'} · {stamp.format(new Date(item.at))} МСК</p>
          <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{item.text}</p>
        </li>)}</ol>
      </section>
      {content.ticket.status !== 'closed' ? <form className={card + ' space-y-2'} onSubmit={e => { e.preventDefault(); if (message.trim()) void submit('reply'); }}>
        <label className="block text-sm font-medium">Ответ
          <textarea className={field + ' mt-1 resize-y'} aria-describedby="support-reply-warning" rows={3}
            maxLength={2000} disabled={busy} value={message} onChange={e => setMessage(e.target.value)} />
        </label>
        <p className={muted} id="support-reply-warning">{caution}</p>
        <button type="submit" className={primary} disabled={busy || !message.trim()}>{busy ? 'Отправляем…' : 'Отправить ответ'}</button>
      </form> : <Notice>Обращение закрыто.{!staff && ' Если вопрос остался, создайте новое.'}</Notice>}
      {staff && <details className={card}>
        <summary className="cursor-pointer font-semibold">История действий</summary>
        <ol className="mt-3 space-y-2">{content.events.map((event, index) => <li key={index} className={muted}>
          {eventLabels[event.action]}{event.status ? ': ' + supportStatuses[event.status] : ''} · {event.actorCode ?? 'Автор обращения'} · {stamp.format(new Date(event.at))} МСК
        </li>)}</ol>
      </details>}
    </>}
    {error && <Notice error>{error}</Notice>}
  </>;
}

function CaseQueue({ staff }: { staff: boolean }) {
  const [status, setStatus] = useState<SupportFilter>('all');
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [form, setForm] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const access = useRemote('staff-access:' + revision, supportCases.canStaff);
  const allowed = access?.data === true;
  const list = useRemote<SupportPage>([staff, allowed, status, page, revision, selected, form].join(':'),
    signal => (staff && !allowed) || selected || form ? Promise.resolve({ items: [], hasMore: false }) : supportCases.list(staff, status, page, signal));
  const onExit = () => { setSelected(null); setForm(false); setRevision(r => r + 1); };
  if (staff && !allowed) return <>
    <SupportHeader title="Рабочее место поддержки" staff />
    <Notice error={access?.error || access?.data === false}>{access?.error ? 'Не удалось проверить доступ.' : access?.data === false ? 'Нет доступа к очереди поддержки.' : 'Проверяем права поддержки…'}</Notice>
    {access?.error && <button className={button} type="button" onClick={() => setRevision(r => r + 1)}>Повторить</button>}
  </>;
  if (selected && isSupportId(selected)) return <CaseThread key={selected} id={selected} staff={staff} onExit={onExit} />;
  if (form && !staff) return <>
    <SupportHeader title="Мои обращения" staff={false} back={onExit} />
    <CaseForm onCancel={onExit} onCreated={id => { setForm(false); setSelected(id); }} />
  </>;
  return <>
    <SupportHeader title={staff ? 'Обращения' : 'Мои обращения'} staff={staff} />
    <div className="flex flex-wrap gap-2">
      {!staff && <button type="button" className={primary} onClick={() => setForm(true)}>Новое обращение</button>}
      <button type="button" className={button} onClick={() => setRevision(r => r + 1)}><RefreshCw size={16}/>Обновить</button>
      {!staff && allowed && <Link className={button} to="/support/workspace">Рабочее место поддержки</Link>}
    </div>
    <label className={card + ' block text-sm font-medium'}>Статус
      <select className={field + ' mt-1'} value={status} onChange={e => { setStatus(e.target.value as SupportFilter); setPage(0); }}>
        <option value="all">Все обращения</option>
        {Object.entries(supportStatuses).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
      </select>
    </label>
    {!list?.data ? <Notice error={list?.error}>{list?.error ? 'Не удалось загрузить список. Нажмите «Обновить».' : 'Загружаем обращения…'}</Notice>
      : list.data.items.length ? <ul className="space-y-2">{list.data.items.map(item => <li key={item.id}>
        <button type="button" className={card + ' block w-full break-words text-left hover:border-teal-600 focus-visible:outline-teal-700'}
          onClick={() => setSelected(item.id)}>
          <span className="block font-semibold [overflow-wrap:anywhere]">{item.subject}</span>
          <span className={muted + ' block'}>{supportCategories[item.category]} · {supportStatuses[item.status]}</span>
          {staff && <span className={muted + ' block'}>{item.assigneeCode ? 'Ответственный: ' + item.assigneeCode : 'Не назначен'}</span>}
          <span className={muted + ' block'}>Обновлено: {stamp.format(new Date(item.updatedAt))} МСК</span>
        </button>
      </li>)}</ul> : <Notice>Обращений в этом списке пока нет.</Notice>}
    {list?.data && (page > 0 || list.data.hasMore) && <nav aria-label="Страницы обращений" className="flex flex-wrap gap-2">
      <button type="button" className={button} onClick={() => setPage(p => p - 1)} disabled={page === 0}><ChevronLeft size={16}/>Назад</button>
      <button type="button" className={button} onClick={() => setPage(p => p + 1)} disabled={!list.data.hasMore}>Далее<ChevronRight size={16}/></button>
    </nav>}
    {!staff && <p className={muted}>Не получается войти в POTOK? <a href={supportMailto} className="underline">Почта поддержки</a>.</p>}
  </>;
}
export default function SupportCases({ staff = false }: { staff?: boolean }) {
  const { user, authStatus } = useAuth();
  return <main className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
    <div className="mx-auto max-w-3xl space-y-4 px-4 pb-28 pt-5 sm:px-7">
      <CaseQueue key={String(staff) + ':' + (user?.id ?? authStatus)} staff={staff} />
    </div>
  </main>;
}
