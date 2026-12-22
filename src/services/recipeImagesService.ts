import { canAccessPrivateDeviceCache } from './privateDeviceCache';
import { supabase } from '../lib/supabaseClient';
import { RECIPE_PRIVATE_MEDIA_PREVIEW, recipePrivateMediaClient } from './recipePrivateMediaClient';
import { privateMediaStagePreviewAllowed } from './privateMediaStageEnrollment';
import {PRIVATE_MEDIA_RELEASE_CANDIDATE,getPrivateMediaReleaseMode,getPrivateMediaReleaseSession,recipeCoverCandidateRpc} from './privateMediaReleaseRuntime';
import {changeRecipeCover,ownedRecipeCoverPath} from './recipeCoverReleaseCandidate';
import { isOptionalSupabaseResourceMissingError } from '../utils/optionalSupabaseResource';

export class RecipeImageError extends Error {
  userMessage: string;

  constructor(message: string, userMessage = message) {
    super(message);
    this.name = 'RecipeImageError';
    this.userMessage = userMessage;
  }
}

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 1280;
const JPEG_QUALITY = 0.82;
const RECIPE_PHOTOS_BUCKET = 'recipe-photos';
const SIGNED_URL_TTL_SECONDS = 60 * 60;
const RECIPE_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Do not fetch arbitrary URLs or render foreign recipe references. Legacy
// inline raster photos remain supported; SVG and external URLs are excluded.
export function isPrivateRecipeImageDataUrl(value: string): boolean {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value);
  return !!match && match[2].length <= Math.ceil(MAX_FILE_SIZE_BYTES / 3) * 4;
}

export function isOwnedRecipeImagePath(value: string, userId: string, recipeId: string): boolean {
  return ![userId, recipeId].some((id) => !id || /[\\/]/.test(id)) &&
    value === `user/${userId}/recipes/${recipeId}/cover.jpg`;
}

export interface RecipeImageSaveResult {
  displayUrl: string;
  storagePath: string | null;
  persistence: 'storage' | 'local';
  warning?: string;
}

class RecipeImagesService {
  clearPrivateCache(): void { recipePrivateMediaClient.clear(); }

  validateImageFile(file: File): void {
    if (!RECIPE_IMAGE_MIME_TYPES.has(file.type)) {
      throw new RecipeImageError('Invalid recipe image type', 'Выберите фото JPG, PNG или WebP');
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      throw new RecipeImageError(
        'Recipe image is too large',
        'Размер фото не должен превышать 5MB'
      );
    }
  }

  async readFileAsDataUrl(file: File): Promise<string> {
    this.validateImageFile(file);
    const rawDataUrl = await this.fileToDataUrl(file);
    return this.compressDataUrl(rawDataUrl);
  }

