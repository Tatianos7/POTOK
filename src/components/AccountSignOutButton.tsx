import { useRef, useState } from 'react';
import { LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const button = "inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-400 px-3 text-sm text-white hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 disabled:opacity-50";

export default function AccountSignOutButton() {
  const { logout } = useAuth();
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const handleSignOut = async () => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError(false);
    try {
      // The protected route replaces this screen with login after the session clears.
      if (!await logout('local')) {
        locked.current = false;
        setBusy(false);
      }
    } catch {
      locked.current = false;
      setBusy(false);
      setError(true);
    }
  };

  return <div className="min-w-0">
    <button type="button" className={button} disabled={busy} onClick={handleSignOut}>
      <LogOut size={16} aria-hidden="true" />
      {busy ? 'Выходим…' : 'Выйти из аккаунта'}
    </button>
    {error && <p role="alert" className="mt-2 text-sm">Не удалось выйти. Проверьте соединение и повторите.</p>}
  </div>;
}
