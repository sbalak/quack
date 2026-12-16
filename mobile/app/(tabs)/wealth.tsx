import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Editor, type Field } from "../../components/Editor";
import { SavingsDetail } from "../../components/SavingsDetail";
import { AddButton, Card, EmptyState, RowButton, Screen, Section } from "../../components/ui";
import { colors, fonts } from "../../components/theme";
import { currentDay } from "../../lib/history";
import { formatInr, formatSignedInr, parseMoney } from "../../lib/money";
import { formatMonth } from "../../lib/months";
import { useStore } from "../../lib/store";
import type {
  Position,
  PositionKind,
  RetirementAccount,
  SavingsAccount,
  SavingsKind,
  WealthEvent,
  WealthEventType,
  WealthLine,
  WealthPoint,
} from "../../lib/types";
import { POSITION_LABEL, SAVINGS_LABEL, WEALTH_EVENT_LABEL } from "../../lib/types";

const positionFields: Field[] = [
  { key: "name", label: "Name", kind: "text" },
  {
    key: "kind",
    label: "Type",
    kind: "select",
    options: [
      { label: "Mutual fund", value: "mutual_fund" },
      { label: "Stock", value: "stock" },
      { label: "Gold", value: "gold" },
      { label: "Property", value: "property" },
    ],
  },
  { key: "invested", label: "Invested / cost", kind: "money" },
  { key: "current", label: "Current value", kind: "money" },
  {
    key: "sip",
    label: "Monthly SIP",
    kind: "money",
    hint: "For funds. Property can leave this at 0. Cash leaving surplus is the Month SIP commitment.",
  },
];

const retirementFields: Field[] = [
  { key: "name", label: "Scheme", kind: "text" },
  { key: "balance", label: "Balance from the salary slip", kind: "money" },
];

const yesNo = [
  { label: "No", value: "no" },
  { label: "Yes", value: "yes" },
];

function savingsFields(kind: string): Field[] {
  const common: Field[] = [
    { key: "name", label: "Name", kind: "text", hint: "A label you will recognise, such as SBI tax saver 2026." },
    {
      key: "kind",
      label: "Type",
      kind: "select",
      options: [
        { label: "Fixed deposit (FD)", value: "fd" },
        { label: "Recurring deposit (RD)", value: "rd" },
        { label: "Recurring savings", value: "recurring" },
      ],
    },
    { key: "institution", label: "Bank", kind: "text" },
    { key: "branch", label: "Branch", kind: "text" },
    { key: "ifsc", label: "IFSC", kind: "text", hint: "11 characters, such as HDFC0001234." },
    { key: "accountRef", label: "Receipt or account number", kind: "text" },
    { key: "holderName", label: "Account holder", kind: "text" },
    { key: "nominee", label: "Nominee", kind: "text" },
    { key: "startDate", label: "Start date", kind: "day" },
    { key: "rate", label: "Interest rate % per year", kind: "text", hint: "Nominal annual rate from the deposit advice." },
    {
      key: "compounding",
      label: "Compounding",
      kind: "select",
      options: [
        { label: "Quarterly", value: "quarterly" },
        { label: "Monthly", value: "monthly" },
        { label: "Half-yearly", value: "half_yearly" },
        { label: "Yearly", value: "yearly" },
        { label: "Simple", value: "simple" },
      ],
    },
    {
      key: "payout",
      label: "Interest payout",
      kind: "select",
      options: [
        { label: "Cumulative", value: "cumulative" },
        { label: "Monthly", value: "monthly" },
        { label: "Quarterly", value: "quarterly" },
        { label: "Half-yearly", value: "half_yearly" },
        { label: "On maturity", value: "on_maturity" },
      ],
    },
  ];
  const deposit: Field[] =
    kind === "fd"
      ? [
          { key: "principal", label: "Principal", kind: "money" },
          { key: "tenureMonths", label: "Tenure in months", kind: "text", hint: "A 1-year FD is 12. A 5-year tax saver is 60." },
        ]
      : [
          { key: "installment", label: kind === "rd" ? "Monthly installment" : "Monthly savings", kind: "money" },
          { key: "installmentDay", label: "Debit day of month", kind: "text" },
          { key: "deposited", label: "Already deposited", kind: "money", hint: "What you have paid in so far, before interest." },
          ...(kind === "rd" ? [{ key: "tenureMonths", label: "Tenure in months", kind: "text" } satisfies Field] : [{ key: "tenureMonths", label: "Tenure in months", kind: "text", hint: "Optional for recurring savings." } satisfies Field]),
        ];
  const tail: Field[] = [
    { key: "maturityDate", label: "Maturity date", kind: "day" },
    { key: "maturityAmount", label: "Expected maturity amount", kind: "money", hint: "Leave 0 and Quack estimates it from the rate, tenure, and compounding." },
    { key: "current", label: "Value counted in wealth today", kind: "money" },
    { key: "taxSaver", label: "Tax-saver deposit (80C)", kind: "select", options: yesNo },
    { key: "seniorCitizen", label: "Senior citizen rate", kind: "select", options: yesNo },
    {
      key: "autoRenew",
      label: "Bank auto-renew instruction",
      kind: "select",
      options: [
        { label: "Do not renew", value: "none" },
        { label: "Renew principal", value: "principal" },
        { label: "Renew principal and interest", value: "principal_interest" },
      ],
    },
    { key: "note", label: "Note", kind: "text" },
  ];
  return [...common, ...deposit, ...tail];
}

