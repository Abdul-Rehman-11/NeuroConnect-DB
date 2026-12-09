import { useEffect, useState } from 'react'

export type Theme = 'light' | 'dark'

// The theme is set on <html data-theme="..."> (first by index.html, then here) and remembered in this browser.
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem('nc-theme', theme) } catch { /* storage can be blocked; the theme still applies */ }
  }, [theme])

  return { theme, toggle: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')) }
}
