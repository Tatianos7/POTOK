import { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { X, Pencil, Camera } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { recipesService } from '../services/recipesService';
import { Recipe } from '../types/recipe';
import MealTypeSelectorModal from '../components/MealTypeSelectorModal';
import { recipeDiaryService } from '../services/recipeDiaryService';
import { recipeNotesService } from '../services/recipeNotesService';
import RecipeNoteModal from '../components/RecipeNoteModal';
import RecipeFavoriteButton from '../components/RecipeFavoriteButton';
import { getLocalDayKey } from '../utils/dayKey';
import { isMixedMealRecipe, parseRecipeGrams, previewSavedRecipePortion } from '../utils/personalRecipePortion';

const formatRecipeAmount = (value: number | null | undefined) => value == null
  ? '—' : value.toLocaleString('ru-RU', { maximumFractionDigits: 3 });
import { personalRecipeErrorMessage } from '../services/personalRecipeAttempts';
import { RecipeImageError, recipeImagesService } from '../services/recipeImagesService';

const RecipeDetails = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [weight, setWeight] = useState('100');
  const [yieldText, setYieldText] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadVersion, setLoadVersion] = useState(0);
  const [isSavingYield, setIsSavingYield] = useState(false);
  const yieldSaveLock = useRef(false);
  const [isMealTypeModalOpen, setIsMealTypeModalOpen] = useState(false);
  const [isNoteModalOpen, setIsNoteModalOpen] = useState(false);
  const [recipeNote, setRecipeNote] = useState<string | null>(null);

  useEffect(() => {
    if (!id || !user?.id) return;
    let active = true;
    setRecipe(null);
    setRecipeNote(null);
    setLoadError(null);
    setIsMealTypeModalOpen(false);

    void recipesService.getRecipeById(id, user.id).then(async loadedRecipe => {
      if (!active) return;
      if (!loadedRecipe) { setLoadError('Рецепт не найден.'); return; }
      const displayImage = await recipeImagesService.getImageByRecipeId(user.id, id, loadedRecipe.image).catch(() => null);
      if (!active) return;
      setRecipe({ ...loadedRecipe, image: displayImage ?? null });
      setYieldText(loadedRecipe.cookedYieldGrams?.toString() ?? '');
      void recipeNotesService.getNoteByRecipeId(user.id, id).then(note => {
        if (active) setRecipeNote(note);
      }).catch(() => {});
    }).catch(error => {
      if (!active) return;
      console.error('[RecipeDetails] Could not load recipe:', error);
      setLoadError('Не удалось загрузить рецепт. Проверьте соединение.');
    });
    return () => { active = false; };
  }, [id, user?.id, loadVersion]);

  const weightGrams = parseRecipeGrams(weight);
  const desiredYield = parseRecipeGrams(yieldText);
  const validYield = !yieldText.trim() || desiredYield !== null;
  const hasYieldChange = validYield && (recipe?.cookedYieldGrams ?? null) !== desiredYield;
  const recipeForPreview = useMemo(() => recipe ? {
    ...recipe, cookedYieldGrams: validYield ? desiredYield : recipe.cookedYieldGrams,
  } : null, [recipe, validYield, desiredYield]);
  const calculatedMacros = recipeForPreview ? previewSavedRecipePortion(recipeForPreview, weightGrams) : null;
  const mixedMealRecipe = !!recipe && isMixedMealRecipe(recipe);
  const macrosPer100 = recipe?.cookedYieldGrams && mixedMealRecipe ? previewSavedRecipePortion(recipe, 100) : null;

  const handleAddPhotoClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !recipe || !user?.id) return;

    try {
      const imageDataUrl = await recipeImagesService.readFileAsDataUrl(file);
      const result = await recipeImagesService.saveImage(user.id, recipe.id, imageDataUrl);
      setRecipe({ ...recipe, image: result.displayUrl });
      if (result.warning) {
        alert(result.warning);
      }
    } catch (error) {
      console.error('[RecipeDetails] Error saving recipe image:', error);
      alert(error instanceof RecipeImageError ? error.userMessage : 'Не удалось сохранить фото рецепта');
    } finally {
      // Сбрасываем input для возможности повторной загрузки того же файла
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleMealTypeSelected = async (mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack', date: string) => {
    if (!user?.id || !recipe || recipe.userId !== user.id || !weightGrams || !calculatedMacros || hasYieldChange || !validYield) return;
    try {
      await recipeDiaryService.addSavedPortion({
        userId: user.id, date, mealType, recipeId: recipe.id, expectedUpdatedAt: recipe.updatedAt, weight: weightGrams,
      });
      setIsMealTypeModalOpen(false);
      navigate('/nutrition', { state: { selectedDate: date } });
    } catch (error) {
      console.error('[RecipeDetails] Error saving recipe to diary:', error);
      alert(personalRecipeErrorMessage(error));
    }
  };

  const handleSaveCookedYield = async () => {
    if (!recipe || recipe.userId !== user?.id || !validYield || yieldSaveLock.current) return;
    if (!hasYieldChange) { navigate(-1); return; }
    yieldSaveLock.current = true;
    setIsSavingYield(true);
    try {
      const saved = await recipesService.saveCookedYield(recipe, desiredYield);
      setRecipe({ ...saved, image: recipe.image ?? null,
        ingredients: saved.ingredients?.length ? saved.ingredients : recipe.ingredients });
      setYieldText(saved.cookedYieldGrams?.toString() ?? '');
    } catch (error) {
      console.error('[RecipeDetails] Error saving recipe yield:', error);
      alert(personalRecipeErrorMessage(error));
    } finally {
      yieldSaveLock.current = false;
      setIsSavingYield(false);
    }
  };

  if (!recipe || recipe.id !== id || recipe.userId !== user?.id) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900 flex flex-col gap-3 items-center justify-center">
        <p className="text-gray-500" role={loadError ? 'alert' : 'status'}>{loadError ?? 'Загрузка…'}</p>
        {loadError && <>
          <button type="button" className="underline" onClick={() => setLoadVersion(version => version + 1)}>Повторить</button>
          <button type="button" className="underline" onClick={() => navigate(-1)}>Назад</button>
        </>}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900">
      {/* Header */}
      <header className="px-2 sm:px-4 md:px-6 lg:px-8 pt-4 pb-3 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center justify-between">
          <div className="w-6" />
          <h1 className="text-sm font-semibold text-gray-900 dark:text-white uppercase flex-1 text-center">
            МОИ РЕЦЕПТЫ
          </h1>
          <button
            onClick={() => navigate(-1)}
            className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
        </div>
      </header>

      <main className="px-2 sm:px-4 md:px-6 lg:px-8 py-4 space-y-4 w-full max-w-full overflow-hidden">
        {user?.id && <RecipeFavoriteButton key={user.id + ':' + recipe.id} ownerId={user.id} recipeId={recipe.id} />}

        {/* Recipe Name and Weight Input */}
        <div className="flex items-center justify-between gap-2 w-full max-w-full overflow-hidden">
          <h2 className="text-base min-[376px]:text-lg font-semibold text-gray-900 dark:text-white break-words overflow-wrap-anywhere flex-1 min-w-0"
            style={{ 
              wordBreak: 'break-word',
              overflowWrap: 'anywhere',
              hyphens: 'auto'
            }}
          >
            {recipe.name}
          </h2>
          <div className="flex items-center gap-2 flex-shrink-0">
            <span className="text-xs min-[376px]:text-sm text-gray-600 dark:text-gray-400 whitespace-nowrap">Вес, г</span>
            <input
              inputMode="decimal"
              aria-label="Вес порции, г"
              value={weight}
              disabled={mixedMealRecipe && !desiredYield}
              onChange={(e) => setWeight(e.target.value)}
              className="w-16 min-[376px]:w-20 h-8 min-[376px]:h-10 border border-gray-300 dark:border-gray-700 rounded-lg px-2 text-xs min-[376px]:text-sm text-gray-900 dark:text-white bg-white dark:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-green-500"
              style={{ boxSizing: 'border-box' }}
            />
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="cooked-yield" className="text-sm text-gray-700 dark:text-gray-300">Вес готового блюда, г (необязательно)</label>
          <input id="cooked-yield" inputMode="decimal" value={yieldText} disabled={isSavingYield}
            onChange={event => setYieldText(event.target.value)}
            className="block h-10 w-full rounded-lg border px-3 dark:bg-gray-800 dark:text-white" />
          <p className="text-xs text-gray-600 dark:text-gray-400">
            {validYield ? desiredYield ? 'КБЖУ порции рассчитаны по весу готового блюда.'
              : mixedMealRecipe ? 'Чтобы рассчитать КБЖУ на 100 г или добавить порцию в граммах, укажи вес готового блюда.'
                : 'Пока КБЖУ порции рассчитаны по весу исходных ингредиентов.'
              : 'Укажите вес с точностью до двух знаков после запятой.'}
            {hasYieldChange && ' Сохраните вес перед добавлением порции в дневник.'}
          </p>
        </div>

        {/* Recipe Image */}
        {recipe.image && (
          <div className="w-full max-w-full h-32 min-[376px]:h-48 rounded-lg overflow-hidden bg-gray-100 dark:bg-gray-800">
            <img
              src={recipe.image}
              alt={recipe.name}
              className="w-full h-full max-w-full max-h-full object-cover"
              style={{ maxWidth: '100%', height: 'auto' }}
              onError={(e) => {
                const target = e.target as HTMLImageElement;
                target.style.display = 'none';
              }}
            />
          </div>
        )}

        {mixedMealRecipe && <div className="space-y-1 text-sm text-gray-700 dark:text-gray-300">
          <p>На весь рецепт: {formatRecipeAmount(recipe.totalCalories)} ккал · Б {formatRecipeAmount(recipe.totalProteins)} · Ж {formatRecipeAmount(recipe.totalFats)} · У {formatRecipeAmount(recipe.totalCarbs)}</p>
          {macrosPer100 && <p>На 100 г: {formatRecipeAmount(macrosPer100.calories)} ккал · Б {formatRecipeAmount(macrosPer100.proteins)} · Ж {formatRecipeAmount(macrosPer100.fats)} · У {formatRecipeAmount(macrosPer100.carbs)}</p>}
          {calculatedMacros && <p className="font-medium">На выбранную порцию:</p>}
        </div>}

        {/* КБЖУ порции */}
        {(!mixedMealRecipe || calculatedMacros) &&
        <div className="grid grid-cols-2 gap-2 min-[376px]:flex min-[376px]:gap-3 min-[376px]:justify-center w-full max-w-full overflow-hidden">
          <div className="flex-shrink-0 flex flex-col items-center min-w-0 flex-1 min-[376px]:flex-none min-[376px]:min-w-[80px]">
            <div className="text-[10px] min-[376px]:text-xs text-gray-600 dark:text-gray-400 mb-1 min-[376px]:mb-2 text-center">Ккал</div>
            <div className="border-2 border-blue-400 rounded-xl py-2 min-[376px]:py-3 px-2 min-[376px]:px-3 text-center w-full max-w-full" style={{ boxSizing: 'border-box' }}>
              <div className="text-sm min-[376px]:text-lg font-semibold text-gray-900 dark:text-white">{calculatedMacros?.calories ?? '—'}</div>
            </div>
          </div>
          <div className="flex-shrink-0 flex flex-col items-center min-w-0 flex-1 min-[376px]:flex-none min-[376px]:min-w-[80px]">
            <div className="text-[10px] min-[376px]:text-xs text-gray-600 dark:text-gray-400 mb-1 min-[376px]:mb-2 text-center">Белки</div>
            <div className="border-2 border-orange-400 rounded-xl py-2 min-[376px]:py-3 px-2 min-[376px]:px-3 text-center w-full max-w-full" style={{ boxSizing: 'border-box' }}>
              <div className="text-sm min-[376px]:text-lg font-semibold text-gray-900 dark:text-white">{calculatedMacros?.proteins ?? '—'}</div>
            </div>
          </div>
          <div className="flex-shrink-0 flex flex-col items-center min-w-0 flex-1 min-[376px]:flex-none min-[376px]:min-w-[80px]">
            <div className="text-[10px] min-[376px]:text-xs text-gray-600 dark:text-gray-400 mb-1 min-[376px]:mb-2 text-center">Жиры</div>
            <div className="border-2 border-yellow-400 rounded-xl py-2 min-[376px]:py-3 px-2 min-[376px]:px-3 text-center w-full max-w-full" style={{ boxSizing: 'border-box' }}>
              <div className="text-sm min-[376px]:text-lg font-semibold text-gray-900 dark:text-white">{calculatedMacros?.fats ?? '—'}</div>
            </div>
          </div>
          <div className="flex-shrink-0 flex flex-col items-center min-w-0 flex-1 min-[376px]:flex-none min-[376px]:min-w-[80px]">
            <div className="text-[10px] min-[376px]:text-xs text-gray-600 dark:text-gray-400 mb-1 min-[376px]:mb-2 text-center">Углеводы</div>
            <div className="border-2 border-green-500 rounded-xl py-2 min-[376px]:py-3 px-2 min-[376px]:px-3 text-center w-full max-w-full" style={{ boxSizing: 'border-box' }}>
              <div className="text-sm min-[376px]:text-lg font-semibold text-gray-900 dark:text-white">{calculatedMacros?.carbs ?? '—'}</div>
            </div>
          </div>
        </div>

        }

        {/* Ingredients List */}
        {recipe.ingredients && recipe.ingredients.length > 0 && (
          <div className="space-y-2 w-full max-w-full overflow-hidden">
            <h3 className="text-xs min-[376px]:text-sm font-semibold text-gray-900 dark:text-white">Состав:</h3>
            <div className="grid grid-cols-1 min-[376px]:grid-cols-2 gap-2 text-xs min-[376px]:text-sm text-gray-800 dark:text-gray-200 w-full max-w-full">
              {recipe.ingredients.map((ingredient, index) => (
                <div key={index} className="flex items-start w-full max-w-full overflow-hidden">
                  <span className="flex-1 break-words overflow-wrap-anywhere"
                    style={{ 
                      wordBreak: 'break-word',
                      overflowWrap: 'anywhere',
                      hyphens: 'auto'
                    }}
                  >
                    {[ingredient.name, ingredient.brand].filter(Boolean).join(' · ')} -{' '}
                    {ingredient.display_amount && ingredient.display_unit
                      ? `${ingredient.display_amount} ${ingredient.display_unit}`
                      : `${mixedMealRecipe ? formatRecipeAmount(ingredient.quantity) : ingredient.quantity} ${ingredient.unit}`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* User Recipe Note - отображается после состава */}
        {recipeNote && (
          <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700 w-full max-w-full overflow-hidden">
            <div className="flex items-center gap-2 mb-2">
              <h3 className="text-xs min-[376px]:text-sm font-semibold text-gray-900 dark:text-white">Заметка:</h3>
              <button
                onClick={() => setIsNoteModalOpen(true)}
                className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors flex-shrink-0"
                aria-label="Редактировать заметку"
              >
                <Pencil className="w-3 h-3 min-[376px]:w-4 min-[376px]:h-4 text-gray-600 dark:text-gray-400" />
              </button>
            </div>
            <p className="text-xs min-[376px]:text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words overflow-wrap-anywhere"
              style={{ 
                wordBreak: 'break-word',
                overflowWrap: 'anywhere',
                hyphens: 'auto'
              }}
            >
              {recipeNote}
            </p>
          </div>
        )}

        {/* Recipe Note/Instructions - отображается после заметки пользователя */}
        {recipe.instructions && (
          <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700 w-full max-w-full overflow-hidden">
            <h3 className="text-xs min-[376px]:text-sm font-semibold text-gray-900 dark:text-white mb-2">Инструкции:</h3>
            <p className="text-xs min-[376px]:text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words overflow-wrap-anywhere"
              style={{ 
                wordBreak: 'break-word',
                overflowWrap: 'anywhere',
                hyphens: 'auto'
              }}
            >
              {recipe.instructions}
            </p>
          </div>
        )}
        {(!recipe.ingredients || recipe.ingredients.length === 0) && recipe.source === 'default' && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Состав:</h3>
            <div className="text-sm text-gray-500 dark:text-gray-400">
              Ингредиенты не указаны
            </div>
          </div>
        )}

        {/* Action Buttons (Add Note, Add Photo) */}
        <div className="flex flex-wrap gap-2 min-[376px]:gap-4 pt-2 w-full max-w-full overflow-hidden">
          {/* Кнопка "Добавить заметку" показывается только если заметки нет */}
          {!recipeNote && (
            <button 
              onClick={() => setIsNoteModalOpen(true)}
              className="flex items-center gap-1.5 min-[376px]:gap-2 text-xs min-[376px]:text-sm text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 transition-colors flex-shrink-0"
            >
              <Pencil className="w-3 h-3 min-[376px]:w-4 min-[376px]:h-4" />
              <span className="whitespace-nowrap">ДОБАВИТЬ ЗАМЕТКУ</span>
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
            aria-label="Загрузить фото рецепта"
          />
          <button
            onClick={handleAddPhotoClick}
            className="flex items-center gap-1.5 min-[376px]:gap-2 text-xs min-[376px]:text-sm text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 transition-colors flex-shrink-0"
          >
            <Camera className="w-3 h-3 min-[376px]:w-4 min-[376px]:h-4" />
            <span className="whitespace-nowrap">{recipe.image ? 'ЗАМЕНИТЬ ФОТО' : 'ДОБАВИТЬ ФОТО'}</span>
          </button>
        </div>

        {/* Bottom Action Buttons */}
        <div className="space-y-2 min-[376px]:space-y-3 pt-4 pb-8 w-full max-w-full overflow-hidden">
          <button
            onClick={async () => {
              if (confirm('Вы уверены, что хотите удалить этот рецепт?')) {
                if (user?.id && recipe.id) {
                  await recipesService.deleteRecipe(recipe.id, user.id);
                  navigate(-1);
                }
              }
            }}
            className="w-full max-w-full min-[768px]:button-limited h-10 min-[376px]:h-12 rounded border-2 border-gray-800 dark:border-gray-300 text-gray-900 dark:text-white text-xs min-[376px]:text-sm font-semibold bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
            style={{ borderRadius: '12px', boxSizing: 'border-box' }}
          >
            УДАЛИТЬ
          </button>
          <button
            onClick={() => setIsMealTypeModalOpen(true)}
            disabled={!calculatedMacros || !validYield || hasYieldChange || isSavingYield}
            className="w-full max-w-full min-[768px]:button-limited h-10 min-[376px]:h-12 rounded border-2 border-gray-800 dark:border-gray-300 text-gray-900 dark:text-white text-xs min-[376px]:text-sm font-semibold bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
            style={{ borderRadius: '12px', boxSizing: 'border-box' }}
          >
            СОХРАНИТЬ В МЕНЮ
          </button>
          <button
            onClick={() => void handleSaveCookedYield()}
            disabled={!validYield || isSavingYield}
            className="w-full max-w-full min-[768px]:button-limited h-10 min-[376px]:h-12 rounded bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-900 text-xs min-[376px]:text-sm font-semibold hover:bg-gray-700 dark:hover:bg-gray-300 transition-colors"
            style={{ borderRadius: '12px', boxSizing: 'border-box' }}
          >
            {isSavingYield ? 'СОХРАНЯЕМ…' : 'СОХРАНИТЬ'}
          </button>
        </div>
      </main>

      {/* Meal Type Selector Modal */}
      <MealTypeSelectorModal
        isOpen={isMealTypeModalOpen}
        onClose={() => setIsMealTypeModalOpen(false)}
        onSelect={handleMealTypeSelected}
        defaultDate={location.state?.selectedDate || getLocalDayKey()}
      />

      {/* Recipe Note Modal */}
      {recipe && user?.id && (
        <RecipeNoteModal
          isOpen={isNoteModalOpen}
          onClose={() => setIsNoteModalOpen(false)}
          initialNote={recipeNote}
          onSave={async (note) => {
            try {
              // Если заметка пустая, удаляем её
              if (!note || !note.trim()) {
                if (recipeNote) {
                  await recipeNotesService.deleteNote(user.id, recipe.id);
                  setRecipeNote(null);
                }
                return;
              }

              await recipeNotesService.saveNote(user.id, recipe.id, note);
              setRecipeNote(note);
            } catch (error: any) {
              console.error('[RecipeDetails] Error saving note:', error);
              
              // Более информативное сообщение об ошибке
              let errorMessage = 'Не удалось сохранить заметку. Попробуйте еще раз.';
              
              if (error?.code === 'PGRST205') {
                errorMessage = 'Таблица recipe_notes не найдена. Пожалуйста, выполните SQL схему из файла supabase/recipe_notes_schema.sql в Supabase SQL Editor.';
              } else if (error?.message) {
                errorMessage = `Ошибка: ${error.message}`;
              }
              
              alert(errorMessage);
              throw error;
            }
          }}
          onDelete={async () => {
            try {
              await recipeNotesService.deleteNote(user.id, recipe.id);
              setRecipeNote(null);
            } catch (error: any) {
              console.error('[RecipeDetails] Error deleting note:', error);
              
              let errorMessage = 'Не удалось удалить заметку. Попробуйте еще раз.';
              
              if (error?.code === 'PGRST205') {
                errorMessage = 'Таблица recipe_notes не найдена. Пожалуйста, выполните SQL схему из файла supabase/recipe_notes_schema.sql в Supabase SQL Editor.';
              } else if (error?.message) {
                errorMessage = `Ошибка: ${error.message}`;
              }
              
              alert(errorMessage);
              throw error;
            }
          }}
        />
      )}
    </div>
  );
};

export default RecipeDetails;
