import { useState } from "react";
import { useCurrency } from "../../components/CurrencyProvider";
import { Editor, type Field } from "../../components/Editor";
import { AddButton, Card, EmptyState, RowButton, Screen, Section } from "../../components/ui";
import { formatInr, formatSignedInr, parseMoney } from "../../lib/money";
import { useStore } from "../../lib/store";
import type { Position, PositionKind, RetirementAccount } from "../../lib/types";
import { POSITION_LABEL } from "../../lib/types";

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

export default function WealthScreen() {
  const store = useStore();
  useCurrency();
  const [position, setPosition] = useState<Position | "new" | null>(null);
  const [scheme, setScheme] = useState<RetirementAccount | "new" | null>(null);
  const [positionBusy, setPositionBusy] = useState(false);
  const [schemeBusy, setSchemeBusy] = useState(false);
  const [positionNotice, setPositionNotice] = useState("");
  const [schemeNotice, setSchemeNotice] = useState("");

  return (
    <Screen>
      {store.positions.length === 0 ? (
        <Section title="Investments">
          <Card>
            <EmptyState
              title="No investments yet"
              body="Add a mutual fund, stock, gold holding, or property. Type the latest value yourself. Prices are not fetched."
            />
          </Card>
        </Section>
      ) : null}

      {(["mutual_fund", "stock", "gold", "property"] as PositionKind[]).map((kind) => {
        const rows = store.positions.filter((item) => item.kind === kind);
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
      <AddButton label="Add investment or property" icon="add-circle-outline" onPress={() => setPosition("new")} />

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
        visible={position !== null}
        title={position === "new" ? "New investment" : "Edit investment"}
        fields={positionFields}
        busy={positionBusy}
        notice={positionNotice}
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
    </Screen>
  );
}
