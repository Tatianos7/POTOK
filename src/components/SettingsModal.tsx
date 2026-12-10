import { useState } from 'react';
import { X } from 'lucide-react';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const notificationLabels = [
  'Напоминание о воде',
  'Напоминание о питании',
  'Напоминание о тренировках',
  'Уведомления о достижении целей',
];

const SettingsModal = ({ isOpen, onClose }: SettingsModalProps) => {
  const [themeNotice, setThemeNotice] = useState(false);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-md shadow-xl">
        {/* Header */}
        <div className="p-6 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
            Общие настройки
          </h2>
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5 text-gray-500 dark:text-gray-300" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
              Уведомления
            </h3>
            <p className="text-sm text-gray-600 dark:text-gray-300">Напоминания пока не отправляются. Включить их в этой версии нельзя.</p>
            <ul className="list-disc space-y-1 px-5 text-sm text-gray-600 dark:text-gray-400">
              {notificationLabels.map(label => <li key={label}>{label}</li>)}
            </ul>
          </section>

          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
              Внешний вид
            </h3>
            <button
              type="button"
              onClick={() => setThemeNotice(true)}
              className="flex min-h-[56px] w-full items-center justify-between gap-4 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-left dark:border-gray-700 dark:bg-gray-800/70"
            >
              <span className="text-sm font-medium text-gray-900 dark:text-white">
                Тёмная тема
              </span>
              <span className="rounded-full bg-gray-200 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-gray-600 dark:bg-gray-700 dark:text-gray-300">
                Скоро
              </span>
            </button>
            {themeNotice && (
              <p className="rounded-xl bg-gray-100 px-3 py-2 text-xs leading-5 text-gray-600 dark:bg-gray-700 dark:text-gray-300">
                Тёмная тема появится в одном из следующих обновлений POTOK.
              </p>
            )}
          </section>
        </div>

        {/* Close Button */}
        <div className="p-6 border-t border-gray-200 dark:border-gray-700">
          <button
            onClick={onClose}
            className="w-full py-4 rounded-xl font-semibold text-base uppercase bg-gray-900 text-white dark:bg-white dark:text-gray-900 hover:bg-gray-800 dark:hover:bg-gray-100 transition-colors"
          >
            ЗАКРЫТЬ
          </button>
        </div>
      </div>
    </div>
  );
};

export default SettingsModal;
