import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { promptInstall, useInstallState } from "@/lib/pos/install";

export function InstallAppButton({ className }: { className?: string }) {
  const state = useInstallState();

  async function handleInstall() {
    if (await promptInstall()) return;
    toast.info(
      "افتح قائمة المتصفح واختر «إضافة إلى الشاشة الرئيسية» أو «تثبيت التطبيق». يظهر خيار التثبيت المباشر في الموقع المنشور.",
      { duration: 8000 },
    );
  }

  return (
    <div className={className}>
      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={state === "installed"}
        onClick={() => void handleInstall()}
      >
        تثبيت التطبيق على الجهاز
      </Button>
      {state === "installed" && (
        <p className="mt-1 text-center text-xs text-muted-foreground">
          التطبيق مثبت ويعمل الآن بدون شريط المتصفح.
        </p>
      )}
    </div>
  );
}
