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
  onMarkAsRead?: (notificationId: string) => void;
}

const NotificationThreadModal = ({
  isOpen,
  notificationId,
  notificationTitle,
  onClose,
  onMarkAsRead,
}: NotificationThreadModalProps) => {
  const { user } = useAuth();
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen || !user?.id || !notificationId) return;
    let mounted = true;
    const loadThread = async () => {
      const thread = await notificationService.getThread(user.id, notificationId);
      if (mounted) {
        setMessages(thread);
      }
      if (onMarkAsRead) {
        onMarkAsRead(notificationId);
      }
    };
    loadThread();
    return () => {
      mounted = false;
    };
  }, [isOpen, user?.id, notificationId, onMarkAsRead]);

  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [messages]);

  if (!isOpen || !notificationId) return null;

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

