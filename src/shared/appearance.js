export const skins = ['native', 'lab', 'paper', 'market'];
export const motions = ['system', 'off', 'light', 'vivid'];
export const marketPalettes = ['intl', 'cn'];
const preferences = {
  skin: { key: 'dsh.milestone.appearance', choices: skins },
  motion: { key: 'dsh.milestone.motion', choices: motions },
  marketPalette: { key: 'dsh.milestone.marketPalette', choices: marketPalettes },
};

export function readPreference(name, storage) {
  const { key, choices } = preferences[name];
  try {
    const value = (storage ?? globalThis.localStorage).getItem(key);
    if (choices.includes(value)) return value;
  } catch { /* Private browsing keeps a component-local preference. */ }
  return choices[0];
}
export function writePreference(name, value, storage) {
  const { key, choices } = preferences[name];
  if (!choices.includes(value)) return;
  try { (storage ?? globalThis.localStorage).setItem(key, value); } catch { /* Optional storage. */ }
}
export function effectiveMotion(choice, reduced) {
  return reduced || choice === 'off' ? 'off' : choice === 'light' ? 'light' : 'vivid';
}
