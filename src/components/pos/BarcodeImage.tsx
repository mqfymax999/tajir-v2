import { useEffect, useRef, useState } from "react";

// JsBarcode draws into the SVG in the browser only, so it is loaded inside the effect.
export function BarcodeImage({ value }: { value: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void import("jsbarcode").then(({ default: JsBarcode }) => {
      if (cancelled || !ref.current) return;
      try {
        JsBarcode(ref.current, value, {
          format: "CODE128",
          width: 2,
          height: 56,
          margin: 0,
          fontSize: 16,
        });
        setFailed(false);
      } catch {
        setFailed(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [value]);

  return (
    <>
      <svg
        ref={ref}
        role="img"
        aria-label={`باركود ${value}`}
        className={failed ? "hidden" : "h-20 max-w-full"}
      />
      {failed && <p className="text-sm text-destructive">تعذر رسم الباركود لهذا الرقم</p>}
    </>
  );
}