function savingsInitial(kind: SavingsKind, account?: SavingsAccount): Record<string, string> {
  const today = currentDay();
  if (!account) {
    return {
      name: "",
      kind,
      institution: "",
      branch: "",
      ifsc: "",
      accountRef: "",
      holderName: "",
      nominee: "",
      startDate: today,
      rate: "",
      compounding: "quarterly",
      payout: "cumulative",
      principal: "0",
      installment: "0",
      installmentDay: "1",
      deposited: "0",
      tenureMonths: kind === "recurring" ? "" : "12",
      maturityDate: today,
      maturityAmount: "0",
      current: "0",
      taxSaver: "no",
      seniorCitizen: "no",
      autoRenew: "none",
      note: "",
    };
  }
  return {
    name: account.name,
    kind: account.kind,
    institution: account.institution,
    branch: account.branch,
    ifsc: account.ifsc,
    accountRef: account.accountRef,
    holderName: account.holderName,
    nominee: account.nominee,
    startDate: account.startDate || today,
    rate: account.rate == null ? "" : String(account.rate),
    compounding: account.compounding,
    payout: account.payout,
    principal: String(account.principal),
    installment: String(account.installment),
    installmentDay: account.installmentDay == null ? "" : String(account.installmentDay),
    deposited: String(account.deposited),
    tenureMonths: account.tenureMonths == null ? "" : String(account.tenureMonths),
    maturityDate: account.maturityDate || today,
    maturityAmount: account.maturityAmount == null ? "0" : String(account.maturityAmount),
    current: String(account.current),
    taxSaver: account.taxSaver ? "yes" : "no",
    seniorCitizen: account.seniorCitizen ? "yes" : "no",
    autoRenew: account.autoRenew,
    note: account.note,
  };
}

function optionalCount(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Math.round(Number(trimmed));
  return Number.isFinite(parsed) ? parsed : null;
}

