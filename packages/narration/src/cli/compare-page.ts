import type { CompareKey } from './compare-command.ts';

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * A static page for blind listening, opened straight from disk. Which profile made which letter
 * is stored encoded, not readable at a glance, and shown only after "Reveal". Picks are kept in
 * the browser's local storage for this folder.
 */
export function comparePage(key: CompareKey): string {
  const encoded = Buffer.from(JSON.stringify(key.lines.map((line) => line.takes))).toString(
    'base64',
  );
  const rows = key.lines
    .map((line, index) => {
      const number = String(index + 1).padStart(2, '0');
      const takes = Object.keys(line.takes)
        .map(
          (letter) => `
        <div class="take">
          <label><input type="radio" name="line-${number}" value="${letter}" /> ${letter}</label>
          <audio controls preload="none" src="line-${number}-${letter}.mp3"></audio>
          <span class="profile" data-line="${String(index)}" data-letter="${letter}"></span>
        </div>`,
        )
        .join('');
      return `
      <section>
        <h2>Line ${String(index + 1)}</h2>
        <p class="text">${escapeHtml(line.text)}</p>${takes}
      </section>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Narration comparison</title>
    <style>
      :root { color-scheme: light dark; font-family: system-ui, sans-serif; line-height: 1.5; }
      body { margin: 0 auto; max-width: 48rem; padding: 1.5rem; }
      section { border-top: 1px solid #8884; padding: 0.75rem 0; }
      h2 { margin: 0; font-size: 1rem; }
      .text { font-size: 1.125rem; margin: 0.25rem 0 0.5rem; }
      .take { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; margin: 0.25rem 0; }
      .take label { min-width: 3rem; font-weight: 600; }
      .take audio { flex: 1 1 16rem; }
      .profile { font-weight: 600; }
      button { font: inherit; min-height: 2.75rem; padding: 0.25rem 1rem; border-radius: 0.5rem; }
      #tally { font-weight: 600; }
    </style>
  </head>
  <body>
    <h1>Narration comparison</h1>
    <p>
      Listen to every take of a line, then pick the one that sounds best for a child of 4–8:
      natural, warm, clear at a slow pace, well pronounced. Reveal only when every line is picked.
    </p>${rows}
    <p><button type="button" id="reveal">Reveal profiles</button></p>
    <p id="tally" aria-live="polite"></p>
    <script>
      'use strict';
      const takes = JSON.parse(atob('${encoded}'));
      const store = 'narration-compare:' + location.pathname;
      const picks = JSON.parse(localStorage.getItem(store) || '{}');
      for (const input of document.querySelectorAll('input[type=radio]')) {
        if (picks[input.name] === input.value) input.checked = true;
        input.addEventListener('change', () => {
          picks[input.name] = input.value;
          localStorage.setItem(store, JSON.stringify(picks));
        });
      }
      document.getElementById('reveal').addEventListener('click', () => {
        const wins = {};
        for (const label of document.querySelectorAll('.profile')) {
          label.textContent = takes[Number(label.dataset.line)][label.dataset.letter];
        }
        takes.forEach((line, index) => {
          const pick = picks['line-' + String(index + 1).padStart(2, '0')];
          if (pick) wins[line[pick]] = (wins[line[pick]] || 0) + 1;
        });
        const picked = Object.values(wins).reduce((sum, count) => sum + count, 0);
        document.getElementById('tally').textContent =
          'Picked ' + picked + ' of ' + takes.length + ' lines. ' +
          Object.entries(wins).sort((a, b) => b[1] - a[1]).map(([name, count]) => name + ': ' + count).join(', ');
      });
    </script>
  </body>
</html>
`;
}
