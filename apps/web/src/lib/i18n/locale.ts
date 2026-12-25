import { useSyncExternalStore } from "react";
import { runPageTransition } from "@/lib/page-transition";
import { readStorage, writeStorage } from "@/lib/storage";
import { loadDictionary } from "./dictionary";

export type Locale = "pt-BR" | "en" | "zh-CN";

export const LOCALES: Locale[] = ["pt-BR", "en", "zh-CN"];

const STORAGE_KEY = "runelay-locale";
const listeners = new Set<() => void>();

const detectLocale = (): Locale => {
  const language = navigator.language.toLowerCase();
  if (language.startsWith("pt")) return "pt-BR";
  if (language.startsWith("zh")) return "zh-CN";
  return "en";
};

const storedLocale = (): Locale => {
  const value = readStorage(STORAGE_KEY);
  return LOCALES.find((locale) => locale === value) ?? detectLocale();
};

let current: Locale = storedLocale();
let requested: Locale = current;
document.documentElement.lang = current;

export const getLocale = () => current;

const commitLocale = (locale: Locale) => {
  current = locale;
  writeStorage(STORAGE_KEY, locale);
  document.documentElement.lang = locale;
  for (const listener of listeners) listener();
};

export const setLocale = async (locale: Locale) => {
  if (locale === requested) return;
  requested = locale;
  try {
    await loadDictionary(locale);
  } catch (error) {
    if (requested === locale) requested = current;
    throw error;
  }
  runPageTransition(() => {
    if (locale === requested) commitLocale(locale);
  });
};

export const useLocale = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
