import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { posActions, usePosState } from "@/lib/pos/store";

/** Adds a named, local-currency line that is not part of stock. */
export function QuickSaleDialog() {
  const { localCurrency } = usePosState().settings;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      setName("");
      setPrice("");
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const result = posActions.addQuickSale(name, price.trim() === "" ? NaN : Number(price));
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("تمت إضافة الصنف إلى السلة دون خصم مخزون");
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        البيع السريع
      </Button>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="text-start sm:text-start">
          <DialogTitle>بيع سريع</DialogTitle>
          <DialogDescription>
            أضف صنفاً حراً بالسعر المحلي؛ لا يرتبط بمنتج ولا يخصم من المخزون.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="quick-sale-name">اسم الصنف</Label>
            <Input
              id="quick-sale-name"
              autoFocus
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="مثال: خدمة تركيب"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="quick-sale-price">السعر ({localCurrency.symbol})</Label>
            <Input
              id="quick-sale-price"
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              dir="ltr"
              className="text-end"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="submit">إضافة إلى السلة</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
