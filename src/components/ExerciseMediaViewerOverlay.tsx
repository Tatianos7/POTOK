import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { openExercisePrivateMediaViewer, type ExercisePrivateMediaSelection, type ExerciseMediaViewerHandle } from '../services/exercisePrivateMediaRollout';

export interface ExerciseMediaViewerItem {
  id: string;
  kind: 'image' | 'video';
  previewUrl: string;
  privateMediaSelection?: ExercisePrivateMediaSelection;
}

interface ExerciseMediaViewerOverlayProps {
  item: ExerciseMediaViewerItem | null;
  onClose: () => void;
  openPrivateMedia?: (selection: ExercisePrivateMediaSelection, kind: 'image' | 'video') => ExerciseMediaViewerHandle;
}
type SelectionResult = { key: string; url?: string; failed?: boolean };

const ExerciseMediaViewerOverlay = ({ item, onClose, openPrivateMedia = openExercisePrivateMediaViewer }: ExerciseMediaViewerOverlayProps) => {
  const owner=item?.privateMediaSelection?.owner;
  const mediaId=item?.privateMediaSelection?.mediaId;
  const kind=item?.kind;
  const key=owner&&mediaId&&kind?JSON.stringify([owner,mediaId,kind]):'';
  const [result,setResult]=useState<SelectionResult | null>(null);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    if(!owner||!mediaId||!kind||!key)return;
    let active=true;
    const handle=openPrivateMedia({owner,mediaId},kind);
    handle.promise.then(url=>{if(active)setResult({key,url})},()=>{if(active)setResult({key,failed:true})});
    return ()=>{active=false;handle.release();setResult(current=>current?.key===key?null:current)};
  },[key,owner,mediaId,kind,attempt,openPrivateMedia]);
  if (!item) return null;
  const isPrivate=Boolean(item.privateMediaSelection);
  const url=isPrivate?(result?.key===key?result.url:undefined):item.previewUrl;
  const failed=isPrivate&&result?.key===key&&result.failed;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/85 p-3 min-[376px]:p-4"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[92vh] w-full max-w-5xl items-center justify-center"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть просмотр медиа"
          className="absolute right-0 top-0 z-10 rounded-full bg-black/60 p-2 text-white transition-colors hover:bg-black/80"
        >
          <X className="h-5 w-5" />
        </button>
        {!url ? (
          <div className="rounded-2xl bg-gray-900 px-10 py-12 text-center text-sm text-white" role="status">
            {failed ? (
              <>
                <p>Не удалось загрузить файл. Проверьте подключение и вход.</p>
                <button type="button" className="mt-4 rounded-lg bg-white/10 px-4 py-2" onClick={()=>{setResult(null);setAttempt(v=>v+1)}}>Повторить загрузку</button>
              </>
            ) : 'Загружаем файл...'}
          </div>
        ) : item.kind === 'video' ? (
          <video
            src={url}
            controls
            playsInline
            className="max-h-[88vh] w-full rounded-2xl bg-black object-contain"
          />
        ) : (
          <img
            src={url}
            alt="Полноэкранный просмотр медиа упражнения"
            className="max-h-[88vh] w-full rounded-2xl object-contain"
          />
        )}
      </div>
    </div>
  );
};

export default ExerciseMediaViewerOverlay;
