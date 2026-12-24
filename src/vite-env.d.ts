/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_MIXED_MEAL_RECIPE?: string;
  readonly VITE_POTOK_ANDROID_FREE_PARITY?: string;
  readonly VITE_POTOK_NATIVE_BARCODE_V2?: string;
  readonly VITE_NATIVE_MANUAL_SAVE_LABEL_ONLY?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

