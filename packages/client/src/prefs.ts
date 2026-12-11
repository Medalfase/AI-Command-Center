import { useEffect, useState } from 'react';

function usePref<T extends string>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => (localStorage.getItem(key) as T) || initial);
  useEffect(() => { localStorage.setItem(key, v); }, [key, v]);
  return [v, setV];
}

export function usePrefs() {
  const [theme, setTheme] = usePref<'dark' | 'light'>('acc.theme', 'dark');
  const [mode, setMode] = usePref<'lively' | 'professional'>('acc.mode', 'lively');
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0b0d12' : '#f5f6fa');
  }, [theme]);
  useEffect(() => { document.documentElement.dataset.mode = mode; }, [mode]);
  return { theme, setTheme, mode, setMode };
}
