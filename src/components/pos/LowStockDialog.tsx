import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { lowStockProducts } from "@/lib/pos/logic";
import { usePosState } from "@/lib/pos/store";

export function LowStockDialog() {
  const { products } = usePosState();
  const [open, setOpen] = useState(false);
  const alerts = lowStockProducts(products);
  if (alerts.length === 0) return null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        type="button"
        variant="ghost"
        className="bg-primary-foreground/10 font-bold text-primary-foreground hover:bg-primary-foreground/20 hover:text-primary-foreground"
        onClick={() => setOpen(true)}
      >
        تنبيه النواقص ({alerts.length})
      </Button>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="text-start sm:text-start">
          <DialogTitle>قائمة النواقص</DialogTitle>
          <DialogDescription>هذه الأصناف وصلت إلى حد التنبيه الذي حددته لكل منتج.</DialogDescription>
        </DialogHeader>
        <ul className="divide-y rounded-lg border">
          {alerts.map((product) => (
            <li key={product.id} className="flex items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <p className="truncate font-bold">{product.name}</p>
                <p className="text-xs text-muted-foreground" dir="ltr">{product.barcode}</p>
              </div>
              <p className="shrink-0 text-sm font-bold text-destructive">
                المتوفر {product.stock} — حد التنبيه {product.lowStockThreshold}
              </p>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
