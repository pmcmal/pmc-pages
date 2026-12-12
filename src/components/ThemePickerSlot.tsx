import { Suspense, lazy, useState } from "react";
import { ThemePickerTrigger } from "@/components/ThemePickerTrigger";

// Picker motywow ladowany leniwie: do pierwszego klikniecia na stronie jest
// tylko lekki przycisk, a Radix Popover + floating-ui + siatka podgladow
// (~25 kB min) siedza w osobnym chunku. Najechanie / fokus zaczyna pobieranie
// wczesniej, zeby po kliknieciu popover otworzyl sie praktycznie od razu.
const loadPicker = () => import("@/components/ThemePicker");
const ThemePicker = lazy(() => loadPicker().then((m) => ({ default: m.ThemePicker })));

export const ThemePickerSlot = () => {
  const [requested, setRequested] = useState(false);
  const [open, setOpen] = useState(false);

  const trigger = (
    <ThemePickerTrigger
      aria-haspopup="dialog"
      aria-expanded={false}
      onPointerEnter={() => void loadPicker()}
      onFocus={() => void loadPicker()}
      onClick={() => {
        setRequested(true);
        setOpen(true);
      }}
    />
  );

  if (!requested) return trigger;
  return (
    <Suspense fallback={trigger}>
      <ThemePicker open={open} onOpenChange={setOpen} />
    </Suspense>
  );
};
