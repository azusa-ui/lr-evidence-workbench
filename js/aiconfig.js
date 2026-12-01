// AI connection settings. Kept OUT of the research state so backups and exports never carry a key.
const CFG = 'lr-ai-config';
const KEYS = 'lr-ai-keys';
const sessionKeys = {};

const defaults = () => ({ provider: 'none', models: { ollama: '', gemini: '', anthropic: 'claude-sonnet-5-5' }, ollamaBase: 'http://localhost:11434', numCtx: 32768, remember: false });

export function loadAiConfig() {
  try { return { ...defaults(), ...JSON.parse(localStorage.getItem(CFG) || '{}') }; } catch (_) { return defaults(); }
}
export function saveAiConfig(c) {
  try { localStorage.setItem(CFG, JSON.stringify(c)); } catch (_) { /* ignore */ }
}
export function getKey(provider) {
  if (sessionKeys[provider]) return sessionKeys[provider];
  try { return JSON.parse(localStorage.getItem(KEYS) || '{}')[provider] || ''; } catch (_) { return ''; }
}
export function setKey(provider, key, remember) {
  sessionKeys[provider] = key;
  try {
    const all = JSON.parse(localStorage.getItem(KEYS) || '{}');
    if (remember && key) all[provider] = key; else delete all[provider];
    localStorage.setItem(KEYS, JSON.stringify(all));
  } catch (_) { /* ignore */ }
}
export function forgetAllKeys() {
  for (const k of Object.keys(sessionKeys)) delete sessionKeys[k];
  try { localStorage.removeItem(KEYS); } catch (_) { /* ignore */ }
}
