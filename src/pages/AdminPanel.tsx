import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { Activity, ArrowLeft, ChevronLeft, ChevronRight, History, LayoutDashboard, PackageCheck, RefreshCw, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAdminAccess } from '../hooks/useAdminAccess';
import { supportStaffEnabled } from '../services/supportCasesService';
import AccountSignOutButton from '../components/AccountSignOutButton';
import AdminOfferEditDialog from '../components/AdminOfferEditDialog';
import { adminWorkspace, eligibleOfferKeys, type AccountFilter, type AdminAuditAction, type AdminOffer, type OfferIssue, type OfferStatus } from '../services/adminWorkspaceService';

const surface = 'rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800';
const muted = 'text-slate-600 dark:text-slate-300';
const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-medium hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-700';
const primary = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-teal-800 px-4 text-sm font-semibold text-white hover:bg-teal-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600 disabled:opacity-50';
const number = new Intl.NumberFormat('ru-RU');
const dayLabel = (iso: string) => new Date(iso.length === 10 ? iso + 'T12:00:00+03:00' : iso)
  .toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' });

function useAdminResource<T>(load: (signal: AbortSignal) => Promise<T>, key: string, version: number) {
  const requestId = key + ':' + version;
  const [state, setState] = useState<{ id: string; data?: T; error?: boolean }>();
  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      controller.abort();
      setState({ id: requestId, error: true });
    }, 10_000);
    void load(controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ id: requestId, data });
    }).catch(() => {
      if (!controller.signal.aborted) setState({ id: requestId, error: true });
    }).finally(() => window.clearTimeout(timeout));
    return () => { controller.abort(); window.clearTimeout(timeout); };
    // key and version describe the query. The caller supplies its arguments in key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestId]);
  return state?.id === requestId ? state : undefined;
}

function Toolbar({ title, children, refresh }: { title: string; children?: ReactNode; refresh: () => void }) {
  return <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
    <div><h2 className="text-xl font-semibold">{title}</h2>
      {children && <div className={'mt-1 text-sm ' + muted}>{children}</div>}</div>
    <button type="button" className={button} onClick={refresh}><RefreshCw size={15} />Обновить</button>
  </div>;
}

function LoadState({ failed }: { failed?: boolean }) {
  return failed
    ? <p role="alert" className={surface + ' p-5'}>Не удалось загрузить данные. Нажмите «Обновить». Если ошибка повторится, проверьте доступ и подключение админки к базе.</p>
    : <p role="status" className={surface + ' p-5'}>Загружаем данные…</p>;
}

