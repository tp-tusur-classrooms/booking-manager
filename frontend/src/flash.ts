import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

export interface Flash {
  title: string;
  text: string;
}

function readFlash(state: unknown): Flash | null {
  const flash = (state as { flash?: Partial<Flash> } | null)?.flash;
  return typeof flash?.title === 'string' && typeof flash.text === 'string' ? { title: flash.title, text: flash.text } : null;
}

export function useFlash() {
  const location = useLocation();
  const navigate = useNavigate();
  const [flash, setFlash] = useState<Flash | null>(() => readFlash(location.state));
  const [seenKey, setSeenKey] = useState(location.key);

  if (seenKey !== location.key) {
    setSeenKey(location.key);
    const next = readFlash(location.state);
    if (next) setFlash(next);
  }

  useEffect(() => {
    if (readFlash(location.state)) navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [location, navigate]);

  return [flash, setFlash] as const;
}
