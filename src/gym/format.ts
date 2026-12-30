import { locale } from '../i18n';
export const num = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 1 });
export const clock = (seconds: number) => {
  const hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds % 3600 / 60);
  return `${hours ? `${hours}:${String(minutes).padStart(2, '0')}` : minutes}:${String(seconds % 60).padStart(2, '0')}`;
};
