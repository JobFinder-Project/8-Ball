import { useEffect, useState } from 'react';

export const isPortrait = () => window.innerHeight > window.innerWidth * 1.05;

export function useIsPortrait(): boolean {
  const [portrait, setPortrait] = useState(isPortrait);
  useEffect(() => {
    const onResize = () => setPortrait(isPortrait());
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    window.screen.orientation?.addEventListener('change', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      window.screen.orientation?.removeEventListener('change', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
    };
  }, []);
  return portrait;
}

/** Must be called from a user gesture. Let the browser rotate the whole UI,
 * including touch coordinates, in either landscape direction (not primary-only).
 */
export async function enterLandscape(): Promise<boolean> {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    if (!orientation?.lock) return false;
    await orientation.lock('landscape');
    return true;
  } catch {
    return false;
  }
}