function Overview() {
  const [version, setVersion] = useState(0);
  const state = useAdminResource(adminWorkspace.overview, 'overview', version);
  const d = state?.data;
  const metricState = useAdminResource(adminWorkspace.aggregateUsage, 'aggregate-usage', version);
  const metrics = metricState?.data;
  const cards = d ? [
    ['Зарегистрировано', d.registered, 'Подтверждённые, не удалённые аккаунты'],
    ['Доступ к Premium', d.premiumAccess, 'Активный доступ, не число оплат'],
    ['Сейчас в POTOK', d.online, 'Сигнал открытого веб-приложения за 2 минуты'],
    ['Не входили 30+ дней', d.inactive, 'По последнему входу. Без даты входа: ' + number.format(d.noSignIn)],
    ['Удаления в журнале', d.deletions, d.deletionsSince ? 'С ' + dayLabel(d.deletionsSince) + '. Не за всё время' : 'Доступной истории нет'],
  ] as const : [];
  const usage = d ? [
    { label: 'Дневник питания', count: d.nutrition }, { label: 'Дневник тренировок', count: d.workouts },
    { label: 'Цели', count: d.goals }, { label: 'Замеры', count: d.measurements },
  ].sort((a, b) => b.count - a.count) : [];
  return <>
    <Toolbar title="Сводка" refresh={() => setVersion(v => v + 1)}>Пользователи и активность POTOK</Toolbar>
    {!d ? <LoadState failed={state?.error} /> : <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map(([label, count, help]) => <article className={surface + ' p-4'} key={label}>
          <div className={'text-sm font-medium ' + muted}>{label}</div>
          <div className="mt-1 text-3xl font-semibold tabular-nums">{count == null ? '—' : number.format(count)}</div>
          <p className={'mt-2 text-sm ' + muted}>{help}</p>
        </article>)}
      </div>
      <section className={surface + ' mt-5 p-4 sm:p-5'}>
        <h3 className="flex items-center gap-2 font-semibold"><Activity size={18} />Чем пользуются за 30 дней</h3>
        <p className={'mt-1 text-sm ' + muted}>Уникальные аккаунты, которые что-то записали или изменили. Не просмотры экранов.</p>
        <ul className="mt-4 space-y-3">{usage.map(row => <li className="border-t border-slate-200 pt-3 dark:border-slate-700" key={row.label}>
          <div className="flex items-center justify-between gap-3"><span>{row.label}</span><strong className="tabular-nums">{number.format(row.count)}</strong></div>
          <div aria-hidden="true" className="mt-2 h-1.5 rounded-full bg-slate-100 dark:bg-slate-700">
            <div className="h-full rounded-full bg-teal-600" style={{ width: (100 * row.count / Math.max(usage[0].count, 1)) + '%' }} />
          </div>
        </li>)}</ul>
      </section>
      <section className={surface + ' mt-5 p-4 sm:p-5'}>
        <h3 className="font-semibold">Поиск и действия за 30 дней</h3>
        <p className={'mt-1 text-sm ' + muted}>Общие счётчики событий с начала сбора. Не уникальные пользователи. Запросы и данные дневников не записываются в аналитику.</p>
        {!metrics ? <p className={'mt-2 text-sm ' + muted}>{metricState?.error ? 'Общие счётчики пока недоступны.' : 'Загружаем счётчики…'}</p> :
          <dl className="mt-3 grid gap-2 sm:grid-cols-2">
            {([
              ['Поиск по названию: найдено', metrics.textFound],
              ['Поиск по названию: не найдено', metrics.textMissed],
              ['Штрихкод: найдено', metrics.barcodeFound],
              ['Штрихкод: не найдено', metrics.barcodeMissed],
              ['Добавлено продуктов в дневник', metrics.usage.addFood],
              ['Сохранено рецептов', metrics.usage.saveRecipe],
              ['Создано привычек', metrics.usage.createHabit],
              ['Отмечено выполнение привычек', metrics.usage.completeHabit],
            ] as const).map(([label, total]) => <div key={label} className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2 dark:border-slate-700">
              <dt className="text-sm">{label}</dt><dd className="font-semibold tabular-nums">{number.format(total)}</dd>
            </div>)}
          </dl>}
      </section>
    </>}
  </>;
}

function Pagination({ page, hasMore, setPage }: { page: number; hasMore?: boolean; setPage: (value: number) => void }) {
  if (!page && !hasMore) return null;
  return <div className="mt-4 flex flex-wrap items-center justify-between gap-2" aria-label="Страницы">
    <button type="button" className={button} disabled={!page} onClick={() => setPage(page - 1)}><ChevronLeft size={16}/>Назад</button>
    <span className="text-sm">Страница {page + 1}</span>
    <button type="button" className={button} disabled={!hasMore} onClick={() => setPage(page + 1)}>Дальше<ChevronRight size={16}/></button>
  </div>;
}

