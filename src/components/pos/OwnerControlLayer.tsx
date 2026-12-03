// What the remote owner triggers on the cashier: a full lock screen and a message popup.
import { LockKeyhole } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDateTime } from "@/lib/pos/config";
import { playAlertTone } from "@/lib/pos/sound";
import { pollOwnerControl, usePosState } from "@/lib/pos/store";

const SEEN_MESSAGE_KEY = "pos-owner-message-seen-v1";

export function RemoteLockScreen() {
  const [checking, setChecking] = useState(false);
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md space-y-4 text-center">
        <span className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-destructive text-destructive-foreground">
          <LockKeyhole className="size-8" aria-hidden />
        </span>
        <h1 className="text-2xl font-extrabold">شاشة الكاشير مقفلة</h1>
        <p className="leading-7 text-muted-foreground">
          أقفل مالك المتجر شاشة الكاشير عن بعد. ستفتح تلقائياً عند إعادة فتحها من شاشة المالك.
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={checking}
          onClick={() => {
            setChecking(true);
            void pollOwnerControl().finally(() => setChecking(false));
          }}
        >
          {checking ? "جارٍ التحقق…" : "تحديث الآن"}
        </Button>
      </div>
    </main>
  );
}

export function OwnerMessageDialog() {
  const message = usePosState().control.message;
  // undefined until the browser's record of the last message read is known.
  const [seen, setSeen] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    try {
      setSeen(localStorage.getItem(SEEN_MESSAGE_KEY));
    } catch {
      setSeen(null);
    }
  }, []);
  const pending = seen !== undefined && message !== null && message.id !== seen ? message : null;
  const pendingId = pending?.id;
  useEffect(() => {
    if (pendingId) playAlertTone();
  }, [pendingId]);

  function dismiss() {
    if (!pending) return;
    try {
      localStorage.setItem(SEEN_MESSAGE_KEY, pending.id);
    } catch {
      // The message stays dismissed for this visit.
    }
    setSeen(pending.id);
  }

  return (
    <Dialog open={pending !== null} onOpenChange={(next) => !next && dismiss()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="text-start sm:text-start">
          <DialogTitle>تنبيه من مالك المتجر</DialogTitle>
          <DialogDescription>{pending ? formatDateTime(pending.sentAt) : ""}</DialogDescription>
        </DialogHeader>
        <p className="whitespace-pre-wrap text-lg font-bold leading-8">{pending?.text}</p>
        <DialogFooter>
          <Button type="button" onClick={dismiss}>
            تم
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
