/**
 * The review page's markup, styles and script, served by `review-server.ts`. Content text is
 * only ever placed with `textContent`, never as HTML.
 */

const escapeAttribute = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export const reviewPage = (token: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="review-token" content="${escapeAttribute(token)}" />
    <title>Narration review</title>
    <link rel="stylesheet" href="/review.css" />
    <script src="/review.js" defer></script>
  </head>
  <body>
    <header>
      <h1>Narration review</h1>
      <p id="summary">Loading…</p>
      <p class="hint">
        Listen to each line to the end before approving it. A rejected line gets a new take
        the next time narration is generated.
      </p>
    </header>
    <p id="error" role="alert" hidden></p>
    <main id="lines" aria-live="polite"></main>
  </body>
</html>
`;

export const reviewStyles = `:root {
  color-scheme: light dark;
  font-family: system-ui, sans-serif;
  line-height: 1.5;
  --line: #8884;
  --muted: #666;
  --ok: #1d6b3a;
  --warn: #8a4b00;
  --bad: #a3212b;
}
@media (prefers-color-scheme: dark) {
  :root { --muted: #aaa; --ok: #7fd49b; --warn: #f0b562; --bad: #ff8f97; }
}
body { margin: 0 auto; max-width: 52rem; padding: 1.5rem; }
h1 { margin: 0 0 0.25rem; font-size: 1.5rem; }
.hint, .meta { color: var(--muted); }
#error { border: 2px solid var(--bad); border-radius: 0.5rem; padding: 0.75rem; }
article { border-top: 1px solid var(--line); padding: 1rem 0; }
article h2 { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: baseline; margin: 0; font-size: 1rem; }
.status { font-weight: 600; }
.status.approved { color: var(--ok); }
.status.generated { color: var(--warn); }
.status.auto-approved { color: var(--ok); }
.status.rejected, .status.missing, .status.unknown-recording, .status.outdated { color: var(--bad); }
.spot { font-weight: 600; color: var(--warn); }
.text { margin: 0.5rem 0; font-size: 1.125rem; }
.issues { margin: 0.25rem 0; color: var(--bad); }
audio { display: block; width: 100%; margin: 0.5rem 0; }
.actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
button { font: inherit; min-height: 2.75rem; padding: 0.25rem 1rem; border-radius: 0.5rem; border: 1px solid var(--line); cursor: pointer; }
button:disabled { cursor: not-allowed; opacity: 0.55; }
button:focus-visible { outline: 3px solid Highlight; outline-offset: 2px; }
`;

export const reviewScript = `'use strict';
const token = document.querySelector('meta[name="review-token"]').content;
const linesElement = document.getElementById('lines');
const summaryElement = document.getElementById('summary');
const errorElement = document.getElementById('error');

const labels = {
  generated: 'Needs review',
  approved: 'Approved',
  'auto-approved': 'Auto-approved',
  rejected: 'Rejected',
  missing: 'No recording',
  'unknown-recording': 'Recording not in the lock file',
  outdated: 'Text changed since recording',
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showError(message) {
  errorElement.textContent = message;
  errorElement.hidden = !message;
}

async function call(path, body) {
  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: body
      ? { 'x-review-token': token, 'content-type': 'application/json' }
      : { 'x-review-token': token },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'request failed');
  return data;
}

function render(state) {
  const counts = {};
  for (const line of state.lines) counts[line.status] = (counts[line.status] || 0) + 1;
  const auto = counts['auto-approved'] || 0;
  const spots = state.lines.filter((line) => line.spotCheck).length;
  summaryElement.textContent =
    state.contentKey + '@' + state.version + ': ' + state.lines.length + ' lines, ' +
    (counts.approved || 0) + ' approved, ' + auto + ' auto-approved' +
    (spots > 0 ? ' (' + spots + ' spot check' + (spots === 1 ? '' : 's') + ' to listen to)' : '') +
    ', ' + (state.lines.length - (counts.approved || 0) - auto) + ' waiting for a person.';

  linesElement.replaceChildren();
  for (const line of state.lines) {
    const article = element('article');
    const heading = element('h2');
    heading.append(element('span', '', line.nodeKey));
    heading.append(element('span', 'status ' + line.status, labels[line.status] || line.status));
    if (line.spotCheck) heading.append(element('span', 'spot', 'Spot check'));
    if (line.durationSeconds !== undefined) {
      heading.append(element('span', 'meta', line.durationSeconds.toFixed(1) + ' s'));
    }
    article.append(heading, element('p', 'text', line.text));
    if (line.spoken) article.append(element('p', 'meta', 'Spoken as: ' + line.spoken));
    if (line.issues.length > 0) {
      const list = element('ul', 'issues');
      for (const issue of line.issues) list.append(element('li', '', issue));
      article.append(list);
    }
    if (line.sha256) {
      const audio = element('audio');
      audio.controls = true;
      audio.preload = 'metadata';
      audio.src = '/media/' + line.sha256 + '.mp3?token=' + encodeURIComponent(token);
      audio.setAttribute('aria-label', 'Recording for ' + line.nodeKey);
      article.append(audio);

      const actions = element('div', 'actions');
      const decide = (decision) => () =>
        act('/api/review', { nodeKey: line.nodeKey, sha256: line.sha256, decision });
      if (line.status !== 'rejected') {
        const approved = line.status === 'approved';
        const approve = element('button', '', approved ? 'Approved ✓' : 'Approve');
        approve.type = 'button';
        approve.disabled = approved || line.status === 'outdated';
        if (approved) approve.title = 'A person already approved this take';
        if (line.status === 'outdated') approve.title = 'Generate this line again first';
        if (!approve.disabled) {
          // A person must hear the whole line before it can be approved.
          approve.disabled = true;
          approve.title = 'Listen to the end first';
          audio.addEventListener('ended', () => {
            approve.disabled = false;
            approve.title = '';
          });
        }
        approve.addEventListener('click', decide('approved'));
        const reject = element('button', '', 'Reject');
        reject.type = 'button';
        reject.addEventListener('click', decide('rejected'));
        actions.append(approve, reject);
      }
      if (state.canRegenerate) {
        const again = element('button', '', 'New take');
        again.type = 'button';
        again.addEventListener('click', () =>
          act('/api/regenerate', { nodeKey: line.nodeKey, sha256: line.sha256 }),
        );
        actions.append(again);
      }
      article.append(actions);
    }
    linesElement.append(article);
  }
}

let busy = false;
async function act(path, body) {
  if (busy) return;
  busy = true;
  for (const button of document.querySelectorAll('button')) button.disabled = true;
  summaryElement.textContent = 'Working…';
  try {
    render(await call(path, body));
    showError('');
  } catch (error) {
    showError(error.message);
    await load();
  } finally {
    busy = false;
  }
}

async function load() {
  try {
    render(await call('/api/lines'));
    showError('');
  } catch (error) {
    showError(error.message);
  }
}

load();
`;
