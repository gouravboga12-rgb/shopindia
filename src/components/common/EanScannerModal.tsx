import React, { useState, useEffect, useRef } from 'react';
import { Camera, Upload, X, Barcode, Loader2, CheckCircle2 } from 'lucide-react';

interface EanScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScanSuccess: (ean: string) => void;
  title?: string;
  subtitle?: string;
  initialValue?: string;
}

function cleanEan(raw: string): string {
  return String(raw || '').trim().replace(/[\s-]+/g, '').toUpperCase().slice(0, 32);
}

export const EanScannerModal: React.FC<EanScannerModalProps> = ({
  isOpen,
  onClose,
  onScanSuccess,
  title = 'Scan or Enter EAN Barcode',
  subtitle = 'Point your camera at the product barcode, upload a photo, or type the EAN number manually.',
  initialValue = '',
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const controlsRef = useRef<{ stop?: () => void } | null>(null);
  const activeRef = useRef(false);

  const [manualEan, setManualEan] = useState(initialValue);
  const [cameraState, setCameraState] = useState<'starting' | 'scanning' | 'error'>('starting');
  const [cameraError, setCameraError] = useState('');
  const [decodingImage, setDecodingImage] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setManualEan(initialValue || '');
      setCameraError('');
    }
  }, [isOpen, initialValue]);

  const stopCamera = () => {
    activeRef.current = false;
    try {
      controlsRef.current?.stop?.();
    } catch {
      // ignore cleanup error
    }
    controlsRef.current = null;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }

    let cancelled = false;
    activeRef.current = true;
    setCameraState('starting');
    setCameraError('');

    const startScanner = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraState('error');
        setCameraError('Camera access is not available in this browser. Upload a barcode photo or enter EAN manually.');
        return;
      }

      try {
        // Fast native BarcodeDetector when available on Chromium/Android WebView
        const NativeDetector = (window as any).BarcodeDetector;
        if (NativeDetector) {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          });
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          streamRef.current = stream;
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            await videoRef.current.play().catch(() => {});
          }
          setCameraState('scanning');

          const detector = new NativeDetector({
            formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'],
          });

          const scanFrame = async () => {
            if (cancelled || !activeRef.current || !videoRef.current) return;
            try {
              if (videoRef.current.readyState >= 2) {
                const codes = await detector.detect(videoRef.current);
                if (codes && codes.length > 0 && codes[0].rawValue) {
                  const found = cleanEan(codes[0].rawValue);
                  if (found) {
                    stopCamera();
                    onScanSuccess(found);
                    onClose();
                    return;
                  }
                }
              }
            } catch {
              // ignore transient detect frame errors
            }
            if (!cancelled && activeRef.current) {
              requestAnimationFrame(scanFrame);
            }
          };
          requestAnimationFrame(scanFrame);
          return;
        }

        // Cross-browser ZXing fallback (Firefox, Safari, Desktop)
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        if (cancelled || !videoRef.current) return;
        const reader = new BrowserMultiFormatReader();
        setCameraState('scanning');
        const controls = await reader.decodeFromVideoDevice(
          undefined,
          videoRef.current,
          (result) => {
            if (cancelled || !activeRef.current) return;
            const raw = result?.getText?.();
            if (raw) {
              const found = cleanEan(raw);
              if (found) {
                stopCamera();
                onScanSuccess(found);
                onClose();
              }
            }
          }
        );
        if (cancelled) {
          controls?.stop?.();
        } else {
          controlsRef.current = controls;
        }
      } catch (err: any) {
        if (cancelled) return;
        setCameraState('error');
        setCameraError(
          err?.name === 'NotAllowedError'
            ? 'Camera permission denied. Allow camera access, upload a photo, or type the EAN manually below.'
            : 'Unable to open camera. Upload a barcode image or enter the EAN number manually below.'
        );
      }
    };

    startScanner();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setDecodingImage(true);
    setCameraError('');
    const objectUrl = URL.createObjectURL(file);
    try {
      const { BrowserMultiFormatReader } = await import('@zxing/browser');
      const reader = new BrowserMultiFormatReader();
      const result = await reader.decodeFromImageUrl(objectUrl);
      const found = cleanEan(result?.getText?.() || '');
      if (found) {
        stopCamera();
        onScanSuccess(found);
        onClose();
      } else {
        setCameraError('Could not detect a clear EAN barcode in that photo. Try a sharper image or type the number manually.');
      }
    } catch {
      setCameraError('No barcode detected in the selected photo. Please try a closer, well-lit photo or enter EAN manually.');
    } finally {
      URL.revokeObjectURL(objectUrl);
      setDecodingImage(false);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = cleanEan(manualEan);
    if (!cleaned) return;
    stopCamera();
    onScanSuccess(cleaned);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative z-10 w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden text-left">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Barcode className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 font-heading">{title}</h3>
              <p className="text-[11px] text-slate-500 leading-snug mt-0.5">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
            aria-label="Close scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Live Camera Viewfinder */}
          <div className="relative w-full aspect-[16/10] rounded-2xl overflow-hidden bg-slate-900 border border-slate-200 flex items-center justify-center">
            <video
              ref={videoRef}
              muted
              playsInline
              autoPlay
              className={`w-full h-full object-cover ${cameraState === 'error' ? 'hidden' : 'block'}`}
            />
            {cameraState === 'starting' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/90 text-xs bg-slate-900/80">
                <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
                <span>Starting camera scanner...</span>
              </div>
            )}
            {cameraState === 'scanning' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-3/4 h-1/2 border-2 border-emerald-400/90 rounded-xl shadow-[0_0_0_9999px_rgba(0,0,0,0.35)] relative">
                  <div className="absolute inset-x-2 top-1/2 h-0.5 bg-emerald-400/90 animate-pulse" />
                </div>
                <span className="absolute bottom-2 px-2.5 py-0.5 rounded-full bg-black/60 text-white text-[10px] font-bold">
                  Align EAN-13 / EAN-8 barcode inside frame
                </span>
              </div>
            )}
            {cameraState === 'error' && (
              <div className="p-4 text-center space-y-2 text-slate-300">
                <Camera className="w-7 h-7 mx-auto text-slate-400" />
                <p className="text-xs leading-relaxed">{cameraError}</p>
              </div>
            )}
          </div>

          {cameraState !== 'error' && cameraError && (
            <p className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              {cameraError}
            </p>
          )}

          {/* Photo upload fallback */}
          <label className="w-full py-2 px-3 rounded-xl border border-dashed border-slate-300 hover:border-blue-500 bg-slate-50 hover:bg-blue-50/40 text-xs font-bold text-slate-700 flex items-center justify-center gap-2 cursor-pointer transition-colors">
            {decodingImage ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                <span>Reading barcode from image...</span>
              </>
            ) : (
              <>
                <Upload className="w-4 h-4 text-blue-600" />
                <span>Or Upload / Snap Barcode Photo</span>
              </>
            )}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleImageUpload}
              className="hidden"
            />
          </label>

          {/* Manual EAN Entry */}
          <form onSubmit={handleManualSubmit} className="pt-2 border-t border-slate-100 space-y-2">
            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              Manual EAN Number Entry
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={manualEan}
                onChange={(e) => setManualEan(e.target.value)}
                placeholder="e.g. 8901058000123"
                className="flex-1 px-3.5 py-2 border border-slate-300 rounded-xl text-sm font-numbers font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
              <button
                type="submit"
                disabled={!cleanEan(manualEan)}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Use EAN</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
