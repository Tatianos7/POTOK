import { useState, useEffect, useRef } from 'react';

interface SaveMealAsRecipeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (name: string, note?: string) => Promise<void>;
  errorMessage: (error: unknown) => string;
}

const SaveMealAsRecipeModal = ({ isOpen, onClose, onSave, errorMessage }: SaveMealAsRecipeModalProps) => {
  const [name, setName] = useState('');
  const [note, setNote] = useState('');

  const busyLock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Сбрасываем поля при открытии
  useEffect(() => {
    if (isOpen) {
      setName('');
      setNote('');
      setError(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = async () => {
    if (busyLock.current) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Введите название рецепта.');
      return;
    }
    busyLock.current = true;
    setBusy(true);
    setError(null);
    try {
      await onSave(trimmedName, note.trim() || undefined);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      busyLock.current = false;
      setBusy(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="save-meal-recipe-title" className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-md shadow-xl">
        {/* Header */}
        <div className="p-6 pb-4">
          <h2 id="save-meal-recipe-title" className="text-lg font-bold text-gray-900 dark:text-white text-center uppercase">
            Сохранить как рецепт
          </h2>
        </div>

        {/* Content */}
        <div className="px-6 pb-6 space-y-4">
          {/* Название рецепта */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Название рецепта <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={name}
              disabled={busy}
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
              placeholder="Введите название рецепта"
              className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:ring-2 focus:ring-green-500 focus:border-transparent"
              autoFocus
            />
          </div>

          {/* Заметка к рецепту */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Заметка к рецепту
            </label>
            <textarea
              value={note}
              disabled={busy}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Добавьте заметку (необязательно)"
              className="w-full min-h-[100px] px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:ring-2 focus:ring-green-500 focus:border-transparent resize-none"
            />
          </div>
        </div>

        {error && <p role="alert" className="px-6 pb-3 text-sm text-red-600 dark:text-red-400">{error}</p>}

        {/* Footer buttons */}
        <div className="px-6 pb-6 flex justify-end gap-4">
          <button
            onClick={onClose}
            disabled={busy}
            className="text-green-600 dark:text-green-400 font-semibold uppercase hover:opacity-70 transition-opacity"
          >
            Отмена
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={busy}
            className="text-green-600 dark:text-green-400 font-semibold uppercase hover:opacity-70 transition-opacity"
          >
            {busy ? 'Сохраняем…' : 'Сохранить'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SaveMealAsRecipeModal;