  async saveImage(userId: string, recipeId: string, imageDataUrl: string): Promise<RecipeImageSaveResult> {
    if (!canAccessPrivateDeviceCache(userId) || !userId || !recipeId) {
      throw new RecipeImageError('Missing user or recipe id', 'Не удалось сохранить фото рецепта');
    }
    await this.requireSessionOwner(userId);
    await this.requireMediaPermission(userId);
    if(PRIVATE_MEDIA_RELEASE_CANDIDATE&&await getPrivateMediaReleaseMode(userId)==='protected'){
      const path=await this.changeVersionedImage(userId,recipeId,imageDataUrl?await this.dataUrlToBlob(imageDataUrl):null);
      const displayUrl=path?await recipePrivateMediaClient.read(userId,recipeId):'';
      return {displayUrl:displayUrl??'',storagePath:path,persistence:'storage',warning:path&&!displayUrl?'Фото сохранено. Предпросмотр временно недоступен.':undefined};
    }
    if(PRIVATE_MEDIA_RELEASE_CANDIDATE&&await getPrivateMediaReleaseMode(userId)!=='legacy')throw Error('recipe_media_unavailable');
    if (!imageDataUrl) {
      await this.deleteImage(userId, recipeId);
      return {
        displayUrl: '',
        storagePath: null,
        persistence: 'local',
      };
    }

    if (!isPrivateRecipeImageDataUrl(imageDataUrl)) {
      throw new RecipeImageError('Invalid recipe image data', 'Выберите фото JPG, PNG или WebP');
    }
    const storagePath = this.buildStoragePath(userId, recipeId);
    if (!isOwnedRecipeImagePath(storagePath, userId, recipeId)) {
      throw new RecipeImageError('Invalid recipe image path', 'Не удалось сохранить фото рецепта');
    }

    if (supabase) {
      let uploaded = false;
      try {
        await this.uploadStorageImage(storagePath, imageDataUrl);
        uploaded = true;
        await this.updateRecipeImagePath(userId, recipeId, storagePath);
        await this.requireSessionOwner(userId);
        if(PRIVATE_MEDIA_RELEASE_CANDIDATE&&await getPrivateMediaReleaseMode(userId)!=='legacy')throw Error('recipe_media_unavailable');
        if (RECIPE_PRIVATE_MEDIA_PREVIEW) {
          await this.requireMediaPermission(userId);
          recipePrivateMediaClient.retire(userId, recipeId);
          this.removeLocalImage(userId, recipeId);
          const displayUrl = await recipePrivateMediaClient.read(userId, recipeId);
          return { displayUrl: displayUrl ?? '', storagePath, persistence: 'storage',
            warning: displayUrl ? undefined : 'Фото сохранено. Предпросмотр временно недоступен.' };
        }
        this.saveLocalImage(userId, recipeId, imageDataUrl);
        return {
          displayUrl: (await this.createSignedUrl(storagePath)) ?? imageDataUrl,
          storagePath,
          persistence: 'storage',
        };
      } catch (error) {
        // Once the provider upload succeeded, a failed link/readback is not a
        // confirmed local-only save. Preserve any previous local draft and surface the error.
        if (PRIVATE_MEDIA_RELEASE_CANDIDATE) throw new RecipeImageError('recipe_cover_unconfirmed','Не удалось подтвердить сохранение фото.');
        if ((RECIPE_PRIVATE_MEDIA_PREVIEW && uploaded) || !this.canFallbackToLocal(error)) {
          throw new RecipeImageError(
            error instanceof Error ? error.message : 'Recipe image storage upload failed',
            'Не удалось сохранить фото рецепта в облако. Попробуйте ещё раз.'
          );
        }
      }
    }

    await this.requireSessionOwner(userId);
    await this.requireMediaPermission(userId);
    if(PRIVATE_MEDIA_RELEASE_CANDIDATE&&await getPrivateMediaReleaseMode(userId)!=='legacy')throw Error('recipe_media_unavailable');
    this.saveLocalImage(userId, recipeId, imageDataUrl);
    return {
      displayUrl: imageDataUrl,
      storagePath: null,
      persistence: 'local',
      warning: 'Фото сохранено только на этом устройстве. Облачное хранилище фото рецептов ещё не доступно.',
    };
  }

  async deleteImage(userId: string, recipeId: string, storagePath?: string | null): Promise<void> {
    await this.requireSessionOwner(userId);
    await this.requireMediaPermission(userId);
    if(PRIVATE_MEDIA_RELEASE_CANDIDATE&&await getPrivateMediaReleaseMode(userId)==='protected'){await this.changeVersionedImage(userId,recipeId,null);return;}
    if(PRIVATE_MEDIA_RELEASE_CANDIDATE&&await getPrivateMediaReleaseMode(userId)!=='legacy')throw Error('recipe_media_unavailable');
    if (storagePath && !isOwnedRecipeImagePath(storagePath, userId, recipeId)) {
      throw new RecipeImageError('Invalid recipe image path', 'Не удалось удалить фото рецепта');
    }
    if (supabase && storagePath) {
      try {
        const { error } = await supabase.storage.from(RECIPE_PHOTOS_BUCKET).remove([storagePath]);
        if (error && !this.canFallbackToLocal(error)) throw error;
        await this.updateRecipeImagePath(userId, recipeId, null);
      } catch (error) {
        if (PRIVATE_MEDIA_RELEASE_CANDIDATE || !this.canFallbackToLocal(error)) {
          throw new RecipeImageError(
            error instanceof Error ? error.message : 'Recipe image storage delete failed',
            'Не удалось удалить фото рецепта из облака'
          );
        }
      }
    }

    await this.requireMediaPermission(userId);
    recipePrivateMediaClient.retire(userId, recipeId);
    this.removeLocalImage(userId, recipeId);
  }

  private removeLocalImage(userId: string, recipeId: string): void {
    const images = this.getLocalStorageImages(userId);
    delete images[recipeId];

    try {
      if (canAccessPrivateDeviceCache(userId)) localStorage.setItem(this.imagesKey(userId), JSON.stringify(images));
    } catch (error) {
      console.error('[recipeImagesService] Error deleting local recipe image:', error);
    }
  }

