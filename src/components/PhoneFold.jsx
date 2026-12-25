import { useId, useState } from "react";
import { Icon } from "./Icon.jsx";

/**
 * Fields that wait behind one button on a phone. On a wider screen they are always there, without the button,
 * unless `always` keeps the button there too.
 */
export function PhoneFold({ label, className = "", always = false, children }) {
  const [isOpen, setIsOpen] = useState(false);
  const bodyId = useId();
  const names = (base) => [base, always && `${base}--always`].filter(Boolean).join(" ");
  return (
    <>
      <button className={names("phone-fold__toggle")} type="button" aria-expanded={isOpen} aria-controls={bodyId}
        onClick={() => setIsOpen((open) => !open)}>
        {label}
        <Icon name="chevronD" size={18} />
      </button>
      <div id={bodyId} className={`${names("phone-fold__body")} ${className}`.trim()} data-open={isOpen || undefined}>{children}</div>
    </>
  );
}
