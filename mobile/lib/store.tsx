import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import * as api from "./api";
import type { WriteResult } from "./api";
import { loggedAmount, placementsFromScenario } from "./books";
import { clearCachedBooks, clearCachedBooksForEmail, readCachedBooks, writeCachedBooks } from "./cache";
import { useSession } from "./session";
import type {
  Books,
  CommitmentInput,
  CreditCardEventInput,
  CreditCardInput,
  LiabilityEventInput,
  LiabilityInput,
  LineCategoryInput,
  LineInput,
  Me,
  PositionInput,
  RetirementInput,
  SavingsInput,
  WealthEventInput,
  ScenarioInput,
  ScenarioPlacement,
  SharingMember,
  SharingState,
  SpendInput,
  SubscriptionInput,
  SubscriptionPaymentInput,
} from "./types";

type Store = Books & {
  ready: boolean;
  error: string | null;
  me: Me | null;
  sharing: SharingState | null;
  sharingLoaded: boolean;
  reload: () => Promise<void>;
  refreshSharing: () => Promise<void>;
  addSharingMember: (email: string) => Promise<SharingMember>;
  removeSharingMember: (userId: string) => Promise<void>;
  leaveSharedBook: () => Promise<void>;
  savePosition: (input: PositionInput, id?: string) => Promise<void>;
  deletePosition: (id: string) => Promise<void>;
  createPositionEvent: (id: string, input: WealthEventInput) => Promise<void>;
  saveSavings: (input: SavingsInput, id?: string) => Promise<void>;
  deleteSavings: (id: string) => Promise<void>;
  createSavingsEvent: (id: string, input: WealthEventInput) => Promise<void>;
  saveRetirement: (input: RetirementInput, id?: string) => Promise<void>;
  deleteRetirement: (id: string) => Promise<void>;
  saveLiability: (input: LiabilityInput, id?: string) => Promise<void>;
  deleteLiability: (id: string) => Promise<void>;
  createLiabilityEvent: (liabilityId: string, input: LiabilityEventInput) => Promise<void>;
  deleteLiabilityEvent: (liabilityId: string, eventId: string) => Promise<void>;
  saveCommitment: (input: CommitmentInput, id?: string) => Promise<void>;
  deleteCommitment: (id: string) => Promise<void>;
  saveCategory: (input: LineCategoryInput, id?: string) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  saveLine: (input: LineInput, id?: string) => Promise<void>;
  deleteLine: (id: string) => Promise<void>;
  resetBook: () => Promise<unknown>;
  setOverride: (month: string, lineId: string, amount: number) => Promise<void>;
  clearOverride: (month: string, lineId: string) => Promise<void>;
  setPaid: (month: string, lineId: string, amount: number) => Promise<void>;
  clearPaid: (month: string, lineId: string) => Promise<void>;
  useLoggedAsPaid: (month: string, lineId: string) => Promise<void>;
  /** @deprecated use setPaid */
  setActual: (month: string, lineId: string, amount: number) => Promise<void>;
  /** @deprecated use clearPaid */
  clearActual: (month: string, lineId: string) => Promise<void>;
  /** @deprecated use useLoggedAsPaid */
  useLoggedAsActual: (month: string, lineId: string) => Promise<void>;
  saveCreditCard: (input: CreditCardInput, id?: string) => Promise<void>;
  deleteCreditCard: (id: string) => Promise<void>;
  createCardEvent: (cardId: string, input: CreditCardEventInput) => Promise<void>;
  deleteCardEvent: (cardId: string, eventId: string) => Promise<void>;
  saveSubscription: (input: SubscriptionInput, id?: string) => Promise<void>;
  deleteSubscription: (id: string) => Promise<void>;
  markSubscriptionPaid: (id: string, input?: SubscriptionPaymentInput) => Promise<void>;
  deleteSubscriptionPayment: (subscriptionId: string, paymentId: string) => Promise<void>;
  saveScenario: (input: ScenarioInput, id?: string) => Promise<string>;
  deleteScenario: (id: string) => Promise<void>;
  pinScenario: (id: string) => Promise<void>;
  setScenarioPlacement: (scenarioId: string, commitmentId: string, month: string, on: boolean) => Promise<void>;
  clearScenarioPlacements: (scenarioId: string, commitmentId?: string) => Promise<void>;
  replaceScenarioPlacements: (scenarioId: string, commitmentId: string, months: string[]) => Promise<void>;
  saveSpend: (input: SpendInput, id?: string) => Promise<void>;
  deleteSpend: (id: string) => Promise<void>;
  deleteMe: () => Promise<void>;
  placements: Record<string, string[]>;
  pinnedScenarioId: string | null;
};

