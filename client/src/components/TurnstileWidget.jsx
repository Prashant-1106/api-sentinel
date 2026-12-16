import { useEffect, useRef } from 'react';

const SCRIPT_SELECTOR = 'script[data-api-sentinel-turnstile]';
const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export default function TurnstileWidget({ siteKey, onToken, onError, resetKey = 0 }) {
  const containerRef = useRef(null);
  const widgetIdRef = useRef(null);
  const callbacksRef = useRef({ onToken, onError });

  useEffect(() => {
    callbacksRef.current = { onToken, onError };
  }, [onToken, onError]);

  useEffect(() => {
    if (!siteKey) return undefined;

    let cancelled = false;
    let script = null;

    const renderWidget = () => {
      if (cancelled || !window.turnstile || !containerRef.current || widgetIdRef.current !== null) {
        return;
      }

      try {
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          action: 'register',
          theme: 'dark',
          callback: (token) => callbacksRef.current.onToken(token),
          'expired-callback': () => callbacksRef.current.onToken(''),
          'error-callback': () => {
            callbacksRef.current.onToken('');
            if (callbacksRef.current.onError) callbacksRef.current.onError();
          },
        });
      } catch {
        if (callbacksRef.current.onError) callbacksRef.current.onError();
      }
    };

    const handleScriptError = () => {
      if (!cancelled && callbacksRef.current.onError) callbacksRef.current.onError();
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      script = document.querySelector(SCRIPT_SELECTOR);
      if (!script) {
        script = document.createElement('script');
        script.src = SCRIPT_URL;
        script.async = true;
        script.defer = true;
        script.dataset.apiSentinelTurnstile = 'true';
        document.head.appendChild(script);
      }
      script.addEventListener('load', renderWidget);
      script.addEventListener('error', handleScriptError);
    }

    return () => {
      cancelled = true;
      if (script) {
        script.removeEventListener('load', renderWidget);
        script.removeEventListener('error', handleScriptError);
      }
      if (widgetIdRef.current !== null && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [siteKey]);

  useEffect(() => {
    if (resetKey > 0 && widgetIdRef.current !== null && window.turnstile) {
      window.turnstile.reset(widgetIdRef.current);
    }
  }, [resetKey]);

  return <div ref={containerRef} className="turnstile-widget" aria-label="Bot verification" />;
}
