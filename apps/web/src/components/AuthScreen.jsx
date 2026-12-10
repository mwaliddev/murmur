import { useState } from 'react';
import { loginSchema, signupSchema } from '@murmur/shared';
import { authApi, setCsrfToken } from '../lib/api.js';
import { IconArrowDown, IconLock, IconSpark } from './Icons.jsx';

/**
 * @param {{ onAuthenticated: (data: any) => void, inviteName?: string | null }} props
 */
export function AuthScreen({ onAuthenticated, inviteName = null }) {
  const [mode, setMode] = useState('login');
  const [values, setValues] = useState({ email: '', password: '', displayName: '' });
  const [errors, setErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isSignup = mode === 'signup';

  /** @param {React.FormEvent<HTMLFormElement>} event */
  async function handleSubmit(event) {
    event.preventDefault();
    setErrors({});
    setMessage('');
    const parsed = isSignup
      ? signupSchema.safeParse(values)
      : loginSchema.safeParse({ email: values.email, password: values.password });
    if (!parsed.success) {
      /** @type {Record<string, string>} */
      const fieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? 'form');
        if (!fieldErrors[field]) fieldErrors[field] = issue.message;
      }
      setErrors(fieldErrors);
      return;
    }
    setSubmitting(true);
    try {
      const data = isSignup
        ? await authApi.signup(/** @type {any} */ (parsed.data))
        : await authApi.login(parsed.data);
      setCsrfToken(data.csrfToken);
      onAuthenticated(data);
    } catch (error) {
      const details = /** @type {any} */ (error).details;
      if (details?.issues) {
        /** @type {Record<string, string>} */
        const fieldErrors = {};
        for (const issue of details.issues) {
          fieldErrors[String(issue.path).split('.')[0]] ??= issue.message;
        }
        setErrors(fieldErrors);
      }
      setMessage(/** @type {Error} */ (error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-story" aria-label="About Murmur">
        <div className="brand brand-large">
          <span className="brand-mark" aria-hidden="true">
            m
          </span>
          <span>murmur</span>
        </div>
        <div className="auth-story-copy">
          <p className="eyebrow">Real-time rooms, calmly organised</p>
          <h1>
            Every conversation has
            <span className="auth-accent"> a colour of its own.</span>
          </h1>
          <p className="lede">
            Murmur keeps the room you are in legible: a steady colour rail, live messages,
            and no refresh button in sight.
          </p>
          <ul className="auth-points">
            <li>
              <IconSpark size={18} />
              Live delivery over WebSockets with reconnect recovery.
            </li>
            <li>
              <IconLock size={18} />
              Private rooms, expiring invites and moderator tools.
            </li>
            <li>
              <IconArrowDown size={18} />
              Unread counts that never hijack your scroll position.
            </li>
          </ul>
        </div>
        <div className="auth-swatches" aria-hidden="true">
          {['indigo', 'teal', 'amber', 'rose', 'violet', 'lime', 'sky', 'clay'].map((tone) => (
            <span key={tone} className={`color-chip room-tone-${tone}`} />
          ))}
        </div>
        <p className="auth-footnote">
          Demo after seeding: alice@murmur.local · murmur-demo-pass-123
        </p>
      </section>

      <section className="auth-panel" aria-labelledby="auth-heading">
        <div className="auth-panel-inner">
          {inviteName ? (
            <p className="invite-note">
              Sign in to accept your invite to <strong>{inviteName}</strong>.
            </p>
          ) : null}
          <p className="eyebrow">{isSignup ? 'Create an account' : 'Welcome back'}</p>
          <h2 id="auth-heading">{isSignup ? 'Join the conversation' : 'Sign in to Murmur'}</h2>
          <form onSubmit={handleSubmit} noValidate>
            {isSignup ? (
              <label className="field">
                <span>Display name</span>
                <input
                  name="displayName"
                  autoComplete="name"
                  value={values.displayName}
                  onChange={(event) =>
                    setValues((current) => ({ ...current, displayName: event.target.value }))
                  }
                  aria-invalid={Boolean(errors.displayName)}
                  aria-describedby={errors.displayName ? 'displayName-error' : undefined}
                  placeholder="Ada Lovelace"
                  required
                />
                {errors.displayName ? (
                  <em id="displayName-error" className="field-error">
                    {errors.displayName}
                  </em>
                ) : null}
              </label>
            ) : null}
            <label className="field">
              <span>Email</span>
              <input
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={values.email}
                onChange={(event) =>
                  setValues((current) => ({ ...current, email: event.target.value }))
                }
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? 'email-error' : undefined}
                placeholder="you@example.com"
                required
              />
              {errors.email ? (
                <em id="email-error" className="field-error">
                  {errors.email}
                </em>
              ) : null}
            </label>
            <label className="field">
              <span>Password</span>
              <input
                name="password"
                type="password"
                autoComplete={isSignup ? 'new-password' : 'current-password'}
                value={values.password}
                onChange={(event) =>
                  setValues((current) => ({ ...current, password: event.target.value }))
                }
                aria-invalid={Boolean(errors.password)}
                aria-describedby={errors.password ? 'password-error' : isSignup ? 'password-hint' : undefined}
                placeholder={isSignup ? 'At least 12 characters' : 'Your password'}
                required
              />
              {errors.password ? (
                <em id="password-error" className="field-error">
                  {errors.password}
                </em>
              ) : isSignup ? (
                <em id="password-hint" className="field-hint">
                  Twelve characters or more. Long passphrases welcome.
                </em>
              ) : null}
            </label>
            {message ? (
              <p className="form-alert" role="alert">
                {message}
              </p>
            ) : null}
            <button className="button button-primary button-wide" type="submit" disabled={submitting}>
              {submitting ? 'One moment…' : isSignup ? 'Create account' : 'Sign in'}
            </button>
          </form>
          <p className="auth-switch">
            {isSignup ? 'Already have an account?' : 'New to Murmur?'}{' '}
            <button
              type="button"
              className="link-button"
              onClick={() => {
                setMode(isSignup ? 'login' : 'signup');
                setErrors({});
                setMessage('');
              }}
            >
              {isSignup ? 'Sign in' : 'Create one'}
            </button>
          </p>
        </div>
      </section>
    </main>
  );
}