const empty: Books = {
  positions: [],
  savings: [],
  wealthEvents: [],
  wealthTimeline: { months: [], years: [] },
  retirement: [],
  liabilities: [],
  liabilityEvents: [],
  commitments: [],
  categories: [],
  lines: [],
  overrides: [],
  paid: [],
  actuals: [],
  creditCards: [],
  creditCardEvents: [],
  subscriptions: [],
  subscriptionPayments: [],
  scenarios: [],
  scenarioPlacements: [],
  spends: [],
};

function withPaid(books: Books, row: { month: string; lineId: string; amount: number; createdAt: string; updatedAt: string }): Books {
  const paid = upsertMonth(books.paid?.length ? books.paid : books.actuals, row);
  return { ...books, paid, actuals: paid };
}

function withoutPaid(books: Books, month: string, lineId: string): Books {
  const paid = dropMonth(books.paid?.length ? books.paid : books.actuals, month, lineId);
  return { ...books, paid, actuals: paid };
}

const StoreContext = createContext<Store | null>(null);

function withRow<T extends { id: string }>(rows: T[], row: T) {
  if (!row.id) return rows;
  const index = rows.findIndex((item) => item.id === row.id);
  if (index === -1) return [...rows, row];
  const next = rows.slice();
  next[index] = row;
  return next;
}

function withoutId<T extends { id: string }>(rows: T[], id: string) {
  return rows.filter((item) => item.id !== id);
}

function upsertMonth<T extends { month: string; lineId: string }>(rows: T[], row: T) {
  return [...rows.filter((item) => !(item.month === row.month && item.lineId === row.lineId)), row];
}

function dropMonth<T extends { month: string; lineId: string }>(rows: T[], month: string, lineId: string) {
  return rows.filter((item) => !(item.month === month && item.lineId === lineId));
}

