import {
  AGE_BANDS,
  ageBandSchema,
  NICKNAME_MAX_LENGTH,
  type AgeBand,
  type ChildProfileResponse,
  type CurrentUserResponse,
} from '@adventure-buddy/contracts';
import { useEffect, useId, useState, type SubmitEvent } from 'react';
import {
  getHistory,
  savePreferences,
  createChild,
  deleteChild,
  listChildren,
  logout,
} from '../api/parent.ts';
import { forgetDevice } from '../child/device.ts';

const AGE_BAND_LABELS: Record<AgeBand, string> = { '4-5': 'Ages 4–5', '6-8': 'Ages 6–8' };

const fieldClass =
  'w-full rounded-lg border border-slate-400 bg-white px-3 py-3 text-base text-slate-900 focus:border-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-700';
const primaryButton =
  'min-h-12 rounded-lg bg-amber-700 px-4 py-3 font-semibold text-white hover:bg-amber-800 focus:outline-none focus:ring-2 focus:ring-amber-900 focus:ring-offset-2 disabled:opacity-60';
const quietButton =
  'min-h-12 rounded-lg border border-slate-400 bg-white px-4 py-3 font-semibold text-slate-900 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-900';

type Profiles =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; items: ChildProfileResponse[] };

/** The parent area: child profiles, sign out, and the way into child mode. */
export function Dashboard({
  user,
  onSignedOut,
  onPlay,
}: {
  user: CurrentUserResponse;
  onSignedOut: () => void;
  /** Hands the device to this child. */
  onPlay: (childId: string) => void;
}) {
  const [profiles, setProfiles] = useState<Profiles>({ state: 'loading' });

  useEffect(() => {
    let active = true;
    void listChildren().then((result) => {
      if (!active) return;
      if (result.ok) setProfiles({ state: 'ready', items: result.data.items });
      else if (result.status === 401) onSignedOut();
      else setProfiles({ state: 'error', message: result.message });
    });
    return () => {
      active = false;
    };
  }, [onSignedOut]);

  async function signOut() {
    await logout();
    forgetDevice();
    onSignedOut();
  }

  return (
    <section aria-labelledby="dashboard-heading" className="flex w-full max-w-lg flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-left">
          <h2 id="dashboard-heading" className="text-2xl font-bold">
            Your children
          </h2>
          <p className="text-slate-700">Signed in as {user.email}</p>
        </div>
        <button type="button" onClick={() => void signOut()} className={quietButton}>
          Sign out
        </button>
      </div>

      {profiles.state === 'loading' && <p>Loading profiles…</p>}
      {profiles.state === 'error' && (
        <p role="alert" className="rounded-lg bg-rose-100 px-3 py-2 text-rose-900">
          {profiles.message}
        </p>
      )}
      {profiles.state === 'ready' && (
        <>
          {/* With several children the grown-up says who is playing, so the child never has to. */}
          {profiles.items.map((profile) => (
            <button
              key={profile.id}
              type="button"
              onClick={() => {
                onPlay(profile.id);
              }}
              className={primaryButton}
            >
              {profiles.items.length === 1
                ? 'Start child mode'
                : `Start child mode for ${profile.nickname}`}
            </button>
          ))}
          <ProfileList
            items={profiles.items}
            onDeleted={(id) => {
              setProfiles({
                state: 'ready',
                items: profiles.items.filter((profile) => profile.id !== id),
              });
            }}
          />
          <AddProfileForm
            onAdded={(profile) => {
              setProfiles({ state: 'ready', items: [...profiles.items, profile] });
            }}
          />
        </>
      )}
    </section>
  );
}

function ProfileList({
  items,
  onDeleted,
}: {
  items: ChildProfileResponse[];
  onDeleted: (id: string) => void;
}) {
  if (items.length === 0) {
    return <p className="text-left text-slate-700">No profiles yet. Add one below.</p>;
  }
  return (
    <ul className="flex flex-col gap-3" aria-label="Child profiles">
      {items.map((profile) => (
        <ProfileRow key={profile.id} profile={profile} onDeleted={onDeleted} />
      ))}
    </ul>
  );
}

