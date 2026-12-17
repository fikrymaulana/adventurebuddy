import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  type CurrentUserResponse,
} from '@adventure-buddy/contracts';
import { useId, useState, type SubmitEvent } from 'react';
import { login, register } from '../api/parent.ts';

type Mode = 'signIn' | 'register';

const fieldClass =
  'w-full rounded-lg border border-slate-400 bg-white px-3 py-3 text-base text-slate-900 focus:border-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-700';
const primaryButton =
  'min-h-12 w-full rounded-lg bg-amber-700 px-4 py-3 text-base font-semibold text-white hover:bg-amber-800 focus:outline-none focus:ring-2 focus:ring-amber-900 focus:ring-offset-2 disabled:opacity-60';

/** Parent sign-in and account creation. Children never see this screen's controls. */
export function AuthScreen({ onSignedIn }: { onSignedIn: (user: CurrentUserResponse) => void }) {
  const [mode, setMode] = useState<Mode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = { email: useId(), password: useId(), hint: useId() };

  const isRegister = mode === 'register';

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await (isRegister ? register : login)(email, password);
    setBusy(false);
    if (result.ok) {
      onSignedIn(result.data);
    } else {
      setError(
        result.code === 'bad_request'
          ? 'Please check your email address and password.'
          : result.message,
      );
    }
  }

  function switchMode() {
    setMode(isRegister ? 'signIn' : 'register');
    setError(null);
  }

  return (
    <section aria-labelledby="auth-heading" className="w-full max-w-sm">
      <h2 id="auth-heading" className="mb-6 text-2xl font-bold">
        {isRegister ? 'Create a parent account' : 'Parent sign in'}
      </h2>
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4 text-left">
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.email} className="font-semibold">
            Email
          </label>
          <input
            id={ids.email}
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
            className={fieldClass}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.password} className="font-semibold">
            Password
          </label>
          <input
            id={ids.password}
            type="password"
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            required
            minLength={isRegister ? PASSWORD_MIN_LENGTH : 1}
            maxLength={PASSWORD_MAX_LENGTH}
            aria-describedby={isRegister ? ids.hint : undefined}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
            className={fieldClass}
          />
          {isRegister && (
            <p id={ids.hint} className="text-sm text-slate-700">
              At least {PASSWORD_MIN_LENGTH} characters. A short phrase works well.
            </p>
          )}
        </div>
        {error && (
          <p role="alert" className="rounded-lg bg-rose-100 px-3 py-2 text-rose-900">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy} className={primaryButton}>
          {isRegister ? 'Create account' : 'Sign in'}
        </button>
      </form>
      <button
        type="button"
        onClick={switchMode}
        className="mt-4 min-h-12 w-full rounded-lg px-4 py-3 font-semibold text-amber-900 underline hover:bg-amber-100 focus:outline-none focus:ring-2 focus:ring-amber-900"
      >
        {isRegister ? 'I already have an account' : 'Create a new account'}
      </button>
    </section>
  );
}
