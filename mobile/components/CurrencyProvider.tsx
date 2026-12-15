import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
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

  useEffect(() => {
    let live = true;
    void readCurrency(email).then((next) => {
      if (live) setCode(next);
    });
    return () => {
      live = false;
    };
  }, [email]);

  const setCurrency = useCallback(
    (next: CurrencyCode) => {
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
