declare const __POTOK_RF_BACKEND_TIER__: 'staging' | 'production' | null;

// Only Vite assigns this literal, after validating an explicit RF build.
export const rfBuildBackendTier = typeof __POTOK_RF_BACKEND_TIER__ === 'undefined'
  ? null : __POTOK_RF_BACKEND_TIER__;
