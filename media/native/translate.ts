export function translate(key: string, fallback?: string, values?: Record<string, unknown>): string {
  return (fallback ?? key).replace(/{{(\w+)}}/g, (token, name) => String(values?.[name] ?? token))
}

export type Translate = typeof translate
export function useTranslate(): Translate { return translate }
export function getIntlLocale(): string { return navigator.language }
export const useIntlLocale = getIntlLocale
export const i18n = { t: translate }
