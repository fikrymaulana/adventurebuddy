const KEY = 'ab-parent-area';

/**
 * Whether a grown-up has this tab in the parent area. Launching the app opens the child home;
 * this keeps a reload in the parent area there. It lasts until child mode starts or the app is
 * closed, and it is a convenience, not a security control: the server authorises every request.
 */
export function inParentArea(): boolean {
  try {
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setParentArea(open: boolean) {
  try {
    if (open) sessionStorage.setItem(KEY, '1');
    else sessionStorage.removeItem(KEY);
  } catch {
    // Without storage, a reload opens the child home.
  }
}
