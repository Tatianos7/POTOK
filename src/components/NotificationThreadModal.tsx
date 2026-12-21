import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { notificationService, type ThreadMessage } from '../services/notificationService';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { supportCasesEnabled, supportMailto } from '../services/supportCasesService';

interface NotificationThreadModalProps {
  isOpen: boolean;
  notificationId: string | null;
  notificationTitle: string;
  onClose: () => void;
}

const NotificationThreadModal = ({
  isOpen,
  notificationId,
  notificationTitle,
  onClose,
}: NotificationThreadModalProps) => {
  const { user, authStatus } = useAuth();
  const [state, setState] = useState<{ key: string; messages?: ThreadMessage[]; error?: boolean }>();
  const [revision, setRevision] = useState(0);
  const key = `${user?.id ?? ''}:${notificationId ?? ''}:${revision}`;
  const current = state?.key === key ? state : undefined;
  const messages = current?.messages ?? [];
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen || authStatus !== 'authenticated' || !user?.id || !notificationId) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => { controller.abort(); setState({ key, error: true }); }, 12000);
    void notificationService.getThread(user.id, notificationId, controller.signal).then(thread => {
      if (!controller.signal.aborted) setState({ key, messages: thread });
    }).catch(() => {
      if (!controller.signal.aborted) setState({ key, error: true });
    }).finally(() => window.clearTimeout(timeout));
    return () => { controller.abort(); window.clearTimeout(timeout); };
  }, [isOpen, authStatus, user?.id, notificationId, key]);

  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [messages]);

  if (!isOpen || !notificationId || authStatus !== 'authenticated' || !user?.id) return null;

  const handleClose = onClose;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black bg-opacity-50 px-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleClose();
        }
      }}
    >
      <div className="bg-white dark:bg-gray-900 rounded-2xl w-full max-w-md shadow-xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-800">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white flex-1 text-center uppercase">
            {notificationTitle}
          </h2>
          <button
            onClick={handleClose}
            className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5 text-gray-500 dark:text-gray-300" />
          </button>
        </div>

        <div
          ref={containerRef}
          className="flex-1 px-6 py-4 space-y-4 overflow-y-auto bg-gray-50 dark:bg-gray-800"
        >
          {!current ? <p role="status" className="text-sm text-gray-500">Загружаем историю…</p>
            : current.error ? <div role="alert" className="text-sm text-red-700 dark:text-red-300">Не удалось загрузить историю уведомления.<button type="button" className="block mt-2 underline" onClick={() => setRevision(value => value + 1)}>Повторить</button></div>
            : messages.length === 0 ? <p className="text-sm text-gray-500">История уведомления пуста.</p> : null}
          {messages.map((message) => (
            <div
              key={message.id}
              className={`flex ${message.isUser ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm ${
                  message.isUser
                    ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
                    : 'bg-white text-gray-900 dark:bg-gray-900 dark:text-white border border-gray-200 dark:border-gray-800'
                }`}
              >
                <p>{message.text}</p>
                <p className="text-xs mt-1 opacity-70">
                  {new Date(message.date).toLocaleTimeString('ru-RU', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              </div>
            </div>
          ))}
        </div>

        <div className="px-6 py-4 border-t border-gray-200 dark:border-gray-800 space-y-2">
          <p className="text-sm text-gray-600 dark:text-gray-300">Это история уведомления. Для ответа воспользуйтесь поддержкой.</p>
          {supportCasesEnabled ? <button type="button" className="min-h-11 w-full rounded-xl bg-teal-800 px-3 text-white"
            onClick={() => { onClose(); navigate('/support'); }}>Открыть обращения</button>
            : <a className="block min-h-11 rounded-xl bg-teal-800 px-3 pt-3 text-center text-white" href={supportMailto}>Написать в поддержку</a>}
        </div>
      </div>
    </div>
  );
};

export default NotificationThreadModal;