const accountFilters: Record<AccountFilter, string> = { all: 'Все аккаунты', online: 'Сейчас в POTOK', offline: 'Нет сигнала', inactive: 'Не входили 30+ дней' };
function Accounts() {
  const [filter, setFilter] = useState<AccountFilter>('all');
  const [page, setPage] = useState(0);
  const [version, setVersion] = useState(0);
  const state = useAdminResource(s => adminWorkspace.accounts(filter, page, s), filter + ':' + page, version);
  const d = state?.data;
  return <>
    <Toolbar title="Пользователи" refresh={() => setVersion(v => v + 1)}>Почта, телефоны и личные дневники не выводятся.</Toolbar>
    <label className="mb-4 flex flex-wrap items-center gap-2 text-sm">Показать
      <select className={button + ' bg-white dark:bg-slate-800'} value={filter} onChange={e => { setFilter(e.target.value as AccountFilter); setPage(0); }}>
        {Object.entries(accountFilters).map(([k, v]) => <option value={k} key={k}>{v}</option>)}
      </select>
    </label>
    {!d ? <LoadState failed={state?.error} /> : <>
      {!d.presenceAvailable && <p className={muted + ' mb-3 text-sm'}>Онлайн-статус пока недоступен.</p>}
      <div className={surface}>
        {!d.items.length ? <p className="p-5">Нет аккаунтов для этого фильтра.</p> :
          <ul className="divide-y divide-slate-200 dark:divide-slate-700">{d.items.map((row, i) => <li key={row.code + i} className="flex flex-wrap items-center justify-between gap-2 p-4">
            <div><div className="font-medium">Аккаунт · {row.code}</div>
              <p className={muted + ' text-sm'}>{row.lastSignInDay ? 'Вход: ' + dayLabel(row.lastSignInDay) : 'Нет даты входа'}</p></div>
            <span className={'rounded-full px-3 py-1 text-sm ' + (row.online === true ? 'bg-teal-100 text-teal-900' : 'bg-slate-100 text-slate-700')}>{row.online === null ? 'Статус недоступен' : row.online ? 'Сейчас в POTOK' : 'Нет сигнала'}</span>
          </li>)}</ul>}
      </div>
      <Pagination page={page} hasMore={d.hasMore} setPage={setPage} />
    </>}
  </>;
}

const issues: Record<OfferIssue, string> = {
  duplicate_queue: 'Возможный дубль в заявках', duplicate_catalog: 'Возможный дубль в каталоге',
  check_basis: 'Нужно сверить единицу порции', check_nutrition: 'Нужно сверить КБЖУ', check_barcode: 'Нужно сверить штрихкод',
};
const basis = { grams: '100 г', PER_100_ML: '100 мл', PER_PORTION: 'порцию' };
const statusLabels: Record<OfferStatus, string> = { pending: 'На проверке', accepted: 'Подтверждённые', rejected: 'Отклонённые' };

const auditLabels: Record<AdminAuditAction, string> = {
  corrected: 'Исправлена заявка', published: 'Опубликована карточка',
  rejected: 'Отклонена заявка', hidden: 'Снята с публикации',
};
const auditTime = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Moscow',
});
function AdminAudit() {
  const [page, setPage] = useState(0);
  const [version, setVersion] = useState(0);
  const state = useAdminResource(signal => adminWorkspace.audit(page, signal), 'audit:' + page, version);
  const data = state?.data;
  return <>
    <Toolbar title="Журнал действий" refresh={() => setVersion(v => v + 1)}>
      Здесь только действия после включения журнала. Время московское.
    </Toolbar>
    {!data ? <LoadState failed={state?.error} /> : <>
      {!data.items.length ? <p className={surface + ' p-5'}>Записей пока нет.</p> :
        <ul className="space-y-3">{data.items.map((row, i) => <li className={surface + ' p-4'} key={row.key + ':' + row.at + ':' + i}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold">{auditLabels[row.action]}</h3>
            <time className={muted + ' text-sm'} dateTime={row.at}>{auditTime.format(new Date(row.at))}</time>
          </div>
          <p className="mt-1 break-words">{row.productName}</p>
          <p className={muted + ' mt-1 text-sm'}>{row.isCurrentActor ? 'Вы' : row.actorCode ? 'Администратор · ' + row.actorCode : 'Администратор'}</p>
        </li>)}</ul>}
      <Pagination page={page} hasMore={data.hasMore} setPage={setPage} />
    </>}
  </>;
}

