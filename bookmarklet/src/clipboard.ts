/** Writes text to the clipboard. Must be called from a click's own handler (a fresh user action). False if refused. */
export async function copyText(win: Window, text: string): Promise<boolean> {
  try {
    await win.navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
