import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  confirmHandwrittenReading,
  createScanCooldown,
  SCAN_FRAME,
  scanCropBox,
  type ScannerMode,
} from "@/lib/pos/scanner";
import { playScannerBeep } from "@/lib/pos/sound";

export type { ScannerMode };
export type ScanResult = { ok: boolean; message: string };

export function ScannerModes({
  mode,
  onChange,
}: {
  mode: ScannerMode;
  onChange: (mode: ScannerMode) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="وضع الكاميرا">
      {(["barcode", "handwritten"] as const).map((value) => (
        <Button
          key={value}
          type="button"
          role="radio"
          aria-checked={mode === value}
          variant={mode === value ? "default" : "outline"}
          className="h-auto min-h-11 whitespace-normal px-2 py-2 text-sm font-bold"
          onClick={() => onChange(value)}
        >
          {value === "barcode" ? "مسح باركود / QR" : "مسح أرقام مكتوبة"}
        </Button>
      ))}
    </div>
  );
}

/** One stream and one serialized analysis loop; switching modes never remounts the video. */
export function ScanCamera({
  mode,
  onScan,
}: {
  mode: ScannerMode;
  onScan: (code: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const callback = useRef(onScan);
  callback.current = onScan;
  const modeRef = useRef(mode);
  const revision = useRef(0);
  if (modeRef.current !== mode) {
    modeRef.current = mode;
    revision.current += 1;
  }
  const [status, setStatus] = useState("جارٍ فتح الكاميرا…");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let disposed = false;
    let stream: MediaStream | null = null;
    let worker: import("tesseract.js").Worker | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let previous = "";
    let lastRevision = revision.current;
    const accept = createScanCooldown();
    setError("");
    setStatus("جارٍ فتح الكاميرا…");

    async function start() {
      try {
        const acquired = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
          audio: false,
        });
        if (disposed) {
          acquired.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = acquired;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (disposed) return;
        const barcodeReader = new BrowserMultiFormatReader();
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("Canvas unavailable");
        setStatus("الكاميرا جاهزة للمسح");

        const read = async () => {
          if (disposed) return;
          const readingMode = modeRef.current;
          const readingRevision = revision.current;
          if (lastRevision !== readingRevision) {
            previous = "";
            lastRevision = readingRevision;
          }
          try {
            if (video.readyState >= 2 && video.videoWidth > 0) {
              let code = "";
              if (readingMode === "barcode") {
                // Decode the whole frame so QR codes and long barcodes both fit.
                canvas.width = Math.min(1280, video.videoWidth);
                canvas.height = Math.round((canvas.width * video.videoHeight) / video.videoWidth);
                context.drawImage(video, 0, 0, canvas.width, canvas.height);
                try {
                  code = barcodeReader.decodeFromCanvas(canvas).getText().trim();
                } catch {
                  /* No code in this frame. */
                }
              } else {
                if (!worker) {
                  setStatus("جارٍ تحميل قارئ الأرقام…");
                  const { createWorker, PSM } = await import("tesseract.js");
                  if (disposed) return;
                  const created = await createWorker("eng");
                  if (disposed) {
                    await created.terminate();
                    return;
                  }
                  worker = created;
                  await worker.setParameters({
                    tessedit_char_whitelist: "0123456789",
                    tessedit_pageseg_mode: PSM.SINGLE_LINE,
                  });
                }
                if (disposed) return;
                // Match the centered overlay to the visible object-cover area.
                const scale = Math.max(
                  video.clientWidth / video.videoWidth,
                  video.clientHeight / video.videoHeight,
                );
                const visibleWidth = video.clientWidth / scale;
                const visibleHeight = video.clientHeight / scale;
                const { width, height } = scanCropBox(
                  "handwritten",
                  visibleWidth,
                  visibleHeight,
                );
                canvas.width = width;
                canvas.height = height;
                context.drawImage(
                  video,
                  (video.videoWidth - width) / 2,
                  (video.videoHeight - height) / 2,
                  width,
                  height,
                  0,
                  0,
                  width,
                  height,
                );
                const result = await worker.recognize(canvas);
                if (disposed) return;
                if (readingRevision === revision.current) {
                  const confirmation = confirmHandwrittenReading(previous, result.data.text);
                  previous = confirmation.previous;
                  code = confirmation.confirmed ?? "";
                  setStatus(
                    previous ? `تمت قراءة ${previous}؛ جارٍ التأكيد` : "ضع الرقم بوضوح داخل الإطار",
                  );
                }
              }
              if (!disposed && readingRevision === revision.current && accept(code, Date.now())) {
                previous = "";
                callback.current(code);
                setStatus("تمت القراءة؛ الكاميرا جاهزة للمنتج التالي");
              }
            }
          } catch {
            if (!disposed) {
              setStatus("تعذرت قراءة الإطار؛ جارٍ المحاولة مجدداً");
              if (worker) {
                void worker.terminate().catch(() => {});
                worker = null;
              }
            }
          }
          if (!disposed)
            timer = setTimeout(() => void read(), readingMode === "barcode" ? 150 : 300);
        };
        void read();
      } catch {
        if (!disposed) setError("تعذر فتح الكاميرا. اسمح باستخدامها ثم أعد المحاولة.");
      }
    }
    void start();
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      if (worker) void worker.terminate().catch(() => {});
    };
  }, [attempt]);

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-lg border bg-muted" dir="ltr">
        <video
          ref={videoRef}
          muted
          playsInline
          className="aspect-video w-full object-cover"
          aria-label="كاميرا مسح المنتجات"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute top-1/2 -translate-y-1/2 rounded-xl border-4 border-primary ring-4 ring-primary/25"
          style={{
            left: `${((1 - SCAN_FRAME[mode].width) / 2) * 100}%`,
            right: `${((1 - SCAN_FRAME[mode].width) / 2) * 100}%`,
            height: `${SCAN_FRAME[mode].height * 100}%`,
          }}
        />
      </div>
      {error ? (
        <div className="space-y-2 text-center">
          <p role="alert" className="text-sm font-bold text-destructive">
            {error}
          </p>
          <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
            إعادة تشغيل الكاميرا
          </Button>
        </div>
      ) : (
        <p role="status" className="text-center text-sm font-bold">
          {status}
        </p>
      )}
    </div>
  );
}

export function CameraScannerDialog({ onCode }: { onCode: (code: string) => ScanResult }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<ScannerMode>("barcode");
  const [feedback, setFeedback] = useState<ScanResult | null>(null);
  function handleScan(code: string) {
    const result = onCode(code);
    setFeedback(result);
    // The worker hears the capture even when the code is not in stock.
    playScannerBeep();
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        سكانر الكاميرا
      </Button>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="text-start sm:text-start">
          <DialogTitle>سكانر الكاميرا</DialogTitle>
          <DialogDescription>مسح المنتجات</DialogDescription>
        </DialogHeader>
        <ScannerModes mode={mode} onChange={setMode} />
        {open && <ScanCamera mode={mode} onScan={handleScan} />}
        {feedback && (
          <p
            role="status"
            className={
              feedback.ok
                ? "text-center text-sm font-bold text-primary"
                : "text-center text-sm font-bold text-destructive"
            }
          >
            {feedback.message}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
