import { useState, type FormEvent } from "react";
import { MessageCircle, Printer } from "lucide-react";
import { toast } from "sonner";

import { ReceiptPreview } from "@/components/pos/ReceiptPreview";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useFinancialPrivacy } from "@/lib/pos/privacy";
import { printReceipt } from "@/lib/pos/print";
import { usePosState } from "@/lib/pos/store";
import type { Sale } from "@/lib/pos/types";
import { whatsappSaleUrl } from "@/lib/pos/whatsapp";

export function ReceiptDialog({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const settings = usePosState().settings;
  const numbersHidden = useFinancialPrivacy();
  const [phone, setPhone] = useState("");

  function sendWhatsapp(event: FormEvent) {
    event.preventDefault();
    const url = whatsappSaleUrl(phone, sale, settings);
    if (!url) {
      toast.error("أدخل رقم واتساب صحيحاً، مثل 0912345678");
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader className="text-start sm:text-start">
          <DialogTitle>فاتورة البيع</DialogTitle>
          <DialogDescription>
            راجع الفاتورة ثم اطبعها بالمقاس المختار في إعدادات المتجر.
          </DialogDescription>
        </DialogHeader>

        <ReceiptPreview sale={sale} settings={settings} hideNumbers={numbersHidden} />

        <Button type="button" size="lg" className="w-full" onClick={() => printReceipt(sale)}>
          <Printer aria-hidden />
          طباعة الفاتورة
        </Button>

        {settings.whatsappEnabled && (
          <form onSubmit={sendWhatsapp} className="space-y-3 rounded-lg border p-4">
            <div className="space-y-2">
              <Label htmlFor="customer-whatsapp">رقم واتساب الزبون</Label>
              <Input
                id="customer-whatsapp"
                type="tel"
                inputMode="tel"
                dir="ltr"
                className="text-end"
                autoComplete="tel"
                placeholder="0912345678"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
              />
            </div>
            <Button type="submit" variant="outline" className="w-full">
              <MessageCircle aria-hidden />
              إرسال عبر واتساب
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