function message(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const session = useSession();
  const initialBook = session.book ?? null;
  const initialCached = useRef<Books | null | undefined>(undefined);
  if (initialCached.current === undefined) {
    initialCached.current = initialBook?.ownerId
      ? readCachedBooks({ email: session.email, ownerId: initialBook.ownerId })
      : null;
  }
  const [books, setBooks] = useState<Books>(() => initialCached.current ?? empty);
  const [ready, setReady] = useState(() => initialCached.current !== null);
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null>(() =>
    session.email && initialBook
      ? {
          id: initialBook.role === "owner" ? initialBook.ownerId : "",
          email: session.email,
          book: initialBook,
        }
      : null,
  );
  const [sharing, setSharing] = useState<SharingState | null>(null);
  const [sharingLoaded, setSharingLoaded] = useState(false);
  const booksRef = useRef(books);
  booksRef.current = books;
  const ownerIdRef = useRef<string | null>(initialBook?.ownerId ?? null);
  const hasHydratedRef = useRef(initialCached.current !== null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  function adopt(next: Books, nextOwnerId = ownerIdRef.current) {
    if (!mountedRef.current) return;
    booksRef.current = next;
    hasHydratedRef.current = true;
    setBooks(next);
    setReady(true);
    setError(null);
    if (nextOwnerId) {
      writeCachedBooks({ email: session.email, ownerId: nextOwnerId }, next);
    }
  }

  function update(recipe: (current: Books) => Books) {
    adopt(recipe(booksRef.current));
  }

  async function refreshSharing() {
    try {
      const next = await api.getSharing();
      if (!mountedRef.current) return;
      setSharing(next);
      setSharingLoaded(true);
    } catch (cause) {
      if (!mountedRef.current) return;
      if (cause instanceof api.ApiError && cause.status === 401) throw cause;
      setSharingLoaded(true);
    }
  }

  async function reload() {
    const previousOwnerId = ownerIdRef.current;
    const [nextMe, initialBooks] = await Promise.all([api.getMe(), api.getBooks()]);
    if (!mountedRef.current) return;
    const nextOwnerId = nextMe.book.ownerId || nextMe.id;
    let nextBooks = initialBooks;

    if (previousOwnerId && nextOwnerId && previousOwnerId !== nextOwnerId) {
      clearCachedBooks({ email: session.email, ownerId: previousOwnerId });
      nextBooks = await api.getBooks();
      if (!mountedRef.current) return;
    }

    ownerIdRef.current = nextOwnerId || null;
    setMe(nextMe);
    session.updateBook(nextMe.book);
    adopt(nextBooks, nextOwnerId || null);

    void refreshSharing().catch(() => undefined);
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await reload();
      } catch (cause) {
        if (!active) return;
        if (cause instanceof api.ApiError && cause.status === 401) return;
        if (!hasHydratedRef.current) {
          setError(message(cause, "Could not load your books."));
          setReady(true);
        }
      }
    })();
    return () => {
      active = false;
    };
    // Reload identity is stable enough: it only uses setters and the API.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function takeWrite<T>(result: WriteResult<T>, apply: (row: T) => void, onEmpty?: () => void) {
    if (result.kind === "book") {
      adopt(result.book);
      return;
    }
    if (result.kind === "row") {
      apply(result.row);
      return;
    }
    if (onEmpty) {
      onEmpty();
      return;
    }
    throw new Error("The API did not return the saved row.");
  }

  function finishDelete(result: WriteResult<unknown>, local: () => void) {
    if (result.kind === "book") adopt(result.book);
    else local();
  }

  async function savePosition(input: PositionInput, id?: string) {
    if (!id) {
      takeWrite(await api.createPosition(input), (row) => update((current) => ({ ...current, positions: withRow(current.positions, row) })));
      await reload().catch(() => undefined);
      return;
    }
    const existing = booksRef.current.positions.find((item) => item.id === id);
    takeWrite(
      await api.updatePosition(id, input),
      (row) => update((current) => ({ ...current, positions: withRow(current.positions, row) })),
      () => {
        if (existing) update((current) => ({ ...current, positions: withRow(current.positions, { ...existing, ...input, status: existing.status }) }));
      },
    );
    await reload().catch(() => undefined);
  }

  async function deletePosition(id: string) {
    finishDelete(await api.deletePosition(id), () =>
      update((current) => ({ ...current, positions: withoutId(current.positions, id) })),
    );
    await reload().catch(() => undefined);
  }

  async function createPositionEvent(id: string, input: WealthEventInput) {
    await api.createPositionEvent(id, input);
    await reload();
  }

  async function saveSavings(input: SavingsInput, id?: string) {
    if (!id) {
      takeWrite(await api.createSavings(input), (row) => update((current) => ({ ...current, savings: withRow(current.savings, row) })));
    } else {
      const existing = booksRef.current.savings.find((item) => item.id === id);
      takeWrite(
        await api.updateSavings(id, input),
        (row) => update((current) => ({ ...current, savings: withRow(current.savings, row) })),
        () => {
          if (existing) update((current) => ({ ...current, savings: withRow(current.savings, { ...existing, ...input, status: existing.status, renewedFromId: existing.renewedFromId, closedOn: existing.closedOn }) }));
        },
      );
    }
    await reload().catch(() => undefined);
  }

  async function deleteSavings(id: string) {
    finishDelete(await api.deleteSavings(id), () =>
      update((current) => ({ ...current, savings: withoutId(current.savings, id) })),
    );
    await reload().catch(() => undefined);
  }

  async function createSavingsEvent(id: string, input: WealthEventInput) {
    await api.createSavingsEvent(id, input);
    await reload();
  }

  async function saveRetirement(input: RetirementInput, id?: string) {
    if (!id) {
      takeWrite(await api.createRetirement(input), (row) =>
        update((current) => ({ ...current, retirement: withRow(current.retirement, row) })),
      );
      await reload().catch(() => undefined);
      return;
    }
    const existing = booksRef.current.retirement.find((item) => item.id === id);
    takeWrite(
      await api.updateRetirement(id, input),
      (row) => update((current) => ({ ...current, retirement: withRow(current.retirement, row) })),
      () => {
        if (existing) update((current) => ({ ...current, retirement: withRow(current.retirement, { ...existing, ...input }) }));
      },
    );
    await reload().catch(() => undefined);
  }

  async function deleteRetirement(id: string) {
    finishDelete(await api.deleteRetirement(id), () =>
      update((current) => ({ ...current, retirement: withoutId(current.retirement, id) })),
    );
  }

  async function saveLiability(input: LiabilityInput, id?: string) {
    if (!id) {
      takeWrite(await api.createLiability(input), (row) =>
        update((current) => ({ ...current, liabilities: withRow(current.liabilities, row) })),
      );
      return;
    }
    const existing = booksRef.current.liabilities.find((item) => item.id === id);
    takeWrite(
      await api.updateLiability(id, input),
      (row) => update((current) => ({ ...current, liabilities: withRow(current.liabilities, row) })),
      () => {
        if (existing) update((current) => ({ ...current, liabilities: withRow(current.liabilities, { ...existing, ...input }) }));
      },
    );
  }

  async function deleteLiability(id: string) {
    finishDelete(await api.deleteLiability(id), () =>
      update((current) => ({
        ...current,
        liabilities: withoutId(current.liabilities, id),
        liabilityEvents: current.liabilityEvents.filter((event) => event.liabilityId !== id),
      })),
    );
  }

  async function createLiabilityEvent(liabilityId: string, input: LiabilityEventInput) {
    const result = await api.createLiabilityEvent(liabilityId, input);
    if (result.kind === "book") {
      adopt(result.book);
      return;
    }
    update((current) => ({
      ...current,
      liabilities: withRow(current.liabilities, result.liability),
      liabilityEvents: withRow(current.liabilityEvents, result.event),
    }));
  }

  async function deleteLiabilityEvent(liabilityId: string, eventId: string) {
    const result = await api.deleteLiabilityEvent(liabilityId, eventId);
    if (result.kind === "book") {
      adopt(result.book);
      return;
    }
    if (result.kind === "liability") {
      update((current) => ({
        ...current,
        liabilities: withRow(current.liabilities, result.liability),
        liabilityEvents: withoutId(current.liabilityEvents, eventId),
      }));
      return;
    }
    await reload();
  }

  async function saveCommitment(input: CommitmentInput, id?: string) {
    if (!id) {
      takeWrite(await api.createCommitment(input), (row) =>
        update((current) => ({ ...current, commitments: withRow(current.commitments, row) })),
      );
      return;
    }
    const existing = booksRef.current.commitments.find((item) => item.id === id);
    takeWrite(
      await api.updateCommitment(id, input),
      (row) => update((current) => ({ ...current, commitments: withRow(current.commitments, row) })),
      () => {
        if (existing) update((current) => ({ ...current, commitments: withRow(current.commitments, { ...existing, ...input }) }));
      },
    );
  }

  async function deleteCommitment(id: string) {
    finishDelete(await api.deleteCommitment(id), () =>
      update((current) => ({
        ...current,
        commitments: withoutId(current.commitments, id),
        scenarioPlacements: current.scenarioPlacements.filter((row) => row.commitmentId !== id),
      })),
    );
  }

  async function saveCategory(input: LineCategoryInput, id?: string) {
    if (!id) {
      takeWrite(await api.createCategory(input), (row) =>
        update((current) => ({ ...current, categories: withRow(current.categories ?? [], row) })),
      );
      return;
    }
    const existing = (booksRef.current.categories ?? []).find((item) => item.id === id);
    takeWrite(
      await api.updateCategory(id, input),
      (row) => update((current) => ({ ...current, categories: withRow(current.categories ?? [], row) })),
      () => {
        if (existing) {
          update((current) => ({
            ...current,
            categories: withRow(current.categories ?? [], {
              ...existing,
              label: input.label,
              kind: input.kind,
              sort: input.sort ?? existing.sort,
            }),
          }));
        }
      },
    );
  }

  async function deleteCategory(id: string) {
    const result = await api.deleteCategory(id);
    if (result.kind === "book") {
      adopt(result.book);
      return;
    }
    await reload();
  }

  async function resetBook() {
    const result = await api.resetBook();
    adopt(result.book);
    return result.backup;
  }

  async function saveLine(input: LineInput, id?: string) {
    if (!id) {
      takeWrite(await api.createLine(input), (row) => update((current) => ({ ...current, lines: withRow(current.lines, row) })));
      return;
    }
    const existing = booksRef.current.lines.find((item) => item.id === id);
    const amountChanged = existing !== undefined && Math.abs(existing.amount - input.amount) > 0.00001;
    const result = await api.updateLine(id, input);
    if (result.kind === "book") {
      adopt(result.book);
      return;
    }
    // The server freezes past plan amounts when the baseline changes. Reload to pick those overrides up.
    if (amountChanged) {
      await reload();
      return;
    }
    takeWrite(
      result,
      (row) => update((current) => ({ ...current, lines: withRow(current.lines, row) })),
      () => {
        if (existing) update((current) => ({ ...current, lines: withRow(current.lines, { ...existing, ...input }) }));
      },
    );
  }

  async function deleteLine(id: string) {
    const result = await api.deleteLine(id);
    if (result.kind === "book") {
      adopt(result.book);
      return;
    }
    await reload();
  }

  async function setOverride(month: string, lineId: string, amount: number) {
    const result = await api.setOverride(month, lineId, amount);
    takeWrite(
      result,
      (row) => update((current) => ({ ...current, overrides: upsertMonth(current.overrides, row) })),
      () =>
        update((current) => ({
          ...current,
          overrides: upsertMonth(current.overrides, { month, lineId, amount, createdAt: "", updatedAt: "" }),
        })),
    );
  }

  async function clearOverride(month: string, lineId: string) {
    const result = await api.clearOverride(month, lineId);
    if (result.kind === "book") {
      adopt(result.book);
      return;
    }
    update((current) => ({ ...current, overrides: dropMonth(current.overrides, month, lineId) }));
  }

  async function setPaid(month: string, lineId: string, amount: number) {
    const result = await api.setPaid(month, lineId, amount);
    takeWrite(
      result,
      (row) => update((current) => withPaid(current, row)),
      () =>
        update((current) =>
          withPaid(current, { month, lineId, amount, createdAt: "", updatedAt: "" }),
        ),
    );
  }

  async function clearPaid(month: string, lineId: string) {
    const result = await api.clearPaid(month, lineId);
    if (result.kind === "book") {
      adopt(result.book);
      return;
    }
    update((current) => withoutPaid(current, month, lineId));
  }

  async function useLoggedAsPaid(month: string, lineId: string) {
    const amount = loggedAmount(booksRef.current.spends, month, lineId);
    update((current) => withPaid(current, { month, lineId, amount, createdAt: "", updatedAt: "" }));
    try {
      const result = await api.useLoggedAsPaid(lineId, month);
      if (result.kind === "book") {
        adopt(result.book);
        return;
      }
      if (result.kind === "row" && result.row.lineId && result.row.month) {
        update((current) => withPaid(current, result.row));
        return;
      }
      await reload();
    } catch (cause) {
      await reload().catch(() => undefined);
      throw cause;
    }
  }

  async function setActual(month: string, lineId: string, amount: number) {
    return setPaid(month, lineId, amount);
  }

  async function clearActual(month: string, lineId: string) {
    return clearPaid(month, lineId);
  }

  async function useLoggedAsActual(month: string, lineId: string) {
    return useLoggedAsPaid(month, lineId);
  }

  async function saveCreditCard(input: CreditCardInput, id?: string) {
    if (!id) {
      takeWrite(await api.createCard(input), (row) =>
        update((current) => ({ ...current, creditCards: withRow(current.creditCards, row) })),
      );
      return;
    }
    const existing = booksRef.current.creditCards.find((item) => item.id === id);
    takeWrite(
      await api.updateCard(id, input),
      (row) => update((current) => ({ ...current, creditCards: withRow(current.creditCards, row) })),
      () => {
        if (existing) update((current) => ({ ...current, creditCards: withRow(current.creditCards, { ...existing, ...input }) }));
      },
    );
  }

  async function deleteCreditCard(id: string) {
    finishDelete(await api.deleteCard(id), () =>
      update((current) => ({
        ...current,
        creditCards: withoutId(current.creditCards, id),
        creditCardEvents: current.creditCardEvents.filter((item) => item.creditCardId !== id),
      })),
    );
  }

  async function createCardEvent(cardId: string, input: CreditCardEventInput) {
    const result = await api.createCardEvent(cardId, input);
    if (result.kind === "book") {
      adopt(result.book);
      return;
    }
    update((current) => ({
      ...current,
      creditCards: withRow(current.creditCards, result.card),
      creditCardEvents: withRow(current.creditCardEvents, result.event),
    }));
  }

  async function deleteCardEvent(cardId: string, eventId: string) {
    const result = await api.deleteCardEvent(cardId, eventId);
    if (result.kind === "book") {
      adopt(result.book);
      return;
    }
    if (result.kind === "card") {
      update((current) => ({
        ...current,
        creditCards: withRow(current.creditCards, result.card),
        creditCardEvents: withoutId(current.creditCardEvents, eventId),
      }));
      return;
    }
    update((current) => ({
      ...current,
      creditCardEvents: withoutId(current.creditCardEvents, eventId),
    }));
  }

  async function saveSubscription(input: SubscriptionInput, id?: string) {
    if (!id) {
      takeWrite(await api.createSubscription(input), (row) =>
        update((current) => ({ ...current, subscriptions: withRow(current.subscriptions, row) })),
      );
      return;
    }
    const existing = booksRef.current.subscriptions.find((item) => item.id === id);
    takeWrite(
      await api.updateSubscription(id, input),
      (row) => update((current) => ({ ...current, subscriptions: withRow(current.subscriptions, row) })),
      () => {
        if (existing) {
          update((current) => ({
            ...current,
            subscriptions: withRow(current.subscriptions, { ...existing, ...input }),
          }));
        }
      },
    );
  }

  async function deleteSubscription(id: string) {
    finishDelete(await api.deleteSubscription(id), () =>
      update((current) => ({
        ...current,
        subscriptions: withoutId(current.subscriptions, id),
        subscriptionPayments: current.subscriptionPayments.filter((item) => item.subscriptionId !== id),
      })),
    );
  }

  async function markSubscriptionPaid(id: string, input: SubscriptionPaymentInput = {}) {
    const result = await api.markSubscriptionPaid(id, input);
    if (result.kind === "book") {
      adopt(result.book);
      return;
    }
    update((current) => ({
      ...current,
      subscriptions: withRow(current.subscriptions, result.subscription),
      subscriptionPayments: withRow(current.subscriptionPayments, result.payment),
    }));
  }

  async function deleteSubscriptionPayment(subscriptionId: string, paymentId: string) {
    const result = await api.deleteSubscriptionPayment(subscriptionId, paymentId);
    if (result.kind === "book") {
      adopt(result.book);
      return;
    }
    if (result.kind === "subscription") {
      update((current) => ({
        ...current,
        subscriptions: withRow(current.subscriptions, result.subscription),
        subscriptionPayments: withoutId(current.subscriptionPayments, paymentId),
      }));
      return;
    }
    update((current) => ({
      ...current,
      subscriptionPayments: withoutId(current.subscriptionPayments, paymentId),
    }));
  }

  async function saveScenario(input: ScenarioInput, id?: string) {
    if (!id) {
      const result = await api.createScenario(input);
      if (result.kind === "book") {
        adopt(result.book);
        const created = result.book.scenarios.find((item) => item.name === input.name);
        if (!created) throw new Error("The API did not return the created scenario.");
        return created.id;
      }
      if (result.kind === "row" && result.row.id) {
        update((current) => ({ ...current, scenarios: withRow(current.scenarios, result.row) }));
        return result.row.id;
      }
      throw new Error("The API did not return the created scenario.");
    }
    const existing = booksRef.current.scenarios.find((item) => item.id === id);
    const result = await api.updateScenario(id, input);
    takeWrite(
      result,
      (row) => update((current) => ({ ...current, scenarios: withRow(current.scenarios, row) })),
      () => {
        if (existing) update((current) => ({ ...current, scenarios: withRow(current.scenarios, { ...existing, ...input }) }));
      },
    );
    return id;
  }

  async function deleteScenario(id: string) {
    finishDelete(await api.deleteScenario(id), () =>
      update((current) => ({
        ...current,
        scenarios: withoutId(current.scenarios, id),
        scenarioPlacements: current.scenarioPlacements.filter((row) => row.scenarioId !== id),
      })),
    );
  }

  async function pinScenario(id: string) {
    const result = await api.pinScenario(id);
    if (result.kind === "book") {
      adopt(result.book);
      return;
    }
    update((current) => ({
      ...current,
      scenarios: current.scenarios.map((scenario) => ({ ...scenario, pinned: scenario.id === id })),
    }));
  }

  async function writePlacements(scenarioId: string, next: ScenarioPlacement[]) {
    const wire = next.map((row) => ({ commitmentId: row.commitmentId, month: row.month }));
    const result = await api.replacePlacements(scenarioId, wire);
    if (result.kind === "book") {
      adopt(result.book);
      return;
    }
    const saved = result.kind === "row" ? result.row : next;
    update((current) => ({
      ...current,
      scenarioPlacements: [
        ...current.scenarioPlacements.filter((row) => row.scenarioId !== scenarioId),
        ...saved,
      ],
    }));
  }

  async function setScenarioPlacement(scenarioId: string, commitmentId: string, month: string, on: boolean) {
    const current = booksRef.current.scenarioPlacements.filter((row) => row.scenarioId === scenarioId);
    const exists = current.some((row) => row.commitmentId === commitmentId && row.month === month);
    const next = on
      ? exists
        ? current
        : [...current, { scenarioId, commitmentId, month }]
      : current.filter((row) => !(row.commitmentId === commitmentId && row.month === month));
    await writePlacements(scenarioId, next);
  }

  async function clearScenarioPlacements(scenarioId: string, commitmentId?: string) {
    const current = booksRef.current.scenarioPlacements.filter((row) => row.scenarioId === scenarioId);
    const next = commitmentId === undefined ? [] : current.filter((row) => row.commitmentId !== commitmentId);
    await writePlacements(scenarioId, next);
  }

  async function replaceScenarioPlacements(scenarioId: string, commitmentId: string, months: string[]) {
    const current = booksRef.current.scenarioPlacements.filter((row) => row.scenarioId === scenarioId);
    const next = [
      ...current.filter((row) => row.commitmentId !== commitmentId),
      ...months.map((month) => ({ scenarioId, commitmentId, month })),
    ];
    await writePlacements(scenarioId, next);
  }

  async function saveSpend(input: SpendInput, id?: string) {
    if (!id) {
      takeWrite(await api.createSpend(input), (row) => update((current) => ({ ...current, spends: withRow(current.spends, row) })));
      return;
    }
    const existing = booksRef.current.spends.find((item) => item.id === id);
    takeWrite(
      await api.updateSpend(id, input),
      (row) => update((current) => ({ ...current, spends: withRow(current.spends, row) })),
      () => {
        if (existing) update((current) => ({ ...current, spends: withRow(current.spends, { ...existing, ...input }) }));
      },
    );
  }

  async function deleteSpend(id: string) {
    finishDelete(await api.deleteSpend(id), () =>
      update((current) => ({ ...current, spends: withoutId(current.spends, id) })),
    );
  }

  async function addSharingMember(email: string) {
    const member = await api.addSharingMember(email);
    setSharing((current) => {
      const existing = current?.members ?? [];
      const filtered = existing.filter((item) => item.userId !== member.userId);
      return {
        members: [...filtered, member],
        sharedBook: current?.sharedBook ?? null,
      };
    });
    setSharingLoaded(true);
    return member;
  }

  async function removeSharingMember(userId: string) {
    await api.removeSharingMember(userId);
    if (ownerIdRef.current) {
      clearCachedBooks({ email: session.email, ownerId: ownerIdRef.current });
    }
    setSharing((current) =>
      current
        ? { ...current, members: current.members.filter((item) => item.userId !== userId) }
        : { members: [], sharedBook: null },
    );
  }

  async function leaveSharedBook() {
    const previousOwnerId = ownerIdRef.current;
    await api.leaveSharedBook();
    if (previousOwnerId) {
      clearCachedBooks({ email: session.email, ownerId: previousOwnerId });
    }
    clearCachedBooksForEmail(session.email);
    ownerIdRef.current = null;
    booksRef.current = empty;
    hasHydratedRef.current = false;
    setBooks(empty);
    setSharing(null);
    setSharingLoaded(false);
    setReady(false);
    session.updateBook(null);
    try {
      await reload();
    } catch (cause) {
      if (cause instanceof api.ApiError && cause.status === 401) return;
      setError(message(cause, "Could not load your books."));
      setReady(true);
    }
  }

  async function deleteMe() {
    await api.deleteMe();
    clearCachedBooksForEmail(session.email);
    ownerIdRef.current = null;
    booksRef.current = empty;
    hasHydratedRef.current = false;
    setBooks(empty);
    setSharing(null);
    setMe(null);
  }

  const pinnedScenarioId = books.scenarios.find((item) => item.pinned)?.id ?? books.scenarios[0]?.id ?? null;
  const placements = placementsFromScenario(pinnedScenarioId, books.scenarioPlacements);

  const value: Store = {
    ...books,
    ready,
    error,
    me,
    sharing,
    sharingLoaded,
    reload,
    refreshSharing,
    addSharingMember,
    removeSharingMember,
    leaveSharedBook,
    placements,
    pinnedScenarioId,
    savePosition,
    deletePosition,
    createPositionEvent,
    saveSavings,
    deleteSavings,
    createSavingsEvent,
    saveRetirement,
    deleteRetirement,
    saveLiability,
    deleteLiability,
    createLiabilityEvent,
    deleteLiabilityEvent,
    saveCommitment,
    deleteCommitment,
    saveCategory,
    deleteCategory,
    resetBook,
    saveLine,
    deleteLine,
    setOverride,
    clearOverride,
    setPaid,
    clearPaid,
    useLoggedAsPaid,
    setActual,
    clearActual,
    useLoggedAsActual,
    saveCreditCard,
    deleteCreditCard,
    createCardEvent,
    deleteCardEvent,
    saveSubscription,
    deleteSubscription,
    markSubscriptionPaid,
    deleteSubscriptionPayment,
    saveScenario,
    deleteScenario,
    pinScenario,
    setScenarioPlacement,
    clearScenarioPlacements,
    replaceScenarioPlacements,
    saveSpend,
    deleteSpend,
    deleteMe,
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useStore must be used inside StoreProvider");
  return store;
}
