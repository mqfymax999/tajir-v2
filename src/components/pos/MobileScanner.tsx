import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { ScanCamera, ScannerModes, type ScannerMode } from "@/components/pos/CameraScanner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePeerScanner } from "@/hooks/use-peer-scanner";

/** Presentation only: closing the QR dialog never destroys the cashier-owned peer. */
export function MobileScannerDialog({
  peerId,
  status,
  connected,
  onStart,
}: {
  peerId: string;
  status: string;
  connected: boolean;
  onStart: () => void;
}) {
  const [open, setOpen] = useState(false);
  const link =
    peerId && typeof window !== "undefined"
      ? `${window.location.origin}/?scanner=${encodeURIComponent(peerId)}`
      : "";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Dialog open={open} onOpenChange={setOpen}>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            onStart();
            setOpen(true);
          }}
        >
          ربط الموبايل كماسح
        </Button>
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="text-center sm:text-center">
            <DialogTitle>ربط الموبايل كماسح</DialogTitle>
            <DialogDescription>ربط كاميرا الهاتف بشاشة البيع</DialogDescription>
          </DialogHeader>
          {link && (
            <div className="mx-auto rounded-lg border bg-card p-4" dir="ltr">
              <QRCodeSVG
                value={link}
                size={220}
                level="M"
                marginSize={1}
                aria-label="رمز ربط الموبايل"
              />
            </div>
          )}
          <p role="status" className="text-center text-sm font-bold">
            {status}
          </p>
          <p className="break-all text-center text-xs text-muted-foreground" dir="ltr">
            {link}
          </p>
        </DialogContent>
      </Dialog>
      <span
        role="status"
        aria-label="حالة اتصال الموبايل"
        className="inline-flex items-center gap-2 text-xs font-bold text-muted-foreground"
      >
        <span
          className={
            connected
              ? "size-2 shrink-0 rounded-full bg-primary"
              : "size-2 shrink-0 rounded-full bg-muted-foreground"
          }
          aria-hidden
        />
        {status}
      </span>
    </div>
  );
}

/** Activation-free phone page; never imports or reads the POS store. */
export function MobileScannerPage({ peerId }: { peerId: string }) {
  const [mode, setMode] = useState<ScannerMode>("barcode");
  const session = usePeerScanner("phone", true, peerId);
  return (
    <main className="min-h-screen bg-background p-4 text-foreground">
      <div className="mx-auto max-w-xl space-y-4 py-4">
        <h1 className="text-center text-xl font-extrabold">كاميرا مسح المنتجات</h1>
        <ScannerModes mode={mode} onChange={setMode} />
        <ScanCamera mode={mode} onScan={session.sendCode} />
        <p
          role="status"
          aria-label="حالة اتصال الكمبيوتر"
          className="rounded-lg bg-secondary p-3 text-center text-sm font-bold"
        >
          {session.status}
        </p>
        {session.feedback && (
          <p role="status" className="text-center text-sm font-bold">
            {session.feedback}
          </p>
        )}
      </div>
    </main>
  );
}
