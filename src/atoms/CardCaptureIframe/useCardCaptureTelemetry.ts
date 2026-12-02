import * as React from 'react';
import { generateUUID } from '../../utils/funcs/generateUUID';

type CardCaptureStartupStep = 'iframe_opened' | 'iframe_loaded' | 'ready_received' | 'props_acknowledged';

export function useCardCaptureTelemetry(
  src: string,
  isVisible: boolean,
  tracker: unknown,
  environment?: string
) {
  // Record the farthest observed startup checkpoint for the current iframe. Keep the
  // attempt ID stable while its source is unchanged so Drops can report the same attempt.
  const startupStep = React.useRef<CardCaptureStartupStep>('iframe_opened');
  const attempt = React.useMemo(() => {
    try {
      const url = new URL(src);
      const id = generateUUID();
      url.searchParams.set('attempt_id', id);
      return { id, src: url.toString() };
    } catch {
      return { id: undefined, src };
    }
  }, [src]);
  // Give the pending timer the latest tracker and environment without restarting it
  // when the caller updates those props.
  const telemetryContext = React.useRef({ environment, tracker });
  telemetryContext.current = { environment, tracker };

  React.useEffect(() => {
    startupStep.current = 'iframe_opened';
  }, [attempt]);

  const recordStartupStep = React.useCallback((step: CardCaptureStartupStep) => {
    // The load event can arrive after a bridge event. Preserve any later checkpoint.
    if (step === 'iframe_loaded' && startupStep.current !== 'iframe_opened') return;
    startupStep.current = step;
  }, []);

  // Start the checkout deadline before the ready message. The existing ACK retry timer
  // starts after dispatch, so this also covers stalls before dispatch and after the ACK.
  // Becoming visible or unmounting clears the deadline.
  React.useEffect(() => {
    const attemptId = attempt.id;
    if (isVisible || !attemptId) return;
    const startedAt = performance.now();
    const timeout = window.setTimeout(() => {
      const { environment, tracker } = telemetryContext.current;
      reportCardCaptureTimeout({
        attempt_id: attemptId,
        tracker,
        environment,
        last_step: startupStep.current,
        elapsed_ms: Math.round(performance.now() - startedAt),
      });
    }, 10000);
    return () => window.clearTimeout(timeout);
  }, [attempt, isVisible]);

  return { attempt, recordStartupStep };
}

// The publish build substitutes the public token here for merchants who use the SDK.
declare const __SFPY_BETTER_STACK_RUM_TOKEN__: string;

type BetterStackTag = ((...args: unknown[]) => void) & { q?: unknown[][]; l?: number };
// The tag installs its global on the diagnostics iframe's window.
type RumWindow = Window & { betterstack?: BetterStackTag };

let rumFrame: HTMLIFrameElement | undefined;

function getRumWindow(token: string, environment?: string): RumWindow | undefined {
  if (rumFrame?.isConnected) return rumFrame.contentWindow ?? undefined;

  // Create the diagnostics iframe on the first failure and reuse it for later events.
  // Its window keeps the tag's global and listeners separate from the checkout document.
  const frame = window.document.createElement('iframe');
  frame.hidden = true;
  frame.title = 'Safepay checkout diagnostics';
  window.document.body.appendChild(frame);
  const rumWindow = frame.contentWindow as RumWindow | null;
  const head = frame.contentDocument?.head;
  if (!rumWindow || !head) {
    frame.remove();
    return undefined;
  }

  // Adapted from Better Stack's JavaScript tag boilerplate. The queue stores commands and
  // the bootstrap timestamp until the vendor script takes over the iframe's global.
  const queue: BetterStackTag = (...args) => queue.q?.push(args);
  queue.q = [];
  queue.l = Date.now();
  rumWindow.betterstack = queue;
  // Configure the tag before it loads. Disable its automatic pageview and restrict
  // its session cookie to the current host.
  queue('config', { crossDomainCookie: false });
  queue('init', { autoPageview: false, environment });

  // Adapted from Better Stack's JavaScript tag boilerplate. Load its script asynchronously
  // with this application's token, using the diagnostics iframe as the script document.
  const script = head.ownerDocument.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  // Keep the checkout URL out of the referrer sent with the script request.
  script.referrerPolicy = 'no-referrer';
  script.src = `https://betterstack.net/b.js?t=${encodeURIComponent(token)}`;
  // Remove the failed iframe so a later failure can try loading the tag again.
  script.onerror = () => frame.remove();
  head.appendChild(script);
  rumFrame = frame;
  return rumWindow;
}

// Report the checkpoint reached by the timed-out CardCapture attempt. Only include tracker
// values that match the expected tracker format so arbitrary caller values stay out of the event.
function reportCardCaptureTimeout(data: {
  attempt_id: string;
  environment?: string;
  tracker: unknown;
  last_step: CardCaptureStartupStep;
  elapsed_ms: number;
}): void {
  const token = typeof __SFPY_BETTER_STACK_RUM_TOKEN__ === 'string' ? __SFPY_BETTER_STACK_RUM_TOKEN__ : '';
  if (!token) return;

  try {
    const { tracker, ...event } = data;
    getRumWindow(token, event.environment)?.betterstack?.('track', 'cardcapture_startup_timeout', {
      source: 'atoms',
      ...event,
      ...(typeof tracker === 'string' && /^track_[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(tracker) ? { tracker } : {}),
    });
  } catch {
    // Telemetry is optional and must never affect checkout.
  }
}
