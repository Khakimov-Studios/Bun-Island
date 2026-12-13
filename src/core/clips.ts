export interface Clip {
  text: string;
  at: number;
}

export const MAX_CLIPS = 7;
/** Longer texts are whole files; keeping several of those would only cost memory. */
const MAX_LENGTH = 100_000;

/** Puts a text on top, only once. The same list comes back when there is nothing to add. */
export function addClip(clips: Clip[], text: string, at: number): Clip[] {
  if (!text.trim() || text.length > MAX_LENGTH || clips[0]?.text === text) return clips;
  return [{ text, at }, ...clips.filter((clip) => clip.text !== text)].slice(0, MAX_CLIPS);
}

/** One line of it, for the list. */
export const preview = (text: string) => text.slice(0, 400).trim().replace(/\s+/g, " ").slice(0, 120);

export function clipKind(text: string): "link" | "color" | "text" {
  const t = text.trim();
  if (/^https?:\/\/\S+$/i.test(t)) return "link";
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(t) ? "color" : "text";
}

/** Password managers mark what they copy, so that tools like this one leave it alone. */
export const isSecret = (mimeTypes: string[]) => mimeTypes.some((type) => /passwordManagerHint|x-nautilus-clipboard-secret|org\.nspasteboard\.ConcealedType/i.test(type));
