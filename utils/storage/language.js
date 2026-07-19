import { STORAGE_KEYS } from './keys.js';
import { get, set } from './core.js';

export async function getLanguage() {
  const saved = await get(STORAGE_KEYS.LANGUAGE);
  if (saved) return saved;
  const browserLang = (navigator.language || '').toLowerCase();
  if (browserLang.startsWith('zh-tw') || browserLang.startsWith('zh-hant')) return 'zh-TW';
  if (browserLang.startsWith('zh')) return 'zh';
  return 'en';
}

export async function setLanguage(lang) {
  await set(STORAGE_KEYS.LANGUAGE, lang);
}
