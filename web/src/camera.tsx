import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';

export function cameraHelp(err: unknown): string {
  if (!window.isSecureContext) {
    return `The camera only works over HTTPS. Open https://${location.hostname}:8443${location.pathname} instead.`;
  }
  const name = (err as { name?: string })?.name;
  if (name === 'NotAllowedError') return 'Camera access is blocked. Allow the camera for this site in the browser settings, then reload.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found on this device.';
  if (name === 'NotReadableError') return 'The camera is busy in another app. Close it and try again.';
  return 'The camera could not start. Reload the page and try again.';
}

/** Start a camera into a <video>. `facing` is "user" for the front camera, "environment" for the back. */
export function useCamera(facing: 'user' | 'environment', on = true) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let stopped = false;
    setError(''); setReady(false);
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no media'), { name: window.isSecureContext ? 'NotFoundError' : 'Insecure' });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = videoRef.current;
        if (v) {
          v.srcObject = stream;
          v.setAttribute('playsinline', 'true');
          v.muted = true;
          await v.play().catch(() => {});
          setReady(true);
        }
      } catch (e) {
        if (!stopped) setError(cameraHelp(e));
      }
    })();
    return () => { stopped = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [facing, on]);
  return { videoRef, error, ready };
}

/** Grab a square JPEG from the video, mirrored like the preview. Returns a data URL of about 30 to 60 KB. */
export function snapshot(video: HTMLVideoElement, size = 480, mirror = true): string {
  const s = Math.min(video.videoWidth, video.videoHeight);
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const g = c.getContext('2d')!;
  if (mirror) { g.translate(size, 0); g.scale(-1, 1); }
  g.drawImage(video, (video.videoWidth - s) / 2, (video.videoHeight - s) / 2, s, s, 0, 0, size, size);
  return c.toDataURL('image/jpeg', 0.82);
}

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };

/**
 * Live QR scanner. Uses the browser's built-in BarcodeDetector where there is one
 * (Chrome on Android), and the jsQR library everywhere else (iPhone, iPad, Firefox).
 */
export function QrScanner({ onCode, facing = 'environment', paused = false, mirror = false }: {
  onCode: (text: string) => void; facing?: 'user' | 'environment'; paused?: boolean; mirror?: boolean;
}) {
  const { videoRef, error, ready } = useCamera(facing);
  const cb = useRef(onCode);
  cb.current = onCode;
  const last = useRef<{ text: string; at: number }>({ text: '', at: 0 });

  useEffect(() => {
    if (!ready || paused) return;
    let stop = false;
    let timer = 0;
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    const Native = (window as unknown as { BarcodeDetector?: new (o: unknown) => Detector }).BarcodeDetector;
    let detector: Detector | null = null;
    try { detector = Native ? new Native({ formats: ['qr_code'] }) : null; } catch { detector = null; }

    const found = (text: string) => {
      const now = Date.now();
      if (text === last.current.text && now - last.current.at < 4000) return false;
      last.current = { text, at: now };
      cb.current(text);
      return true;
    };
    const tick = async () => {
      if (stop) return;
      const v = videoRef.current;
      if (v && v.readyState >= 2 && v.videoWidth) {
        try {
          if (detector) {
            const codes = await detector.detect(v);
            if (codes[0]?.rawValue && found(codes[0].rawValue)) return;
          } else {
            const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
            canvas.width = Math.round(v.videoWidth * scale);
            canvas.height = Math.round(v.videoHeight * scale);
            g.drawImage(v, 0, 0, canvas.width, canvas.height);
            const img = g.getImageData(0, 0, canvas.width, canvas.height);
            const qr = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
            if (qr?.data && found(qr.data)) return;
          }
        } catch { detector = null; /* fall back to jsQR next frame */ }
      }
      timer = window.setTimeout(tick, 140);
    };
    tick();
    return () => { stop = true; window.clearTimeout(timer); };
  }, [ready, paused, videoRef]);

  return (
    <div className="scanbox">
      <video ref={videoRef} className={mirror ? 'mirror' : ''} playsInline muted />
      <div className="reticle" aria-hidden="true"><i /><i /><i /><i /></div>
      {error && <div className="camerr" role="alert">{error}</div>}
      {!error && !ready && <div className="camerr soft">Starting camera…</div>}
    </div>
  );
}

export function QrImage({ text, size = 260, className }: { text: string; size?: number; className?: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    QRCode.toDataURL(text, { width: size * 2, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b1a19', light: '#ffffff' } }).then(setSrc, () => setSrc(''));
  }, [text, size]);
  return src ? <img className={`qr ${className ?? ''}`} src={src} width={size} height={size} alt="Badge QR code" /> : <div className="qr" style={{ width: size, height: size }} />;
}

/** A visitor photo, or their initials when there is none. */
export function Avatar({ src, name, size = 44 }: { src: string | null; name: string; size?: number }) {
  const [bad, setBad] = useState(false);
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
  if (!src || bad) return <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden="true">{initials}</span>;
  return <img className="avatar" src={src} alt="" width={size} height={size} onError={() => setBad(true)} loading="lazy" />;
}
