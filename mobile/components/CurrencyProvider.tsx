import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { readCurrency, readCurrencySync, saveCurrency, setActiveCurrency, type CurrencyCode } from "../lib/currency";

type CurrencyContextValue = {
  code: CurrencyCode;
  setCurrency: (code: CurrencyCode) => void;
};

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

export function CurrencyProvider({ email, children }: { email: string; children: ReactNode }) {
  const [code, setCode] = useState<CurrencyCode>(() => readCurrencySync(email));
  // formatInr reads this during render, so it has to be current before children paint.
  setActiveCurrency(code);
  // A stored read that resolves after a tap must not put the old currency back.
  const selection = useRef(0);

  useEffect(() => {
    let live = true;
    const stamp = selection.current;
    void readCurrency(email).then((next) => {
      if (!live || selection.current !== stamp) return;
      setActiveCurrency(next);
      setCode(next);
    });
    return () => {
      live = false;
    };
  }, [email]);

  const setCurrency = useCallback(
    (next: CurrencyCode) => {
      selection.current += 1;
      setActiveCurrency(next);
      setCode(next);
      void saveCurrency(next, email);
    },
    [email],
  );

  return <CurrencyContext.Provider value={{ code, setCurrency }}>{children}</CurrencyContext.Provider>;
}

export function useCurrency() {
  const value = useContext(CurrencyContext);
  if (!value) throw new Error("useCurrency must be used inside CurrencyProvider");
  return value;
}