  async getImageByRecipeId(userId: string, recipeId: string, storagePath?: string | null): Promise<string | null> {
    if(PRIVATE_MEDIA_RELEASE_CANDIDATE){
      const mode=await getPrivateMediaReleaseMode(userId);
      if(mode==='unavailable')return null;
      const image=await this.resolveDisplayUrl(userId,recipeId,storagePath);
      if(await getPrivateMediaReleaseMode(userId)!==mode){recipePrivateMediaClient.retire(userId,recipeId);return null;}
      if(image)return image;
      if(mode==='protected')return null;
      const draft=this.getLocalStorageImages(userId)[recipeId];
      return draft&&isPrivateRecipeImageDataUrl(draft)?draft:null;
    }
    if (!(await this.isSessionOwner(userId)) || !(await this.mediaAllowed(userId))) return null;
    const storageImage = await this.resolveDisplayUrl(userId, recipeId, storagePath);
    if (!(await this.isSessionOwner(userId)) || !(await this.mediaAllowed(userId))) {
      recipePrivateMediaClient.retire(userId, recipeId);
      return null;
    }
    if (storageImage) return storageImage;
    // Cloud-path failures must not resurrect previously downloaded bytes.
    if (RECIPE_PRIVATE_MEDIA_PREVIEW && storagePath) return null;
    if(PRIVATE_MEDIA_RELEASE_CANDIDATE&&await getPrivateMediaReleaseMode(userId)!=='legacy')return null;
    const localImage = this.getLocalStorageImages(userId)[recipeId];
    return localImage && isPrivateRecipeImageDataUrl(localImage) ? localImage : null;
  }

  async getImagesByRecipeIds(
    userId: string,
    recipeIds: string[],
    storagePaths: Record<string, string | null | undefined> = {}
  ): Promise<Record<string, string>> {
    if(PRIVATE_MEDIA_RELEASE_CANDIDATE){
      const mode=await getPrivateMediaReleaseMode(userId);
      if(mode==='unavailable')return {};
      const pairs=await Promise.all(recipeIds.map(async id=>[id,await this.getImageByRecipeId(userId,id,storagePaths[id])] as const));
      if(await getPrivateMediaReleaseMode(userId)!==mode){for(const id of recipeIds)recipePrivateMediaClient.retire(userId,id);return {};}
      return Object.fromEntries(pairs.filter((p):p is readonly [string,string]=>!!p[1]));
    }
    if (recipeIds.length === 0 || !(await this.isSessionOwner(userId)) || !(await this.mediaAllowed(userId))) {
      return {};
    }

    const localImages = PRIVATE_MEDIA_RELEASE_CANDIDATE&&await getPrivateMediaReleaseMode(userId)!=='legacy'?{}:this.getLocalStorageImages(userId);
    const result: Record<string, string> = {};

    await Promise.all(
      recipeIds.map(async (recipeId) => {
        const storageImage = await this.resolveDisplayUrl(userId, recipeId, storagePaths[recipeId]);
        const localImage = RECIPE_PRIVATE_MEDIA_PREVIEW && storagePaths[recipeId]
          ? null : localImages[recipeId];
        const image = storageImage ?? (localImage && isPrivateRecipeImageDataUrl(localImage) ? localImage : null);
        if (image) {
          result[recipeId] = image;
        }
      })
    );

    if ((await this.isSessionOwner(userId)) && (await this.mediaAllowed(userId))) return result;
    if (RECIPE_PRIVATE_MEDIA_PREVIEW) for (const recipeId of recipeIds) recipePrivateMediaClient.retire(userId, recipeId);
    return {};
  }

  private buildStoragePath(userId: string, recipeId: string): string {
    return `user/${userId}/recipes/${recipeId}/cover.jpg`;
  }

  private async isSessionOwner(userId: string): Promise<boolean> {
    if (!canAccessPrivateDeviceCache(userId)) return false;
    if (!supabase) return true;
    const { data, error } = await supabase.auth.getSession();
    return canAccessPrivateDeviceCache(userId) && !error && data.session?.user.id === userId;
  }

  private async requireSessionOwner(userId: string): Promise<void> {
    if (!(await this.isSessionOwner(userId))) {
      throw new RecipeImageError('Recipe image owner does not match session', 'Войдите в свой аккаунт повторно');
    }
  }