type ReviewAction = 'accepted' | 'rejected' | 'hidden';
function OfferCard({ offer, status, disabled, onEdit, onSelect }: {
  offer: AdminOffer; status: OfferStatus; disabled: boolean; onEdit: () => void; onSelect: (action: ReviewAction) => void;
}) {
  const p = offer.product;
  return <li className={surface + ' p-4'}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><h3 className="break-words font-semibold">{p.name}</h3>
        <p className={muted + ' break-words text-sm'}>{p.brand || 'Без бренда'} · {p.barcode || 'Без штрихкода'}</p></div>
      {offer.issue && <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-medium text-amber-950">{issues[offer.issue]}</span>}
    </div>
    {offer.conflict && <p className={muted + ' mt-2 break-words text-sm'}>Совпадение: {offer.conflict.name}
      {offer.conflict.brand && ' · ' + offer.conflict.brand}{offer.conflict.barcode && ' · ' + offer.conflict.barcode}</p>}
    <p className="mt-3 text-sm">На {basis[p.basis]}: {number.format(p.calories)} ккал · Б {number.format(p.protein)} · Ж {number.format(p.fat)} · У {number.format(p.carbs)}</p>
    <p className={muted + ' mt-1 text-xs'}>Получено {dayLabel(offer.date)}</p>
    {status === 'accepted' && <>
      <p className={muted + ' mt-2 text-sm'}>{offer.hidden ? 'Снята с публикации' : offer.published ? 'В общем каталоге' : 'Не опубликован'}</p>
      {offer.published && !offer.hidden && <button type="button" disabled={disabled}
        onClick={() => onSelect('hidden')} className={button + ' mt-3 text-red-700 dark:text-red-300'}>Снять с публикации</button>}
    </>}
    {status === 'pending' && <div className="mt-4 flex flex-wrap gap-2">
      {!offer.issue && <button type="button" disabled={disabled} onClick={() => onSelect('accepted')} className={button}>Подтвердить и опубликовать</button>}
      <button type="button" disabled={disabled} onClick={onEdit} className={button}>Исправить</button>
      <button type="button" disabled={disabled} onClick={() => onSelect('rejected')} className={button + ' text-red-700 dark:text-red-300'}>Удалить из очереди</button>
    </div>}
  </li>;
}

// Auth/session refresh can stall before the HTTP request exists. Stop the
// admin UI even if an underlying request does not honour abort immediately.
const waitForAdminMutation = <T,>(operation: Promise<T>, signal: AbortSignal): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const stop = () => reject(new Error('admin_interrupted'));
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
    void operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });

type ReviewDecision = { keys: string[]; status: ReviewAction; target?: string };
function Offers() {
  const [status, setStatus] = useState<OfferStatus>('pending');
  const [page, setPage] = useState(0);
  const [version, setVersion] = useState(0);
  const [review, setReview] = useState<ReviewDecision>();
  const [editing, setEditing] = useState<AdminOffer>();
  const [editError, setEditError] = useState<string>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController>();
  const dialog = useRef<HTMLDialogElement>(null);
  const state = useAdminResource(s => adminWorkspace.offers(status, page, s), status + ':' + page, version);
  const d = state?.data;
  const keys = status === 'pending' && d ? eligibleOfferKeys(d.items) : [];
  useEffect(() => { if (review && !dialog.current?.open) dialog.current?.showModal(); }, [review]);
  useEffect(() => () => request.current?.abort(), []);
  const close = () => { dialog.current?.close(); setReview(undefined); };
  const submit = async () => {
    if (!review || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setNotice('');
    const timeout = window.setTimeout(() => controller.abort('timeout'), 10_000);
    try {
      if (review.status === 'hidden') {
        const result = await waitForAdminMutation(adminWorkspace.hide(review.keys[0], controller.signal), controller.signal);
        if (!controller.signal.aborted) setNotice(result.changed
          ? 'Карточка снята с публикации. Старые записи в дневниках не изменились.'
          : 'Карточка уже снята с публикации или недоступна.');
      } else {
        const result = await waitForAdminMutation(adminWorkspace.review(review.keys, review.status, controller.signal), controller.signal);
        if (!controller.signal.aborted) {
          setNotice(result.changed + (review.status === 'accepted' ? ' опубликовано' : ' отклонено') + (result.skipped ? ', пропущено: ' + result.skipped : '') + '.');
        }
      }
    } catch {
      if (!controller.signal.aborted || controller.signal.reason === 'timeout') {
        setNotice('Ответ не получен. Очередь обновлена: проверьте статус перед повтором.');
      }
    } finally {
      window.clearTimeout(timeout);
      request.current = undefined;
      if (!controller.signal.aborted || controller.signal.reason === 'timeout') {
        setBusy(false); close(); setVersion(v => v + 1);
      }
    }
  };
  const correct = async (product: AdminOffer['product']) => {
    if (!editing || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setEditError(undefined);
    setNotice('');
    const timeout = window.setTimeout(() => controller.abort('timeout'), 10_000);
    try {
      const result = await waitForAdminMutation(adminWorkspace.correct(editing.key, product, controller.signal), controller.signal);
      if (controller.signal.aborted) {
        if (controller.signal.reason === 'timeout') throw new Error('admin_timeout');
        return;
      }
      setEditing(undefined);
      setNotice(result.changed ? 'Исправление сохранено. Заявка осталась на проверке.' : 'Изменений нет. Заявка осталась на проверке.');
      setVersion(v => v + 1);
    } catch (error) {
      if (controller.signal.aborted && controller.signal.reason !== 'timeout') return;
      const code = error instanceof Error ? error.message : '';
      if (code === 'offer_duplicate') {
        setEditError('Такая заявка уже есть. Сверьте данные с этикеткой.');
      } else if (code === 'offer_invalid') {
        setEditError('Данные не прошли проверку. Сверьте название, штрихкод и КБЖУ.');
      } else {
        setEditing(undefined);
        setNotice(code === 'offer_stale'
          ? 'Заявка уже изменилась. Очередь обновлена.'
          : 'Сохранение не подтверждено. Очередь обновлена, проверьте заявку перед повтором.');
        setVersion(v => v + 1);
      }
    } finally {
      window.clearTimeout(timeout);
      request.current = undefined;
      if (!controller.signal.aborted || controller.signal.reason === 'timeout') setBusy(false);
    }
  };
  return <>
    <Toolbar title="Заявки на продукты" refresh={() => { if (!busy) setVersion(v => v + 1); }}>
      Здесь только добровольно переданные карточки. После подтверждения продукт появляется в общем каталоге.
    </Toolbar>
    <div className="mb-4 flex flex-wrap gap-2">
      {Object.entries(statusLabels).map(([value, label]) => <button type="button" aria-pressed={status === value}
        disabled={busy} onClick={() => { setStatus(value as OfferStatus); setPage(0); setNotice(''); }}
        className={button + (status === value ? ' bg-teal-100 text-teal-950 dark:bg-teal-900 dark:text-teal-100' : '')} key={value}>{label}</button>)}
    </div>
    {notice && <p role="status" className={surface + ' mb-3 p-3 text-sm'}>{notice}</p>}
    {!d ? <LoadState failed={state?.error} /> : <>
      {status === 'pending' && d.items.length > 0 && <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className={muted + ' text-sm'}>На этой странице: {d.items.length}. Без замечаний: {keys.length}.</p>
        <button type="button" disabled={!keys.length || busy} className={primary}
          onClick={() => setReview({ keys, status: 'accepted' })}>Опубликовать все без замечаний ({keys.length})</button>
      </div>}
      {!d.items.length ? <p className={surface + ' p-5'}>Заявок в этом разделе нет.</p> :
        <ul className="space-y-3">{d.items.map(offer => <OfferCard key={offer.key} offer={offer} status={status}
          disabled={busy} onEdit={() => { setEditError(undefined); setEditing(offer); }}
          onSelect={targetStatus => setReview({ keys: [offer.key], status: targetStatus, target: offer.product.name })} />)}</ul>}
      <Pagination page={page} hasMore={d.hasMore} setPage={setPage} />
    </>}
    {editing && <AdminOfferEditDialog key={editing.key} offer={editing} busy={busy} error={editError}
      onDismiss={() => { setEditError(undefined); setEditing(undefined); }} onSave={product => void correct(product)} />}
    {review && <dialog ref={dialog} onCancel={e => { e.preventDefault(); if (!busy) close(); }}
      aria-labelledby="review-title" className={surface + ' w-[calc(100%-2rem)] max-w-md p-5 text-slate-900 backdrop:bg-slate-900/50 dark:text-slate-100'}>
      <h3 id="review-title" className="text-lg font-semibold">{review.status === 'accepted' ? 'Подтвердить публикацию?' : review.status === 'hidden' ? 'Снять карточку с публикации?' : 'Удалить заявку из очереди?'}</h3>
      <p className={muted + ' mt-2 break-words text-sm'}>{review.target || 'Заявок на этой странице: ' + review.keys.length + '.'}</p>
      <p className={muted + ' mt-2 text-sm'}>{review.status === 'accepted' ? 'Карточки без конфликтов появятся в общем каталоге. Существующие продукты и дневники не изменятся.' : review.status === 'hidden'
        ? 'Карточка исчезнет из общего поиска по названию и штрихкоду. Старые записи в дневниках и личные карточки не изменятся.'
        : 'Заявка останется в отклонённых. Личный продукт пользователя и общий каталог не изменятся.'}</p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className={button} autoFocus disabled={busy} onClick={close}>Отмена</button>
        <button type="button" className={primary} disabled={busy} onClick={() => void submit()}>
          {busy ? 'Проверяем…' : review.status === 'accepted' ? 'Опубликовать' : review.status === 'hidden' ? 'Снять с публикации' : 'Удалить из очереди'}
        </button>
      </div>
    </dialog>}
  </>;
}

const tabs = [
  { id: 'overview', label: 'Сводка', Icon: LayoutDashboard },
  { id: 'users', label: 'Пользователи', Icon: Users },
  { id: 'products', label: 'Заявки на продукты', Icon: PackageCheck },
  { id: 'audit', label: 'Журнал', Icon: History },
] as const;

function AdminPanelSession() {
  const { user, profile, authStatus } = useAuth();
  const access = useAdminAccess({ authStatus, user, profile });
  const [params, setParams] = useSearchParams();
  const tab = tabs.find(item => item.id === params.get('section'))?.id ?? 'overview';

  if (access === 'checking') return <main className="p-5" role="status">Проверяем права администратора…</main>;
  if (access !== 'allowed' || !user) return <Navigate to="/" replace />;

  return <main key={user.id} className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
    <div className="mx-auto max-w-5xl px-4 pb-8 pt-5 sm:px-7">
      <header className="rounded-2xl bg-slate-900 px-4 py-5 text-white sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <Link className="mb-2 inline-flex min-h-11 items-center gap-2 text-sm text-slate-200 hover:text-white" to="/"><ArrowLeft size={16}/>Вернуться в POTOK</Link>
          <AccountSignOutButton />
        </div>
        <p className="text-xs font-semibold tracking-widest text-teal-300">POTOK · УПРАВЛЕНИЕ</p>
        <h1 className="mt-1 text-2xl font-semibold sm:text-3xl">Панель администратора</h1>
      </header>
      <nav aria-label="Разделы админки" className="my-4 flex flex-wrap gap-2">
        {tabs.map(({ id, label, Icon }) => <button key={id} type="button" aria-current={tab === id ? 'page' : undefined}
          className={button + (tab === id ? ' bg-teal-100 text-teal-950 dark:bg-teal-900 dark:text-teal-100' : ' bg-white dark:bg-slate-800')}
          onClick={() => setParams(id === 'overview' ? {} : { section: id })}><Icon size={16} aria-hidden="true" />{label}</button>)}
      </nav>
      {supportStaffEnabled && <Link className={button + ' mb-4 bg-white dark:bg-slate-800'} to="/support/workspace">Обращения</Link>}
      {tab === 'overview' ? <Overview /> : tab === 'users' ? <Accounts /> : tab === 'audit' ? <AdminAudit /> : <Offers />}
    </div>
  </main>;
}

export default function AdminPanel() {
  const { user, authStatus } = useAuth();
  return <AdminPanelSession key={user?.id ?? authStatus} />;
}
