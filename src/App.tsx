import { lazy, Suspense, useState } from 'react';
import { isStagingNutritionPilotEnabled } from './services/stagingNutritionPilotV1';
const StagingNutritionPilot = lazy(() => import('./pages/StagingNutritionPilot'));
import { isStagingComponentPilotEnabled } from './services/stagingComponentPilotV2';
const StagingComponentPilot = lazy(() => import('./pages/StagingComponentPilot'));
import {isStagingVarietyPilotEnabled} from './services/stagingComponentVarietyPilotV3';
const StagingComponentVarietyPilot=lazy(()=>import('./pages/StagingComponentVarietyPilot'));
import {isStagingMultiGoalPilotEnabled} from './services/stagingMultiGoalPilotV4';
const StagingMultiGoalPilot=lazy(()=>import('./pages/StagingMultiGoalPilot'));
import {isStagingPremiumGoalEnabledV19} from './services/stagingPremiumGoalV19';
import {isStagingPersonalGoalPilotEnabled} from './services/stagingPersonalGoalPilotV5';
const StagingPersonalGoalPilot=lazy(()=>import('./pages/StagingPersonalGoalPilot'));
import {isStagingSourceReviewEnabledV15} from './services/stagingSourceReviewV15';
const StagingSourceReviewV15=lazy(()=>import('./pages/StagingSourceReviewV15'));
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import Profile from './pages/Profile';
import EditProfile from './pages/EditProfile';
import CoachHistory from './pages/CoachHistory';
import ForgotPassword from './pages/ForgotPassword';
import AdminPanel from './pages/AdminPanel';
import SupportCases from './pages/SupportCases';
import { supportCasesEnabled, supportStaffEnabled, supportMailto } from './services/supportCasesService';
import SearchAnalyticsAdminReview from './pages/SearchAnalyticsAdminReview';
import MissingFoodReviewQueue from './pages/MissingFoodReviewQueue';
import Notifications from './pages/Notifications';
import Goal from './pages/Goal';
import GoalResult from './pages/GoalResult';
import Measurements from './pages/Measurements';
import FoodDiary from './pages/FoodDiary';
import FoodSearch from './pages/FoodSearch';
import FavoritesProductsPage from './pages/FavoritesProductsPage';
import RecipeAnalyzer from './pages/RecipeAnalyzer';
import Recipes from './pages/Recipes';
import RecipeDetails from './pages/RecipeDetails';
import CreateCustomProductPage from './pages/CreateCustomProductPage';
import CreateBrandProductPage from './pages/CreateBrandProductPage';
import Workouts from './pages/Workouts';
import WorkoutHistory from './pages/WorkoutHistory';
import Progress from './pages/Progress';
import ProgressMeasurements from './pages/ProgressMeasurements';
import ProgressNutrition from './pages/ProgressNutrition';
import ProgressWorkouts from './pages/ProgressWorkouts';
import ProgressWorkoutExercise from './pages/ProgressWorkoutExercise';
import PoseCoach from './pages/PoseCoach';
import ProtectedRoute from './components/ProtectedRoute';
import PremiumRoute from './components/PremiumRoute';
import ErrorBoundary from './components/ErrorBoundary';
import Today from './pages/Today';
import MyProgram from './pages/MyProgram';
import Paywall from './pages/Paywall';
import PremiumRecipes from './pages/PremiumRecipes';
import AuthCallback from './pages/AuthCallback';
import PinSetup from './pages/PinSetup';
import PinUnlock from './pages/PinUnlock';
import PinOffer from './pages/PinOffer';
import ProfileIntro from './pages/ProfileIntro';
import { shouldShowProfileIntro } from './utils/profileIntro';
import { shouldShowBottomNavigation } from './components/AppBottomNavigation';
import AppBottomDock from './components/AppBottomDock';
import { hasEffectivePremiumAccess } from './utils/premiumAccess';
import { getPinRequirement, getPostLoginRoute, isPinOfferSkipped, isPinSessionUnlocked } from './services/pinLockService';

