'use client';
import { useEffect, useState } from 'react';
import { hasConsent } from '../../lib/consent';
import { usePathname } from 'next/navigation';
import { sendHeartbeat } from '../../utils/opsService';

const BEAT_MS = 30_000;

/** Random per-tab id (not a tracking cookie: cleared when the tab closes). */
function visitorId() {
  try {
    let id = sessionStorage.getItem('solace_visitor_id');
    if (!id) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
      sessionStorage.setItem('solace_visitor_id', id);
    }
    return id;
  } catch {
    return '';
  }
}

/** Random per-device id persisted in localStorage for unique visitor counting. */
function clientId() {
  try {
    let id = localStorage.getItem('solace_client_id');
    if (!id) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem('solace_client_id', id);
    }
    return id;
  } catch {
    return '';
  }
}

/**
 * Lets the admin console show how many people have Solace open right now and
 * on which page. Sends the current path every 30s and on navigation.
 */
export default function PresenceBeacon() {
  const pathname = usePathname();
  // Only runs with analytics consent; starts/stops live when the choice changes.
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    setAllowed(hasConsent('analytics'));
    const onChange = () => setAllowed(hasConsent('analytics'));
    window.addEventListener('solace-consent-changed', onChange);
    return () => window.removeEventListener('solace-consent-changed', onChange);
  }, []);

  useEffect(() => {
    if (!allowed) return;
    const id = visitorId();
    if (!id) return;
    const cid = clientId() || id;
    const beat = () => sendHeartbeat(id, pathname || '/', cid);
    beat();
    const timer = setInterval(beat, BEAT_MS);
    const onVisible = () => document.visibilityState === 'visible' && beat();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [pathname, allowed]);

  return null;
}