function optionalRate(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function savingsDetail(item: SavingsAccount) {
  const bits = [SAVINGS_LABEL[item.kind]];
  if (item.institution) bits.push(item.institution);
  if (item.rate != null) bits.push(`${item.rate}%`);
  if (item.status === "active" && item.maturityDate) bits.push(`matures ${item.maturityDate}`);
  if (item.status !== "active") bits.push(item.status === "renewed" ? "Moved to a new deposit" : item.status === "withdrawn" ? "Withdrawn" : item.status);
  return bits.join(" · ");
}

function changedLines(point: WealthPoint, previous?: WealthPoint) {
  return point.lines.filter((line) => {
    const before = previous?.lines.find((item) => item.entityType === line.entityType && item.entityId === line.entityId);
    if (!before) return line.amount !== 0;
    if (line.amount === 0 && before.amount === 0) return false;
    return true;
  });
}

function lineChange(line: WealthLine, previous?: WealthPoint) {
  const before = previous?.lines.find((item) => item.entityType === line.entityType && item.entityId === line.entityId);
  if (!before) return "New";
  if (before.amount === line.amount) return "";
  return `${formatInr(before.amount)} → ${formatInr(line.amount)}`;
}

function WealthHistory({ years, months }: { years: WealthPoint[]; months: WealthPoint[] }) {
  const [openPeriod, setOpenPeriod] = useState<string | null>(null);
  const [year, setYear] = useState(years[years.length - 1]?.period ?? "");
  const selectedYear = years.some((item) => item.period === year) ? year : years[years.length - 1]?.period ?? "";
  const yearMonths = months.filter((item) => item.period.startsWith(`${selectedYear}-`));
  if (years.length === 0) return null;

  const renderPoint = (point: WealthPoint, previous: WealthPoint | undefined, label: string) => {
    const open = openPeriod === point.period;
    const delta = previous ? point.total - previous.total : null;
    const lines = changedLines(point, previous);
    return (
      <View key={point.period}>
        <RowButton
          title={label}
          detail={delta == null ? undefined : delta === 0 ? "No change" : formatSignedInr(delta)}
          meta={formatInr(point.total)}
          tone={delta != null && delta < 0 ? "bad" : delta != null && delta > 0 ? "good" : undefined}
          onPress={() => setOpenPeriod(open ? null : point.period)}
        />
        {open
          ? lines.map((line) => (
              <View key={`${line.entityType}:${line.entityId}`} style={styles.line}>
                <Text style={styles.lineName}>{line.name}</Text>
                <Text style={styles.lineDetail}>{lineChange(line, previous)}</Text>
                <Text style={styles.lineAmount}>{formatInr(line.amount)}</Text>
              </View>
            ))
          : null}
      </View>
    );
  };

  return (
    <Section title="Wealth over time">
      <Card>
        <Text style={styles.lead}>
          Each year is the balance at 31 December, or today for the current year. A withdrawal keeps the old year intact and reduces the later one.
        </Text>
        <View style={styles.yearChips}>
          {years.map((item) => {
            const selected = item.period === selectedYear;
            return (
              <Pressable key={item.period} onPress={() => setYear(item.period)} style={[styles.chip, selected && styles.chipOn]}>
                <Text style={[styles.chipText, selected && styles.chipTextOn]}>{item.period}</Text>
              </Pressable>
            );
          })}
        </View>
        {years.map((item, index) => renderPoint(item, years[index - 1], item.period))}
      </Card>
      <Card>
        <Text style={styles.lead}>{selectedYear} month by month</Text>
        {yearMonths.map((item, index) => renderPoint(item, index === 0 ? undefined : yearMonths[index - 1], formatMonth(item.period)))}
      </Card>
    </Section>
  );
}

function eventsFor(events: WealthEvent[], entityType: string, entityId: string) {
  return events.filter((event) => event.entityType === entityType && event.entityId === entityId);
}

export default function WealthScreen() {
  const store = useStore();
  const [position, setPosition] = useState<Position | "new" | null>(null);
  const [movement, setMovement] = useState<{ position: Position; type: "withdrawal" | "contribution" } | null>(null);
  const [scheme, setScheme] = useState<RetirementAccount | "new" | null>(null);
  const [account, setAccount] = useState<SavingsAccount | "new" | null>(null);
  const [draftKind, setDraftKind] = useState<SavingsKind>("fd");
  const [detail, setDetail] = useState<SavingsAccount | null>(null);
  const [positionBusy, setPositionBusy] = useState(false);
  const [schemeBusy, setSchemeBusy] = useState(false);
  const [savingsBusy, setSavingsBusy] = useState(false);
  const [positionNotice, setPositionNotice] = useState("");
  const [schemeNotice, setSchemeNotice] = useState("");
  const [savingsNotice, setSavingsNotice] = useState("");

  const activeSavings = (store.savings ?? []).filter((item) => item.status === "active");
  const closedSavings = (store.savings ?? []).filter((item) => item.status !== "active");
  const activePositions = store.positions.filter((item) => item.status !== "withdrawn");
  const withdrawnPositions = store.positions.filter((item) => item.status === "withdrawn");
  const editingSavings = account && account !== "new" ? account : null;

  const openSavings = (kind: SavingsKind) => {
    setDraftKind(kind);
    setSavingsNotice("");
    setAccount("new");
  };

  return (
    <Screen>
      <WealthHistory years={store.wealthTimeline?.years ?? []} months={store.wealthTimeline?.months ?? []} />

      {activePositions.length === 0 && withdrawnPositions.length === 0 ? (
        <Section title="Investments">
          <Card>
            <EmptyState
              title="No investments yet"
              body="Add a mutual fund, stock, gold holding, or property. Withdrawals stay in the year they happened, so last year's wealth is still there."
            />
          </Card>
        </Section>
      ) : null}

      {(["mutual_fund", "stock", "gold", "property"] as PositionKind[]).map((kind) => {
        const rows = activePositions.filter((item) => item.kind === kind);
        if (rows.length === 0) return null;
        return (
          <Section key={kind} title={POSITION_LABEL[kind]}>
            <Card>
              {rows.map((item, index) => (
                <RowButton
                  key={item.id}
                  divider={index > 0}
                  title={item.name}
                  detail={
                    kind === "property"
                      ? `Est. value · cost ${formatInr(item.invested)}`
                      : `${formatSignedInr(item.current - item.invested)} · SIP ${formatInr(item.sip)}`
                  }
                  meta={formatInr(item.current)}
                  tone={item.current - item.invested < 0 ? "bad" : "good"}
                  onPress={() => setPosition(item)}
                />
              ))}
            </Card>
          </Section>
        );
      })}
      {withdrawnPositions.length > 0 ? (
        <Section title="Withdrawn holdings">
          <Card>
            {withdrawnPositions.map((item, index) => (
              <RowButton
                key={item.id}
                divider={index > 0}
                title={item.name}
                detail={`${POSITION_LABEL[item.kind]} · withdrawn. Earlier years still include it.`}
                meta={formatInr(item.current)}
                onPress={() => setPosition(item)}
              />
            ))}
          </Card>
        </Section>
      ) : null}
      <AddButton label="Add investment or property" icon="add-circle-outline" onPress={() => setPosition("new")} />

      <Section title="Savings">
        <Card>
          {activeSavings.length === 0 ? (
            <EmptyState
              title="No savings accounts yet"
              body="Add a fixed deposit, a recurring deposit, or a recurring savings plan. Record maturity, a withdrawal, or a new deposit so the trail shows where the money went."
            />
          ) : null}
          {activeSavings.map((item, index) => (
            <RowButton
              key={item.id}
              divider={index > 0 || false}
              title={item.name}
              detail={savingsDetail(item)}
              meta={formatInr(item.current)}
              onPress={() => {
                setSavingsNotice("");
                setDetail(item);
              }}
            />
          ))}
        </Card>
      </Section>
      {closedSavings.length > 0 ? (
        <Section title="Closed savings">
          <Card>
            {closedSavings.map((item, index) => (
              <RowButton
                key={item.id}
                divider={index > 0}
                title={item.name}
                detail={savingsDetail(item)}
                meta={formatInr(item.current)}
                onPress={() => {
                  setSavingsNotice("");
                  setDetail(item);
                }}
              />
            ))}
          </Card>
        </Section>
      ) : null}
      <AddButton label="Add fixed deposit" icon="add-circle-outline" onPress={() => openSavings("fd")} />
      <AddButton label="Add recurring deposit" icon="add-circle-outline" onPress={() => openSavings("rd")} />
      <AddButton label="Add recurring savings" icon="add-circle-outline" onPress={() => openSavings("recurring")} />

      <Section title="Retirement">
        <Card>
          {store.retirement.length === 0 ? (
            <EmptyState
              title="No retirement schemes"
              body="Add EPF, NPS, or PPF with the balance from your latest slip."
            />
          ) : null}
          {store.retirement.map((item, index) => (
            <RowButton
              key={item.id}
              divider={index > 0}
              title={item.name}
              meta={formatInr(item.balance)}
              onPress={() => setScheme(item)}
            />
          ))}
          <AddButton label="Add scheme" icon="add-circle-outline" onPress={() => setScheme("new")} />
        </Card>
      </Section>

      <Editor
        visible={position !== null && movement === null}
        title={position === "new" ? "New investment" : "Edit investment"}
        fields={positionFields}
        busy={positionBusy}
        notice={positionNotice}
        deleteHint="Remove deletes the holding and its history. Withdraw it if later years should still show what it was worth."
        footer={
          position && position !== "new" ? (
            <View style={styles.footer}>
              {position.status !== "withdrawn" ? (
                <View style={styles.footerActions}>
                  <Pressable disabled={positionBusy} onPress={() => setMovement({ position, type: "contribution" })}>
                    <Text style={styles.link}>Add money</Text>
                  </Pressable>
                  <Pressable disabled={positionBusy} onPress={() => setMovement({ position, type: "withdrawal" })}>
                    <Text style={styles.link}>Withdraw</Text>
                  </Pressable>
                </View>
              ) : null}
              {eventsFor(store.wealthEvents ?? [], "position", position.id).slice(0, 6).map((event) => (
                <Text key={event.id} style={styles.audit}>
                  {event.effectiveDate} · {WEALTH_EVENT_LABEL[event.eventType as WealthEventType] ?? event.eventType} · {formatInr(event.balanceAfter)}
                </Text>
              ))}
            </View>
          ) : null
        }
        initial={
          position && position !== "new"
            ? {
                name: position.name,
                kind: position.kind,
                invested: String(position.invested),
                current: String(position.current),
                sip: String(position.sip),
              }
            : { name: "", kind: "mutual_fund", invested: "0", current: "0", sip: "0" }
        }
        onClose={() => {
          if (positionBusy) return;
          setPositionNotice("");
          setPosition(null);
        }}
        onSubmit={(values) => {
          if (positionBusy) return;
          setPositionBusy(true);
          setPositionNotice("");
          const input = {
            name: values.name.trim() || "Investment",
            kind: (values.kind || "mutual_fund") as PositionKind,
            invested: parseMoney(values.invested),
            current: parseMoney(values.current),
            sip: parseMoney(values.sip),
          };
          void store
            .savePosition(input, position && position !== "new" ? position.id : undefined)
            .then(() => {
              setPositionBusy(false);
              setPositionNotice("");
              setPosition(null);
            })
            .catch((cause: unknown) => {
              setPositionBusy(false);
              setPositionNotice(cause instanceof Error ? cause.message : "Could not save this investment.");
            });
        }}
        onDelete={
          position && position !== "new"
            ? () => {
                if (positionBusy) return;
                const id = position.id;
                setPositionBusy(true);
                setPositionNotice("");
                void store
                  .deletePosition(id)
                  .then(() => {
                    setPositionBusy(false);
                    setPositionNotice("");
                    setPosition(null);
                  })
                  .catch((cause: unknown) => {
                    setPositionBusy(false);
                    setPositionNotice(cause instanceof Error ? cause.message : "Could not remove this investment.");
                  });
              }
            : undefined
        }
      />
      <Editor
        visible={movement !== null}
        title={movement?.type === "contribution" ? "Add money" : "Withdraw"}
        fields={[
          {
            key: "amount",
            label: "Amount",
            kind: "money",
            hint: movement?.type === "withdrawal" ? "The value leaves this holding from the date below. Earlier months keep the old balance." : "Adds to both the amount invested and the current value.",
          },
          { key: "date", label: "Date", kind: "day" },
          { key: "note", label: "Note", kind: "text" },
        ]}
        busy={positionBusy}
        notice={positionNotice}
        initial={{
          amount: movement?.type === "withdrawal" ? String(movement.position.current) : "0",
          date: currentDay(),
          note: "",
        }}
        onClose={() => {
          if (positionBusy) return;
          setPositionNotice("");
          setMovement(null);
        }}
        onSubmit={(values) => {
          if (!movement || positionBusy) return;
          const amount = parseMoney(values.amount);
          if (amount <= 0) {
            setPositionNotice("Amount must be greater than zero.");
            return;
          }
          setPositionBusy(true);
          setPositionNotice("");
          void store
            .createPositionEvent(movement.position.id, {
              eventType: movement.type,
              amount,
              effectiveDate: values.date,
              note: values.note.trim(),
            })
            .then(() => {
              setPositionBusy(false);
              setPositionNotice("");
              setMovement(null);
              setPosition(null);
            })
            .catch((cause: unknown) => {
              setPositionBusy(false);
              setPositionNotice(cause instanceof Error ? cause.message : "Could not save this movement.");
            });
        }}
      />
      <Editor
        visible={scheme !== null}
        title={scheme === "new" ? "New scheme" : "Edit scheme"}
        fields={retirementFields}
        busy={schemeBusy}
        notice={schemeNotice}
        initial={scheme && scheme !== "new" ? { name: scheme.name, balance: String(scheme.balance) } : { name: "", balance: "0" }}
        onClose={() => {
          if (schemeBusy) return;
          setSchemeNotice("");
          setScheme(null);
        }}
        onSubmit={(values) => {
          if (schemeBusy) return;
          setSchemeBusy(true);
          setSchemeNotice("");
          const input = { name: values.name.trim() || "Scheme", balance: parseMoney(values.balance) };
          void store
            .saveRetirement(input, scheme && scheme !== "new" ? scheme.id : undefined)
            .then(() => {
              setSchemeBusy(false);
              setSchemeNotice("");
              setScheme(null);
            })
            .catch((cause: unknown) => {
              setSchemeBusy(false);
              setSchemeNotice(cause instanceof Error ? cause.message : "Could not save this scheme.");
            });
        }}
        onDelete={
          scheme && scheme !== "new"
            ? () => {
                if (schemeBusy) return;
                const id = scheme.id;
                setSchemeBusy(true);
                setSchemeNotice("");
                void store
                  .deleteRetirement(id)
                  .then(() => {
                    setSchemeBusy(false);
                    setSchemeNotice("");
                    setScheme(null);
                  })
                  .catch((cause: unknown) => {
                    setSchemeBusy(false);
                    setSchemeNotice(cause instanceof Error ? cause.message : "Could not remove this scheme.");
                  });
              }
            : undefined
        }
      />
      <Editor
        visible={account !== null}
        title={account === "new" ? `New ${SAVINGS_LABEL[draftKind].toLowerCase()}` : "Edit savings account"}
        fields={savingsFields(draftKind)}
        busy={savingsBusy}
        notice={savingsNotice}
        initial={savingsInitial(draftKind, editingSavings ?? undefined)}
        onValuesChange={(values) => {
          if (values.kind === "fd" || values.kind === "rd" || values.kind === "recurring") {
            if (values.kind !== draftKind) setDraftKind(values.kind);
          }
        }}
        onClose={() => {
          if (savingsBusy) return;
          setSavingsNotice("");
          setAccount(null);
        }}
        onSubmit={(values) => {
          if (savingsBusy) return;
          const kind = (values.kind || draftKind) as SavingsKind;
          setSavingsBusy(true);
          setSavingsNotice("");
          const maturity = parseMoney(values.maturityAmount);
          void store
            .saveSavings(
              {
                kind,
                name: values.name.trim() || SAVINGS_LABEL[kind],
                institution: values.institution.trim(),
                branch: values.branch.trim(),
                ifsc: values.ifsc.trim(),
                accountRef: values.accountRef.trim(),
                holderName: values.holderName.trim(),
                nominee: values.nominee.trim(),
                principal: parseMoney(values.principal),
                installment: parseMoney(values.installment),
                installmentDay: optionalCount(values.installmentDay),
                deposited: parseMoney(values.deposited),
                current: parseMoney(values.current),
                rate: optionalRate(values.rate),
                compounding: (values.compounding || "quarterly") as SavingsAccount["compounding"],
                payout: (values.payout || "cumulative") as SavingsAccount["payout"],
                startDate: values.startDate,
                tenureMonths: optionalCount(values.tenureMonths),
                maturityDate: values.maturityDate,
                maturityAmount: maturity > 0 ? maturity : null,
                taxSaver: values.taxSaver === "yes",
                seniorCitizen: values.seniorCitizen === "yes",
                autoRenew: (values.autoRenew || "none") as SavingsAccount["autoRenew"],
                note: values.note.trim(),
              },
              editingSavings?.id,
            )
            .then(() => {
              setSavingsBusy(false);
              setSavingsNotice("");
              setAccount(null);
            })
            .catch((cause: unknown) => {
              setSavingsBusy(false);
              setSavingsNotice(cause instanceof Error ? cause.message : "Could not save this account.");
            });
        }}
      />
      <SavingsDetail
        account={detail}
        events={detail ? eventsFor(store.wealthEvents ?? [], "savings", detail.id) : []}
        busy={savingsBusy}
        notice={savingsNotice}
        onClose={() => {
          if (savingsBusy) return;
          setSavingsNotice("");
          setDetail(null);
        }}
        onEdit={() => {
          if (!detail) return;
          setDraftKind(detail.kind);
          setAccount(detail);
          setDetail(null);
        }}
        onDelete={() => {
          if (!detail || savingsBusy) return;
          const id = detail.id;
          setSavingsBusy(true);
          setSavingsNotice("");
          void store
            .deleteSavings(id)
            .then(() => {
              setSavingsBusy(false);
              setDetail(null);
            })
            .catch((cause: unknown) => {
              setSavingsBusy(false);
              setSavingsNotice(cause instanceof Error ? cause.message : "Could not remove this account.");
            });
        }}
        onEvent={(input) => {
          if (!detail || savingsBusy) return;
          setSavingsBusy(true);
          setSavingsNotice("");
          void store
            .createSavingsEvent(detail.id, input)
            .then(() => {
              setSavingsBusy(false);
              setSavingsNotice("");
              setDetail(null);
            })
            .catch((cause: unknown) => {
              setSavingsBusy(false);
              setSavingsNotice(cause instanceof Error ? cause.message : "Could not save this movement.");
            });
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  lead: { color: colors.muted, fontSize: 13, lineHeight: 18, fontFamily: fonts.ui, paddingHorizontal: 4, paddingBottom: 8 },
  yearChips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingBottom: 8 },
  chip: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: colors.mist },
  chipOn: { backgroundColor: colors.emeraldDeep },
  chipText: { color: colors.ink, fontFamily: fonts.uiMedium, fontSize: 14 },
  chipTextOn: { color: colors.ivory },
  line: { paddingLeft: 16, paddingRight: 8, paddingBottom: 8, gap: 2 },
  lineName: { color: colors.ink, fontFamily: fonts.uiMedium, fontSize: 14 },
  lineDetail: { color: colors.muted, fontFamily: fonts.ui, fontSize: 12 },
  lineAmount: { color: colors.ink, fontFamily: fonts.uiSemi, fontSize: 14 },
  footer: { gap: 6 },
  footerActions: { flexDirection: "row", gap: 16 },
  link: { color: colors.emeraldDeep, fontFamily: fonts.uiSemi, fontSize: 15 },
  audit: { color: colors.muted, fontFamily: fonts.ui, fontSize: 12 },
});