function AppRoutes() {
  const { authStatus, user, profile } = useAuth();
  const location = useLocation();
  const [deferredIntro, setDeferredIntro] = useState<string | null>(null);

  if (authStatus === 'booting') {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-gray-500">Загрузка...</div>
      </div>
    );
  }

  if (authStatus === 'unavailable') {
    return (
      <main className="min-h-screen flex items-center justify-center px-6 text-center">
        <div>
          <h1 className="text-lg font-semibold">Не удалось восстановить вход</h1>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
            Проверьте соединение и попробуйте снова. Новый код пока не нужен.
          </p>
          <button type="button" className="mt-4 min-h-11 rounded-lg bg-emerald-700 px-5 text-white"
            onClick={() => window.location.reload()}>Повторить</button>
          {supportCasesEnabled && <a className="mt-4 block text-sm underline" href={supportMailto}>Написать в поддержку</a>}
        </div>
      </main>
    );
  }

  const pinRequirement = getPinRequirement(user?.id);
  const pinUnlocked = isPinSessionUnlocked(user?.id);
  const isPinUnlockRoute = location.pathname === '/pin/unlock';
  const isPinOfferRoute = location.pathname === '/pin/offer';
  const isPinSetupRoute = location.pathname === '/pin/setup';
  const isAuthCallbackRoute = location.pathname === '/auth/callback';
  const shouldShowPinOffer = pinRequirement === 'none' && !isPinOfferSkipped(user?.id);

  if (authStatus === 'authenticated' && pinRequirement !== 'none' && !pinUnlocked && !isPinUnlockRoute) {
    return <Navigate to="/pin/unlock" replace />;
  }

  if (
    authStatus === 'authenticated' &&
    shouldShowPinOffer &&
    !isPinOfferRoute &&
    !isPinSetupRoute &&
    !isAuthCallbackRoute
  ) {
    return <Navigate to={getPostLoginRoute(user?.id)} replace />;
  }

  const introRequired = authStatus === 'authenticated' && !!user && deferredIntro !== user.id &&
    shouldShowProfileIntro(user.authCreatedAt, profile?.profile_intro_status, profile?.profile_intro_activation_at);
  const isIntroRoute = location.pathname === '/profile/intro';
  const isPinRoute = isPinUnlockRoute || isPinOfferRoute || isPinSetupRoute;
  if (introRequired && !isIntroRoute && !isPinRoute && !isAuthCallbackRoute) {
    return <Navigate to="/profile/intro" replace />;
  }

  return (
    <Routes>
      <Route
        path="/auth"
        element={authStatus === 'authenticated' ? <Navigate to="/" replace /> : <Login />}
      />
      <Route
        path="/auth/callback"
        element={<AuthCallback />}
      />
      <Route
        path="/pin/unlock"
        element={<PinUnlock key={user?.id ?? 'signed-out'} />}
      />
      <Route
        path="/pin/offer"
        element={
          <ProtectedRoute>
            <PinOffer />
          </ProtectedRoute>
        }
      />
      <Route
        path="/login"
        element={<Navigate to="/auth" replace />}
      />
      <Route
        path="/register"
        element={authStatus === 'authenticated' ? <Navigate to="/" replace /> : <Register />}
      />
      <Route
        path="/forgot-password"
        element={authStatus === 'authenticated' ? <Navigate to="/" replace /> : <ForgotPassword />}
      />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <Dashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile"
        element={
          <ProtectedRoute>
            <Profile />
          </ProtectedRoute>
        }
      />
      <Route path="/profile/intro" element={introRequired ? <ProtectedRoute><ProfileIntro key={user?.id} onDefer={() => setDeferredIntro(user?.id ?? null)} /></ProtectedRoute> : <Navigate to="/" replace />} />
      <Route
        path="/profile/edit"
        element={
          <ProtectedRoute>
            <EditProfile />
          </ProtectedRoute>
        }
      />
      <Route
        path="/coach-history"
        element={
          <ProtectedRoute>
            <CoachHistory />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin"
        element={
          <ProtectedRoute>
            <AdminPanel />
          </ProtectedRoute>
        }
      />
      {supportCasesEnabled && <Route path="/support" element={<ProtectedRoute><SupportCases /></ProtectedRoute>} />}
      {supportStaffEnabled && <Route path="/support/workspace" element={<ProtectedRoute><SupportCases staff /></ProtectedRoute>} />}
      <Route
        path="/admin/search-review"
        element={
          <ProtectedRoute>
            <SearchAnalyticsAdminReview />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/missing-food-review"
        element={
          <ProtectedRoute>
            <MissingFoodReviewQueue />
          </ProtectedRoute>
        }
      />
      <Route
        path="/notifications"
        element={
          <ProtectedRoute>
            <Notifications />
          </ProtectedRoute>
        }
      />
      <Route
        path="/goals"
        element={
          <ProtectedRoute>
            <Goal />
          </ProtectedRoute>
        }
      />
      <Route
        path="/goal"
        element={
          <ProtectedRoute>
            <Goal />
          </ProtectedRoute>
        }
      />
      {isStagingPremiumGoalEnabledV19() && <Route path="/goal/ready" element={<ProtectedRoute><Goal key="goal-ready" /></ProtectedRoute>} />}
      <Route
        path="/goal/result"
        element={
          <ProtectedRoute>
            <GoalResult />
          </ProtectedRoute>
        }
      />
      <Route
        path="/measurements"
        element={
          <ProtectedRoute>
            <Measurements />
          </ProtectedRoute>
        }
      />
      <Route
        path="/nutrition"
        element={
          <ProtectedRoute>
            <FoodDiary />
          </ProtectedRoute>
        }
      />
      <Route
        path="/nutrition/search"
        element={
          <ProtectedRoute>
            <FoodSearch />
          </ProtectedRoute>
        }
      />
      <Route
        path="/nutrition/recipe-analyzer"
        element={
          <ProtectedRoute>
            <RecipeAnalyzer />
          </ProtectedRoute>
        }
      />
      <Route
        path="/nutrition/create-custom-product"
        element={
          <ProtectedRoute>
            <CreateCustomProductPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/nutrition/create-brand-product"
        element={
          <ProtectedRoute>
            <CreateBrandProductPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/nutrition/recipes"
        element={
          <ProtectedRoute>
            <Recipes />
          </ProtectedRoute>
        }
      />
      <Route
        path="/nutrition/recipes/:id"
        element={
          <ProtectedRoute>
            <RecipeDetails />
          </ProtectedRoute>
        }
      />
      <Route
        path="/nutrition/favorites"
        element={
          <ProtectedRoute>
            <FavoritesProductsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/habits"
        element={<Navigate to="/" replace />}
      />
      <Route
        path="/workouts"
        element={
          <ProtectedRoute>
            <Workouts />
          </ProtectedRoute>
        }
      />
      <Route
        path="/workouts/history"
        element={
          <ProtectedRoute>
            <WorkoutHistory />
          </ProtectedRoute>
        }
      />
      <Route
        path="/progress"
        element={
          <ProtectedRoute>
            <Progress />
          </ProtectedRoute>
        }
      />
      <Route
        path="/progress/measurements"
        element={
          <ProtectedRoute>
            <ProgressMeasurements />
          </ProtectedRoute>
        }
      />
      <Route
        path="/progress/nutrition"
        element={
          <ProtectedRoute>
            <ProgressNutrition />
          </ProtectedRoute>
        }
      />
      <Route
        path="/progress/workouts"
        element={
          <ProtectedRoute>
            <ProgressWorkouts />
          </ProtectedRoute>
        }
      />
      <Route
        path="/progress/workouts/:exerciseGroupKey"
        element={
          <ProtectedRoute>
            <ProgressWorkoutExercise />
          </ProtectedRoute>
        }
      />
      <Route
        path="/progress/habits"
        element={<Navigate to="/progress" replace />}
      />
      {isStagingVarietyPilotEnabled() && <Route path="/staging-nutrition-variety" element={<ProtectedRoute><Suspense fallback={<p>Загрузка теста…</p>}>{user && <StagingComponentVarietyPilot key={user.id} accountId={user.id} />}</Suspense></ProtectedRoute>} />}
      {isStagingMultiGoalPilotEnabled() && <Route path="/staging-nutrition-goals" element={<ProtectedRoute><Suspense fallback={<p>Загрузка теста…</p>}>{user && <StagingMultiGoalPilot key={user.id} accountId={user.id} />}</Suspense></ProtectedRoute>} />}
      {isStagingSourceReviewEnabledV15() && <Route path="/staging-source-review" element={<ProtectedRoute><Suspense fallback={<p>Загрузка теста…</p>}>{user && <StagingSourceReviewV15 key={user.id} accountId={user.id} />}</Suspense></ProtectedRoute>} />}
      {isStagingSourceReviewEnabledV15() && <Route path="/staging-snack-source-review" element={<ProtectedRoute><Suspense fallback={<p>Загрузка теста…</p>}>{user && <StagingSourceReviewV15 key={user.id+':v27'} accountId={user.id} version="v27" />}</Suspense></ProtectedRoute>} />}
      {isStagingSourceReviewEnabledV15() && <Route path="/staging-dairy-source-review" element={<ProtectedRoute><Suspense fallback={<p>Загрузка теста…</p>}>{user && <StagingSourceReviewV15 key={user.id+':v29'} accountId={user.id} version="v29" />}</Suspense></ProtectedRoute>} />}
      {isStagingSourceReviewEnabledV15() && <Route path="/staging-menu-source-review" element={<ProtectedRoute><Suspense fallback={<p>Загрузка теста…</p>}>{user && <StagingSourceReviewV15 key={user.id+':v57'} accountId={user.id} version="v57" />}</Suspense></ProtectedRoute>} />}
      {isStagingSourceReviewEnabledV15() && <Route path="/staging-smoothie-source-review" element={<ProtectedRoute><Suspense fallback={<p>Загрузка теста…</p>}>{user && <StagingSourceReviewV15 key={user.id+':v58'} accountId={user.id} version="v58" />}</Suspense></ProtectedRoute>} />}
      {isStagingSourceReviewEnabledV15() && <Route path="/staging-snack-source-review-v59" element={<ProtectedRoute><Suspense fallback={<p>Загрузка теста…</p>}>{user && <StagingSourceReviewV15 key={user.id+':v59'} accountId={user.id} version="v59" />}</Suspense></ProtectedRoute>} />}
      {isStagingSourceReviewEnabledV15() && <Route path="/staging-drink-source-review-v60" element={<ProtectedRoute><Suspense fallback={<p>Загрузка теста…</p>}>{user && <StagingSourceReviewV15 key={user.id+':v60'} accountId={user.id} version="v60" />}</Suspense></ProtectedRoute>} />}
      {isStagingSourceReviewEnabledV15() && <Route path="/staging-cut-source-review-v61" element={<ProtectedRoute><Suspense fallback={<p>Загрузка теста…</p>}>{user && <StagingSourceReviewV15 key={user.id+':v61'} accountId={user.id} version="v61" />}</Suspense></ProtectedRoute>} />}
      {isStagingSourceReviewEnabledV15() && <Route path="/staging-seafood-source-review-v62" element={<ProtectedRoute><Suspense fallback={<p>Загрузка теста…</p>}>{user && <StagingSourceReviewV15 key={user.id+':v62'} accountId={user.id} version="v62" />}</Suspense></ProtectedRoute>} />}
      {isStagingPersonalGoalPilotEnabled() && <Route path="/staging-nutrition-personal-goal/:section?" element={<ProtectedRoute><Suspense fallback={<p>Загрузка теста…</p>}>{user && <StagingPersonalGoalPilot key={user.id} accountId={user.id} />}</Suspense></ProtectedRoute>} />}
      {isStagingComponentPilotEnabled() && <Route path="/staging-nutrition-components" element={<ProtectedRoute><Suspense fallback={<p>Загрузка теста…</p>}>{user && <StagingComponentPilot key={user.id} accountId={user.id} />}</Suspense></ProtectedRoute>} />}
      {isStagingNutritionPilotEnabled() && <Route path="/staging-nutrition-pilot" element={<ProtectedRoute><Suspense fallback={<p>Загрузка теста…</p>}>{user && <StagingNutritionPilot key={user.id} accountId={user.id} />}</Suspense></ProtectedRoute>} />}
      <Route
        path="/today"
        element={
          <PremiumRoute>
            <Today
              currentUserId={user?.id}
              verifiedPremium={user?.hasPremium === true && user?.premiumAccessVerified === true}
              demoPremiumAccess={
                user?.hasPremium !== true || user?.premiumAccessVerified !== true
                  ? hasEffectivePremiumAccess(user)
                  : false
              }
            />
          </PremiumRoute>
        }
      />
      <Route
        path="/premium-recipes"
        element={
          <PremiumRoute>
            <PremiumRecipes />
          </PremiumRoute>
        }
      />
      <Route
        path="/my-program"
        element={
          <ProtectedRoute>
            <MyProgram />
          </ProtectedRoute>
        }
      />
      <Route
        path="/paywall"
        element={
          <ProtectedRoute>
            <Paywall />
          </ProtectedRoute>
        }
      />
      <Route
        path="/pose"
        element={
          <ProtectedRoute>
            <PoseCoach />
          </ProtectedRoute>
        }
      />
      <Route
        path="/pin/setup"
        element={
          <ProtectedRoute>
            <PinSetup key={user?.id ?? 'signed-out'} />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function AppShell() {
  const { authStatus, user } = useAuth();
  const location = useLocation();
  const guidedStep=isStagingPremiumGoalEnabledV19()&&['/goal/result','/goal/ready'].includes(location.pathname);
  const showBottomNavigation = !guidedStep&&shouldShowBottomNavigation(authStatus, location.pathname);
  const hasPremiumAccess = hasEffectivePremiumAccess(user);
  // Clear mounted forms, photo previews and navigation action state when account
  // ownership changes, even when both accounts land on the same route.
  const sessionScopeKey = authStatus === 'authenticated' && user?.id ? 'owner:' + user.id : authStatus;

  return (
    <AppBottomDock key={sessionScopeKey} showNavigation={showBottomNavigation} hasPremiumAccess={hasPremiumAccess}>
      <AppRoutes />
    </AppBottomDock>
  );
}

function App() {
  return (
    <Router basename={import.meta.env.BASE_URL}>
      <div className="app-container">
        <ErrorBoundary>
          <AppShell />
        </ErrorBoundary>
      </div>
    </Router>
  );
}

export default App;
