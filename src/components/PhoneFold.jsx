import { useId, useState } from "react";
import { Icon } from "./Icon.jsx";

/** Fields that wait behind one button on a phone. On a wider screen they are always there, without the button. */
export function PhoneFold({ label, className = "", children }) {
  const [isOpen, setIsOpen] = useState(false);
  const bodyId = useId();
  return (
    <>
      <button className="phone-fold__toggle" type="button" aria-expanded={isOpen} aria-controls={bodyId}
        onClick={() => setIsOpen((open) => !open)}>
        {label}
        <Icon name="chevronD" size={18} />
      </button>
      <div id={bodyId} className={`phone-fold__body ${className}`.trim()} data-open={isOpen || undefined}>{children}</div>
    </>
  );
}
