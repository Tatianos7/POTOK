import { useMemo, type ReactNode } from 'react';

import { getMuscleLabel } from '../../data/muscles/muscleLabels';
import { muscleMapRegions, isDeepMuscleKey } from '../../data/muscles/muscleMapRegions';
import {
  normalizeMuscleKeys,
  type MuscleKey,
  type MuscleMapView,
} from '../../data/muscles/types';
import { BackMuscleSvg, FrontMuscleSvg, type Tone } from './MuscleMapSvg';

type MuscleMapProps = {
  primaryMuscles?: readonly unknown[];
  secondaryMuscles?: readonly unknown[];
  view?: MuscleMapView;
  className?: string;
  size?: 'default' | 'compact' | 'detail';
};

type ResolvedView = Exclude<MuscleMapView, 'auto'>;

function addRegionTone(
  nextMap: Map<string, Tone>,
  keys: readonly MuscleKey[],
  view: 'front' | 'back',
  tone: Tone,
) {
  keys.forEach((key) => {
    const regionIds = muscleMapRegions[key][view] ?? [];

    regionIds.forEach((regionId) => {
      if (tone === 'primary' || !nextMap.has(regionId)) {
        nextMap.set(regionId, tone);
      }
    });
  });
}

function resolveView(
  view: MuscleMapView,
  frontRegionCount: number,
  backRegionCount: number,
): ResolvedView {
  if (view !== 'auto') {
    return view;
  }

  if (frontRegionCount > 0 && backRegionCount > 0) {
    return 'split';
  }

  if (backRegionCount > 0) {
    return 'back';
  }

  return 'front';
}

function buildRegionToneMap(
  primaryMuscles: readonly MuscleKey[],
  secondaryMuscles: readonly MuscleKey[],
  view: 'front' | 'back',
) {
  const nextMap = new Map<string, Tone>();

  addRegionTone(nextMap, secondaryMuscles, view, 'secondary');
  addRegionTone(nextMap, primaryMuscles, view, 'primary');

  return nextMap;
}

function countRegions(keys: readonly MuscleKey[], view: 'front' | 'back') {
  return keys.reduce((count, key) => {
    return count + (muscleMapRegions[key][view]?.length ?? 0);
  }, 0);
}

export function MuscleMap({
  primaryMuscles = [],
  secondaryMuscles = [],
  view = 'auto',
  className = '',
  size = 'default',
}: MuscleMapProps) {
  const primary = useMemo(() => normalizeMuscleKeys(primaryMuscles), [primaryMuscles]);
  const secondary = useMemo(() => {
    const primarySet = new Set(primary);

    return normalizeMuscleKeys(secondaryMuscles).filter((key) => !primarySet.has(key));
  }, [primary, secondaryMuscles]);

  const frontRegionCount = useMemo(() => {
    return countRegions(primary, 'front') + countRegions(secondary, 'front');
  }, [primary, secondary]);

  const backRegionCount = useMemo(() => {
    return countRegions(primary, 'back') + countRegions(secondary, 'back');
  }, [primary, secondary]);

  const deepPrimary = primary.filter(isDeepMuscleKey);
  const deepSecondary = secondary.filter(isDeepMuscleKey);
  const hasDeepMuscles = deepPrimary.length > 0 || deepSecondary.length > 0;
  const hasSurface = frontRegionCount > 0 || backRegionCount > 0;
  const includesMedius = primary.includes('gluteus_medius') || secondary.includes('gluteus_medius');

  const resolvedView = useMemo(() => {
    return resolveView(view, frontRegionCount, backRegionCount);
  }, [backRegionCount, frontRegionCount, view]);

  const frontRegionTones = useMemo(() => {
    return buildRegionToneMap(primary, secondary, 'front');
  }, [primary, secondary]);

  const backRegionTones = useMemo(() => {
    return buildRegionToneMap(primary, secondary, 'back');
  }, [primary, secondary]);

  const isDetail = size === 'detail';
  const isCompact = size === 'compact' || isDetail;
  const wrapperClassName = isCompact ? 'mx-auto max-w-[320px]' : '';
  const splitGridClassName = isDetail ? 'grid grid-cols-2 gap-1.5' : isCompact ? 'grid grid-cols-2 gap-3' : 'grid gap-4 sm:grid-cols-2';
  const splitItemClassName = isCompact
    ? 'flex min-w-0 flex-col items-center gap-1.5'
    : 'flex min-w-0 flex-col items-center gap-2';
  const panelClassName = isDetail
    ? 'flex w-full min-w-0 flex-1 items-center justify-center'
    : isCompact
    ? 'flex min-h-[252px] w-full min-w-0 flex-1 items-center justify-center rounded-2xl border border-slate-200 bg-white/80 p-1 shadow-sm'
    : 'flex min-h-[312px] min-w-0 flex-1 items-center justify-center rounded-3xl border border-slate-200 bg-white/80 p-2.5 shadow-sm';
  const labelClassName = isCompact
    ? 'text-center text-[10px] font-medium uppercase tracking-[0.12em] whitespace-nowrap text-slate-500'
    : 'text-center text-xs font-medium uppercase tracking-[0.14em] whitespace-nowrap text-slate-500';
  const svgClassName = isDetail
    ? 'block h-[190px] w-full max-w-full'
    : isCompact
    ? 'block h-[238px] w-full max-w-full'
    : 'block h-[292px] w-full max-w-full';

  const renderPanel = (label: string, content: ReactNode) => (
    <div className={splitItemClassName}>
      <span className={labelClassName}>{label}</span>
      <div className={panelClassName}>{content}</div>
    </div>
  );

  return (
    <div
      className={`w-full ${wrapperClassName} ${className}`.trim()}
      data-muscle-map
      data-muscle-map-view={resolvedView}
      data-muscle-map-size={size}
    >
      {(!hasDeepMuscles || hasSurface) && (resolvedView === 'split' ? (
        <div className={splitGridClassName}>
          {renderPanel(
            'Вид спереди',
            <FrontMuscleSvg regionTones={frontRegionTones} className={svgClassName} />,
          )}
          {renderPanel(
            'Вид сзади',
            <BackMuscleSvg regionTones={backRegionTones} className={svgClassName} />,
          )}
        </div>
      ) : (
        renderPanel(
          resolvedView === 'back' ? 'Вид сзади' : 'Вид спереди',
          resolvedView === 'back'
            ? <BackMuscleSvg regionTones={backRegionTones} className={svgClassName} />
            : <FrontMuscleSvg regionTones={frontRegionTones} className={svgClassName} />,
        )
      ))}
      {includesMedius && (
        <p className={isDetail ? "mt-1 text-xs text-slate-600 dark:text-gray-300" : "mt-2 text-xs text-slate-600"}>Средняя ягодичная мышца: выделена только видимая часть.</p>
      )}
      {hasDeepMuscles && (
        <div data-deep-muscles className={isDetail ? "mt-1 text-xs leading-5 text-slate-700 dark:text-gray-200" : "mt-2 rounded-xl border border-slate-200 bg-slate-50 p-2 text-xs text-slate-700"}>
          <p>Глубокие мышцы указаны отдельно: на поверхностной схеме они не выделяются.</p>
          {deepPrimary.length > 0 && (
            <p className="mt-1">Основные: {deepPrimary.map(getMuscleLabel).join(', ')}</p>
          )}
          {deepSecondary.length > 0 && (
            <p className="mt-1">Вспомогательные: {deepSecondary.map(getMuscleLabel).join(', ')}</p>
          )}
        </div>
      )}
    </div>
  );
}

export default MuscleMap;
