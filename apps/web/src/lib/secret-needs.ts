/** One thing a new password or passphrase has to be, and whether it is that yet. */
export interface Need { text: string; met: boolean }

interface Asks {
  min?: number;
  /** Only where the server sets one. A passphrase never leaves the browser. */
  max?: number;
  /** Another secret it may not repeat, and what to call that one. */
  unlike?: { value: string; name: string };
  /** What was typed the second time, where the form asks twice. */
  again?: string;
}

/** The same rules the forms and the server check, so that nobody learns them from an error. Nothing is met before typing starts. */
export function secretNeeds(value: string, { min = 12, max, unlike, again }: Asks = {}): Need[] {
  const { length } = value;
  return [
    { text: max ? `${min} to ${max} characters` : `At least ${min} characters`, met: length >= min && (!max || length <= max) },
    ...(unlike ? [{ text: `Different from your ${unlike.name}`, met: length > 0 && value !== unlike.value }] : []),
    ...(again === undefined ? [] : [{ text: "Typed the same twice", met: length > 0 && value === again }]),
  ];
}
