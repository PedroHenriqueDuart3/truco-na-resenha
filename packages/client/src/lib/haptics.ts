/** Vibração curta (Android/Chrome). Ignorada silenciosamente onde não há suporte. */
export function vibrate(pattern: number | number[]) {
  try {
    if ('vibrate' in navigator) navigator.vibrate(pattern);
  } catch {
    /* sem suporte */
  }
}
