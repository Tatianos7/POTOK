import React from 'react';
import { createRoot } from 'react-dom/client';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import AppBottomDock from '../src/components/AppBottomDock';
import FoodDiary from '../src/pages/FoodDiary';
import FoodSearch from '../src/pages/FoodSearch';
import CreateCustomProductPage from '../src/pages/CreateCustomProductPage';
import CreateBrandProductPage from '../src/pages/CreateBrandProductPage';
import { uiRuntimeAdapter } from '../src/services/uiRuntimeAdapter';
import '../src/index.css';

// The real pages receive one synthetic diary. No auth provider or database is mounted.
uiRuntimeAdapter.getFoodDiaryState = async (_userId, date) => ({
  status: 'active',
  syncStatus: 'synced',
  meals: { date, breakfast: [], lunch: [], dinner: [], snack: [], water: 0 },
});

export function Fixture() {
  const location = useLocation();
  return (
    <AppBottomDock showNavigation hasPremiumAccess={false}>
      <div data-test-route-links className="flex gap-2 px-2">
        <Link to="/nutrition">diary</Link>
        <Link to="/nutrition/search">search</Link>
        <Link to="/nutrition/create-custom-product">custom</Link>
        <Link to="/nutrition/create-brand-product">brand</Link>
      </div>
      <output data-path className="sr-only">{location.pathname}</output>
      <Routes>
        <Route path="/nutrition" element={<FoodDiary />} />
        <Route path="/nutrition/search" element={<FoodSearch />} />
        <Route path="/nutrition/create-custom-product" element={<CreateCustomProductPage />} />
        <Route path="/nutrition/create-brand-product" element={<CreateBrandProductPage />} />
        <Route path="/profile" element={<div>Синтетическая страница профиля</div>} />
      </Routes>
    </AppBottomDock>
  );
}

if (new URLSearchParams(location.search).has('catalog-offer-fixture')) {
  void Promise.all([import('../src/services/foodService'), import('../src/services/mealService')]).then(([{ foodService }, { mealService }]) => {
    foodService.createCustomFood = async (owner, data, requestId) => {
      window.dispatchEvent(new CustomEvent('fixture-food-created', { detail: { owner, data, requestId } }));
      return { ...data, id: requestId, source: 'user', created_by_user_id: owner } as Awaited<ReturnType<typeof foodService.createCustomFood>>;
    };
    mealService.addMealEntry = async (owner, date, mealType, entry) => {
      window.dispatchEvent(new CustomEvent('fixture-diary-added', { detail: { owner, date, mealType, entry } }));
      return {} as Awaited<ReturnType<typeof mealService.addMealEntry>>;
    };
    void import('../src/lib/supabaseClient').then(({ supabase }) => {
      if (!supabase) return;
      const original = supabase.auth.getSession.bind(supabase.auth);
      let resume: (() => void) | undefined;
      window.addEventListener('hold-catalog-session', () => {
        const gate = new Promise<void>(resolve => { resume = resolve; });
        supabase.auth.getSession = async () => { await gate; return original(); };
      });
      window.addEventListener('resume-catalog-session', () => {
        supabase.auth.getSession = original;
        resume?.();
      });
    });
    createRoot(document.getElementById('root')!).render(<MemoryRouter initialEntries={['/nutrition']}><Fixture /></MemoryRouter>);
  });
} else {
const root = createRoot(document.getElementById('root')!);
if (new URLSearchParams(location.search).has('account-switch-fixture')) {
  const ownerIds = ['bottom-dock-synthetic-user', 'another-synthetic-account'];
  for (const ownerId of ownerIds) localStorage.setItem('pin_offer_skipped_v2_' + ownerId, 'true');
  void Promise.all([import('../src/App'), import('./bottom-dock-auth')]).then(([{ default: App }, { switchFixtureAccount }]) => {
    history.replaceState(null, '', '/nutrition/create-custom-product');
    window.addEventListener('switch-fixture-account', () => switchFixtureAccount(ownerIds[1]));
    root.render(<App />);
  });
} else {
  root.render(<MemoryRouter initialEntries={['/nutrition']}><Fixture /></MemoryRouter>);
}
}
