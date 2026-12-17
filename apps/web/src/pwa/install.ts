import { createStore } from './store.ts';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
}

/** The browser's install offer, kept until a parent uses it (never shown in child mode). */
export const installOffer = createStore<InstallPromptEvent | null>(null);

export function captureInstallPrompt(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installOffer.set(event as InstallPromptEvent);
  });
  window.addEventListener('appinstalled', () => {
    installOffer.set(null);
  });
}

export async function promptInstall(): Promise<void> {
  const offer = installOffer.get();
  if (!offer) return;
  installOffer.set(null);
  await offer.prompt();
}

const IOS_HINT_KEY = 'adventure-buddy.ios-install-hint-dismissed';

/** iOS Safari has no install event: show a one-line hint until dismissed. */
export function shouldShowIosHint(): boolean {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true;
  return ios && !standalone && localStorage.getItem(IOS_HINT_KEY) !== '1';
}

export function dismissIosHint(): void {
  localStorage.setItem(IOS_HINT_KEY, '1');
}