function ProfileRow({
  profile,
  onDeleted,
}: {
  profile: ChildProfileResponse;
  onDeleted: (id: string) => void;
}) {
  // Two-step removal instead of a browser confirm dialog.
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    const result = await deleteChild(profile.id);
    if (result.ok || result.status === 404) onDeleted(profile.id);
    else setError(result.message);
  }

  return (
    <li className="flex flex-col gap-2 rounded-xl bg-white p-4 text-left shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-lg font-semibold">{profile.nickname}</p>
          <p className="text-slate-700">{AGE_BAND_LABELS[profile.ageBand]}</p>
        </div>
        {confirming ? (
          <div className="flex gap-2">
            <button type="button" onClick={() => void remove()} className={primaryButton}>
              Remove {profile.nickname}
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
              }}
              className={quietButton}
            >
              Keep
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setConfirming(true);
            }}
            className={quietButton}
            aria-label={`Remove ${profile.nickname}`}
          >
            Remove
          </button>
        )}
      </div>
      <ProfileDetails profile={profile} />
      {error && (
        <p role="alert" className="text-rose-900">
          {error}
        </p>
      )}
    </li>
  );
}

function AddProfileForm({ onAdded }: { onAdded: (profile: ChildProfileResponse) => void }) {
  const [nickname, setNickname] = useState('');
  const [ageBand, setAgeBand] = useState<AgeBand>('4-5');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = { nickname: useId(), hint: useId(), ageBand: useId() };

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await createChild(nickname, ageBand);
    setBusy(false);
    if (result.ok) {
      onAdded(result.data);
      setNickname('');
    } else {
      setError(
        result.code === 'bad_request'
          ? 'Please use a short nickname with letters, numbers or spaces.'
          : result.message,
      );
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      aria-labelledby="add-profile-heading"
      className="flex flex-col gap-4 rounded-xl bg-white p-4 text-left shadow-sm"
    >
      <h3 id="add-profile-heading" className="text-xl font-bold">
        Add a child
      </h3>
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.nickname} className="font-semibold">
          Nickname
        </label>
        <input
          id={ids.nickname}
          required
          maxLength={NICKNAME_MAX_LENGTH}
          autoComplete="off"
          aria-describedby={ids.hint}
          value={nickname}
          onChange={(event) => {
            setNickname(event.target.value);
          }}
          className={fieldClass}
        />
        <p id={ids.hint} className="text-sm text-slate-700">
          A nickname only, not your child&apos;s full name.
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.ageBand} className="font-semibold">
          Age
        </label>
        <select
          id={ids.ageBand}
          value={ageBand}
          onChange={(event) => {
            const parsed = ageBandSchema.safeParse(event.target.value);
            if (parsed.success) setAgeBand(parsed.data);
          }}
          className={fieldClass}
        >
          {AGE_BANDS.map((band) => (
            <option key={band} value={band}>
              {AGE_BAND_LABELS[band]}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-rose-100 px-3 py-2 text-rose-900">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className={primaryButton}>
        Add child
      </button>
    </form>
  );
}

function ProfileDetails({ profile }: { profile: ChildProfileResponse }) {
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<{ id: string; title: string; completedAt: string }[]>();
  const [prefs, setPrefs] = useState(profile.preferences);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!open) return;
    let active = true;
    void getHistory(profile.id).then((result) => {
      if (!active) return;
      if (result.ok) setHistory(result.data.items);
      else setMessage(result.message);
    });
    return () => {
      active = false;
    };
  }, [profile.id, open]);
  async function save() {
    setSaving(true);
    const result = await savePreferences(profile.id, prefs);
    setSaving(false);
    setMessage(result.ok ? 'Settings saved.' : result.message);
  }
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        className="min-h-12 font-bold text-teal-800 underline"
        onClick={() => {
          setOpen(!open);
          setMessage('');
        }}
      >
        History and settings
      </button>
      {open && (
        <div className="grid gap-3">
          <h3 className="font-bold">Completed adventures</h3>
          {history?.length === 0 && <p>No completed adventures yet.</p>}
          {history === undefined && !message && <p>Loading…</p>}
          {history?.map((item) => (
            <p key={item.id}>
              {item.title} · {new Date(item.completedAt).toLocaleDateString()}
            </p>
          ))}
          <label>
            <input
              type="checkbox"
              checked={prefs.voiceEnabled !== false}
              onChange={(e) => {
                setPrefs({ ...prefs, voiceEnabled: e.target.checked });
                setMessage('');
              }}
            />{' '}
            Play narration automatically
          </label>
          <label>
            <input
              type="checkbox"
              checked={prefs.reducedMotion === true}
              onChange={(e) => {
                setPrefs({ ...prefs, reducedMotion: e.target.checked });
                setMessage('');
              }}
            />{' '}
            Reduce motion
          </label>
          <button
            type="button"
            className={quietButton}
            disabled={saving}
            onClick={() => void save()}
          >
            Save settings
          </button>
          <p role="status">{message}</p>
        </div>
      )}
    </div>
  );
}
