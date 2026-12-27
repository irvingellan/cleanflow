import { useEffect, useState } from "react";

const slowAnswer = 8_000;

/** Firestore keeps waiting without a connection instead of failing, so say it. `step` starts the wait again. */
export function useSlowAnswer(isWaiting, step) {
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    if (!isWaiting) return undefined;
    const timer = setTimeout(() => setIsSlow(true), slowAnswer);
    return () => { clearTimeout(timer); setIsSlow(false); };
  }, [isWaiting, step]);
  return isSlow;
}
