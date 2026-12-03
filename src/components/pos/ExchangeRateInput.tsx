import { useEffect, useState } from "react";

import { Input } from "@/components/ui/input";
import { importCurrency } from "@/lib/pos/logic";
import { posActions, usePosState } from "@/lib/pos/store";

/** Header field for today's rate of the import currency in the local one; every valid keystroke is saved straight away. */
export function ExchangeRateInput() {
  const { exchangeRate, settings } = usePosState();
  const [text, setText] = useState("");

  // Follows the saved value (page load, another tab) without fighting what is being typed.
  useEffect(() => {
    setText((current) =>
      Number(current) === exchangeRate ? current : exchangeRate ? String(exchangeRate) : "",
    );
  }, [exchangeRate]);

  function handleChange(value: string) {
    setText(value);
    const rate = value.trim() === "" ? 0 : Number(value);
    if (Number.isFinite(rate) && rate >= 0) posActions.setExchangeRate(rate);
  }

  return (
    <div className="flex items-center gap-2 rounded-lg bg-primary-foreground/10 px-3 py-1.5">
      <label htmlFor="exchange-rate" className="text-sm font-bold leading-tight">
        سعر صرف {importCurrency(settings).name} اليوم ({settings.localCurrency.name})
      </label>
      <Input
        id="exchange-rate"
        type="number"
        inputMode="decimal"
        min="0"
        step="any"
        dir="ltr"
        autoComplete="off"
        placeholder="0"
        className="h-10 w-28 border-0 bg-primary-foreground text-center text-lg font-extrabold tabular-nums text-primary md:text-lg"
        value={text}
        onChange={(e) => handleChange(e.target.value)}
      />
    </div>
  );
}