  private async mediaAllowed(userId: string): Promise<boolean> {
    if(PRIVATE_MEDIA_RELEASE_CANDIDATE)return await getPrivateMediaReleaseMode(userId)!=='unavailable';
    if (!RECIPE_PRIVATE_MEDIA_PREVIEW) return true;
    return canAccessPrivateDeviceCache(userId) &&
      await privateMediaStagePreviewAllowed(supabase, userId) && canAccessPrivateDeviceCache(userId);
  }

  private async requireMediaPermission(userId: string): Promise<void> {
    if (!(await this.mediaAllowed(userId))) throw new RecipeImageError('recipe_private_media_unavailable', 'Защищённые фото пока недоступны. Войдите в тестовый аккаунт повторно.');
  }

  private async resolveDisplayUrl(userId: string, recipeId: string, storagePath?: string | null): Promise<string | null> {
    if (!storagePath) return null;
    if(PRIVATE_MEDIA_RELEASE_CANDIDATE){
      const mode=await getPrivateMediaReleaseMode(userId);
      if(mode==='protected')return ownedRecipeCoverPath(userId,recipeId,storagePath)?recipePrivateMediaClient.read(userId,recipeId):null;
      if(mode!=='legacy')return null;
    }
    // Only the legacy build may show old inline recipe bytes. The Stage
    // enrolled cohort must pass server readiness with zero inline references.
    if (isPrivateRecipeImageDataUrl(storagePath)) return RECIPE_PRIVATE_MEDIA_PREVIEW ? null : storagePath;
    if (!isOwnedRecipeImagePath(storagePath, userId, recipeId)) return null;
    if (RECIPE_PRIVATE_MEDIA_PREVIEW) return recipePrivateMediaClient.read(userId, recipeId);
    return this.createSignedUrl(storagePath);
  }

  private async changeVersionedImage(owner:string,recipe:string,blob:Blob|null){
    const client=supabase;
    if(!client)throw Error('recipe_cover_unavailable');
    const result=await changeRecipeCover({
      session:getPrivateMediaReleaseSession,
      protectedOwner:async id=>await getPrivateMediaReleaseMode(id)==='protected',
      readPointer:async(id,recipeId)=>{
        const {data,error}=await client.from('recipes').select('id,image').eq('id',recipeId).eq('user_id',id).single();
        if(error||data?.id!==recipeId)throw Error('recipe_cover_unavailable');
        return data.image||null;
      },
      reserve:(token,op,recipeId,expected)=>recipeCoverCandidateRpc('recipe_cover_reserve_v1',token,{p_op:op,p_recipe:recipeId,p_expected:expected}),
      upload:async(path,bytes)=>{
        const {error}=await client.storage.from(RECIPE_PHOTOS_BUCKET).upload(path,bytes,{upsert:false,contentType:bytes.type,cacheControl:'0'});
        if(error)throw error;
      },
      link:(token,op,recipeId,expected,next)=>recipeCoverCandidateRpc('recipe_cover_link_v1',token,{p_op:op,p_recipe:recipeId,p_expected:expected,p_new:next}),
      makeId:()=>crypto.randomUUID(),
    },owner,recipe,blob);
    recipePrivateMediaClient.retire(owner,recipe);
    return result;
  }

  private async createSignedUrl(storagePath: string): Promise<string | null> {
    if (!supabase) return null;

    const { data, error } = await supabase.storage
      .from(RECIPE_PHOTOS_BUCKET)
      .createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);

    if (error || !data?.signedUrl) {
      if (!this.canFallbackToLocal(error)) {
        console.error('[recipeImagesService] Error creating recipe image signed URL:', error);
      }
      return null;
    }

