import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Trash2, Check, RotateCcw, Circle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppNotification, notificationService, NotificationCategory } from '../services/notificationService';
import { NotificationInboxError, type NotificationAction } from '../services/notificationInbox';
import NotificationThreadModal from '../components/NotificationThreadModal';
import NotificationDetailsModal from '../components/NotificationDetailsModal';

const tabs: { id: NotificationCategory; label: string }[] = [
  { id: 'support', label: 'ПОДДЕРЖКА' },
  { id: 'messages', label: 'СООБЩЕНИЯ' },
  { id: 'news', label: 'НОВОСТИ' },
];

type ViewFilter = 'inbox' | 'trash';

const NotificationsSession = ({ owner }: { owner: string }) => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<NotificationCategory>('support');
  const [view, setView] = useState<ViewFilter>('inbox');
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [selectedNotification, setSelectedNotification] = useState<AppNotification | null>(null);
  const [isThreadOpen, setIsThreadOpen] = useState(false);
  const [selectedNews, setSelectedNews] = useState<AppNotification | null>(null);
  const [isNewsModalOpen, setIsNewsModalOpen] = useState(false);

  const [listStatus, setListStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [revision, setRevision] = useState(0);
  const [mutationError, setMutationError] = useState('');
  const [busy, setBusy] = useState(false);
  const pendingWrite = useRef<AbortController | null>(null);

  const reload = () => {
    if (pendingWrite.current) return;
    setListStatus('loading');
    setMutationError('');
    setRevision(value => value + 1);
  };

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      controller.abort();
      setListStatus('error');
    }, 12000);
    void notificationService.getNotifications(owner, controller.signal).then(data => {
      if (!controller.signal.aborted) {
        setNotifications(data);
        setListStatus('ready');
      }
    }).catch(() => {
      if (!controller.signal.aborted) setListStatus('error');
    }).finally(() => window.clearTimeout(timeout));
    return () => { controller.abort(); window.clearTimeout(timeout); };
  }, [owner, revision]);

  useEffect(() => () => { pendingWrite.current?.abort(); pendingWrite.current = null; }, []);

  const filteredNotifications = useMemo(() => {
    return notifications.filter((item) => {
      const matchesCategory =
        item.category === activeTab ||
        (activeTab === 'messages' && item.category !== 'support' && item.category !== 'news');

      if (!matchesCategory) return false;

      if (view === 'trash') {
        return item.isDeleted;
      }

      return !item.isDeleted;
    });
  }, [notifications, activeTab, view]);

  const changeNotification = async (item: AppNotification, action: NotificationAction) => {
    if (pendingWrite.current || listStatus !== 'ready' || mutationError) return;
    const controller = new AbortController();
    pendingWrite.current = controller;
    setBusy(true);
    const isCurrent = () => pendingWrite.current === controller && !controller.signal.aborted;
    const message = 'Не удалось подтвердить изменение уведомления. Обновите список и проверьте состояние перед повтором.';
    const timeout = window.setTimeout(() => {
      if (!isCurrent()) return;
      controller.abort(); pendingWrite.current = null;
      setMutationError(message); setBusy(false);
    }, 12000);
    try {
      const confirmed = await notificationService.changeNotification(owner, item, action, controller.signal);
      if (!isCurrent()) return;
      setNotifications(previous => previous.map(current => current.id === confirmed.id ? confirmed : current));
      if (action === 'restore') setView('inbox');
    } catch (error) {
      if (isCurrent()) setMutationError(error instanceof NotificationInboxError && error.code === 'conflict'
        ? 'Уведомление уже изменилось. Обновите список перед повтором.' : message);
    } finally {
      window.clearTimeout(timeout);
      if (isCurrent()) { pendingWrite.current = null; setBusy(false); }
    }
  };
  const actionsBlocked = busy || Boolean(mutationError) || listStatus !== 'ready';

  const formatDate = (value: string) =>
    new Date(value).toLocaleDateString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });

  const handleClose = () => {
    navigate('/');
  };

  return (
    <>
      <div className="min-h-screen bg-white dark:bg-gray-900" style={{ minWidth: '360px' }}>
        <div className="max-w-[768px] mx-auto">
        {/* Header */}
        <header className="px-4 py-4 flex items-center justify-between border-b border-gray-200 dark:border-gray-800">
          <div className="flex-1"></div>
          <h1 className="text-lg font-semibold text-gray-900 dark:text-white flex-1 text-center uppercase">
            уведомления
          </h1>
          <div className="flex-1 flex justify-end">
            <button
              onClick={handleClose}
              className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"
              aria-label="Закрыть"
            >
              <svg className="w-6 h-6 text-gray-700 dark:text-gray-300" viewBox="0 0 24 24">
                <path
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M18 6L6 18M6 6l12 12"
                />
              </svg>
            </button>
          </div>
        </header>

        <main className="px-4 py-6 space-y-6">
          {/* Tabs */}
          <div className="flex gap-2">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 py-3 rounded-2xl font-semibold text-sm uppercase transition-colors border ${
                  activeTab === tab.id
                    ? 'bg-gray-900 text-white border-gray-900'
                    : 'bg-white text-gray-900 border-gray-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Notification List */}
          <div className="space-y-4">
            <div className="flex justify-end">
              <button type="button" className="text-sm font-medium underline disabled:opacity-50" disabled={busy || listStatus === 'loading'} onClick={reload}>Обновить список</button>
            </div>
            {mutationError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{mutationError}</p>}
            {busy && <p role="status" className="text-sm text-gray-500">Сохраняем изменение…</p>}
            {listStatus === 'loading' ? <p role="status" className="text-sm text-gray-500">Загружаем уведомления…</p>
              : listStatus === 'error' ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">Не удалось загрузить уведомления. Обновите список.</p>
              : filteredNotifications.length === 0 ? (
              <p className="text-center text-sm text-gray-500 dark:text-gray-400">
                Нет уведомлений в этой категории
              </p>
            ) : (
              filteredNotifications.map((notification) => (
                <div key={notification.id} className="space-y-2">
                  <div className="flex items-start justify-between">
                    <div className="flex items-start gap-3 flex-1">
                      <button
                        disabled={actionsBlocked}
                        onClick={() => void changeNotification(notification, notification.isRead ? 'unread' : 'read')}
                        className="mt-1"
                        aria-label={notification.isRead ? 'Сделать непрочитанным' : 'Пометить прочитанным'}
                      >
                        {notification.isRead ? (
                          <Check className="w-4 h-4 text-green-500" />
                        ) : (
                          <Circle className="w-4 h-4 fill-red-500 text-red-500" />
                        )}
                      </button>
                      {notification.category === 'support' ? (
                        <button
                          className="text-left flex-1"
                          onClick={() => {
                            if (!notification.isRead) void changeNotification(notification, 'read');
                            setSelectedNotification(notification);
                            setIsThreadOpen(true);
                          }}
                        >
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {formatDate(notification.date)}
                          </p>
                          <p className="text-sm font-semibold text-gray-900 dark:text-white">
                            {notification.title}
                          </p>
                          <p className="text-sm text-gray-700 dark:text-gray-300">{notification.message}</p>
                        </button>
                      ) : notification.category === 'news' ? (
                        <button
                          className="text-left flex-1"
                          onClick={() => {
                            if (!notification.isRead) void changeNotification(notification, 'read');
                            setSelectedNews(notification);
                            setIsNewsModalOpen(true);
                          }}
                        >
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {formatDate(notification.date)}
                          </p>
                          <p className="text-sm font-semibold text-gray-900 dark:text-white">
                            {notification.title}
                          </p>
                          <p className="text-sm text-gray-700 dark:text-gray-300 line-clamp-2">
                            {notification.message}
                          </p>
                        </button>
                      ) : (
                        <div className="text-left flex-1">
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {formatDate(notification.date)}
                          </p>
                          <p className="text-sm font-semibold text-gray-900 dark:text-white">
                            {notification.title}
                          </p>
                          <p className="text-sm text-gray-700 dark:text-gray-300">{notification.message}</p>
                        </div>
                      )}
                    </div>
                    {view === 'trash' ? (
                      <button
                        disabled={actionsBlocked}
                        onClick={() => void changeNotification(notification, 'restore')}
                        className="p-1 text-gray-400 hover:text-gray-600 transition-colors"
                        aria-label="Вернуть"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        disabled={actionsBlocked}
                        onClick={() => void changeNotification(notification, 'trash')}
                        className="p-1 text-gray-400 hover:text-gray-600 transition-colors"
                        aria-label="Удалить"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <div className="border-b border-gray-200 dark:border-gray-700"></div>
                </div>
              ))
            )}
          </div>

          {/* Bottom Controls */}
          <div className="flex justify-end text-sm font-semibold text-gray-400 uppercase">
            <button
              onClick={() => setView((prev) => (prev === 'trash' ? 'inbox' : 'trash'))}
              className={`px-4 ${view === 'trash' ? 'text-gray-900 dark:text-white' : ''}`}
            >
              корзина
            </button>
          </div>
        </main>
        </div>
      </div>

      {isThreadOpen && selectedNotification && <NotificationThreadModal
        key={`${owner}:${selectedNotification.id}`}
        isOpen
        notificationId={selectedNotification.id}
        notificationTitle={selectedNotification.title}
        onClose={() => setIsThreadOpen(false)}
      />}
      <NotificationDetailsModal
        isOpen={isNewsModalOpen}
        title={selectedNews?.title || ''}
        date={selectedNews?.date || ''}
        message={selectedNews?.message || ''}
        onClose={() => setIsNewsModalOpen(false)}
      />
    </>
  );
};

const Notifications = () => {
  const { user, authStatus } = useAuth();
  // The key drops all private rows, dialog state, and in-flight work on any
  // account transition before the replacement account can see this route.
  return authStatus === 'authenticated' && user?.id
    ? <NotificationsSession key={user.id} owner={user.id} />
    : null;
};

export default Notifications;

