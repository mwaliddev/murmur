import { useEffect, useState } from 'react';
import { authApi, setCsrfToken } from './lib/api.js';
import { AuthScreen } from './components/AuthScreen.jsx';
import { ChatProvider } from './context/ChatContext.jsx';
import { ChatPage } from './pages/ChatPage.jsx';

/** @returns {'light' | 'dark'} */
function initialTheme() {
  try {
    const stored = localStorage.getItem('murmur.theme');
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Ignore.
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** @returns {string | null} */
function inviteTokenFromPath() {
  const match = window.location.pathname.match(/^\/invite\/([A-Za-z0-9_-]+)$/);
  return match ? match[1] : null;
}

export function App() {
  const [auth, setAuth] = useState(/** @type {any | null} */ (null));
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState(initialTheme);
  const [inviteToken, setInviteToken] = useState(inviteTokenFromPath);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    try {
      localStorage.setItem('murmur.theme', theme);
    } catch {
      // Ignore.
    }
  }, [theme]);

  useEffect(() => {
    let cancelled = false;
    authApi
      .me()
      .then((data) => {
        if (cancelled) return;
        setCsrfToken(data.csrfToken);
        setAuth(data);
      })
      .catch(() => {
        if (!cancelled) setAuth(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function handleAuthenticated(data) {
    setAuth(data);
    setInviteToken(inviteTokenFromPath());
  }

  function handleLogout() {
    setCsrfToken(null);
    setAuth(null);
    window.history.replaceState({}, '', '/');
  }

  if (loading) {
    return (
      <main className="boot-screen" aria-busy="true" aria-label="Loading Murmur">
        <div className="brand brand-large">
          <span className="brand-mark" aria-hidden="true">
            m
          </span>
          <span>murmur</span>
        </div>
        <div className="boot-bars" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <p>Opening your rooms…</p>
      </main>
    );
  }

  if (!auth) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  return (
    <ChatProvider
      user={auth.user}
      onLogout={handleLogout}
      onUserUpdate={(user) => setAuth((current) => ({ ...current, user }))}
    >
      <ChatPage
        user={auth.user}
        theme={theme}
        onToggleTheme={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
        inviteToken={inviteToken}
        onInviteHandled={() => setInviteToken(null)}
      />
    </ChatProvider>
  );
}