    return data.signedUrl;
  }

  private async uploadStorageImage(storagePath: string, imageDataUrl: string): Promise<void> {
    if (!supabase) {
      throw new RecipeImageError('Supabase is not initialized');
    }

    const blob = await this.dataUrlToBlob(imageDataUrl);
    const { error } = await supabase.storage
      .from(RECIPE_PHOTOS_BUCKET)
      .upload(storagePath, blob, {
        upsert: true,
        contentType: blob.type || 'image/jpeg',
        ...(RECIPE_PRIVATE_MEDIA_PREVIEW ? { cacheControl: '0' } : {}),
      });

    if (error) throw error;
  }

  private async updateRecipeImagePath(userId: string, recipeId: string, storagePath: string | null): Promise<void> {
    if (!supabase) {
      throw new RecipeImageError('Supabase is not initialized');
    }

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user?.id || userId !== user.id) {
      throw new RecipeImageError('User is not authenticated');
    }

    if (userId !== user.id || !canAccessPrivateDeviceCache(userId)) {
      throw new RecipeImageError('account_changed', 'Аккаунт изменился.');
    }
    const query = supabase
      .from('recipes')
      .update({ image: storagePath })
      .eq('id', recipeId)
      .eq('user_id', user.id);

    if (RECIPE_PRIVATE_MEDIA_PREVIEW) {
      const { data, error } = await query.select('id,image').single();
      if (error || data?.id !== recipeId || data?.image !== storagePath) throw new RecipeImageError('recipe_image_update_unconfirmed');
    } else {
      const { error } = await query;
      if (error) throw error;
    }

  }

  private canFallbackToLocal(error: unknown): boolean {
    if (!supabase) return true;
    if (isOptionalSupabaseResourceMissingError(error)) return true;
    if (!error || typeof error !== 'object') return false;

    const candidate = error as { statusCode?: string | number; status?: string | number; message?: string };
    const message = candidate.message?.toLowerCase() ?? '';
    return (
      candidate.statusCode === '404' ||
      candidate.status === 404 ||
      message.includes('bucket not found') ||
      message.includes('the resource was not found') ||
      message.includes("could not find the 'image' column") ||
      message.includes("could not find the column 'image'") ||
      message.includes('schema cache')
    );
  }

  private saveLocalImage(userId: string, recipeId: string, imageDataUrl: string): void {
    if (!canAccessPrivateDeviceCache(userId)) throw new RecipeImageError("account_changed", "Аккаунт изменился.");
    const images = this.getLocalStorageImages(userId);
    images[recipeId] = imageDataUrl;

    try {
      if (canAccessPrivateDeviceCache(userId)) localStorage.setItem(this.imagesKey(userId), JSON.stringify(images));
    } catch (error) {
      console.error('[recipeImagesService] Error saving local recipe image:', error);
      throw new RecipeImageError(
        'Failed to persist recipe image locally',
        'Рецепт сохранён, но фото не удалось сохранить. Попробуйте выбрать изображение меньшего размера.'
      );
    }
  }

  private async dataUrlToBlob(dataUrl: string): Promise<Blob> {
    if (!isPrivateRecipeImageDataUrl(dataUrl)) throw new RecipeImageError('Invalid recipe image data');
    const response = await fetch(dataUrl);
    const blob = await response.blob();
    if (!RECIPE_IMAGE_MIME_TYPES.has(blob.type) || blob.size > MAX_FILE_SIZE_BYTES) {
      throw new RecipeImageError('Invalid recipe image type or size', 'Выберите фото JPG, PNG или WebP до 5 МБ');
    }
    return blob;
  }

  private fileToDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new RecipeImageError('Unable to read recipe image', 'Ошибка при загрузке изображения'));
        }
      };
      reader.onerror = () =>
        reject(new RecipeImageError('Unable to read recipe image', 'Ошибка при загрузке изображения'));
      reader.readAsDataURL(file);
    });
  }

  private compressDataUrl(dataUrl: string): Promise<string> {
    if (typeof Image === 'undefined' || typeof document === 'undefined') {
      return Promise.resolve(dataUrl);
    }

    return new Promise((resolve) => {
      const image = new Image();
      image.onload = () => {
        const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(image.width, image.height));
        if (scale >= 1 && dataUrl.length < MAX_FILE_SIZE_BYTES) {
          resolve(dataUrl);
          return;
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }

        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', JPEG_QUALITY));
      };
      image.onerror = () => resolve(dataUrl);
      image.src = dataUrl;
    });
  }

  private imagesKey(userId: string): string {
    // Never resurrect ambiguous legacy cached cloud bytes after a protected
    // read refusal or an image deleted on another device. Preserve the old
    // mixed map untouched; only new local-only work belongs to this key.
    return RECIPE_PRIVATE_MEDIA_PREVIEW
      ? `potok_recipe_local_draft_images_v1_${userId}`
      : `potok_recipe_images_${userId}`;
  }

  private getLocalStorageImages(userId: string): Record<string, string> {
    if (!canAccessPrivateDeviceCache(userId)) return {};
    try {
      const stored = localStorage.getItem(this.imagesKey(userId));
      return stored ? (JSON.parse(stored) as Record<string, string>) : {};
    } catch (error) {
      console.error('[recipeImagesService] Error reading local recipe images:', error);
      return {};
    }
  }
}

export const recipeImagesService = new RecipeImagesService();
