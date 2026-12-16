import { Ionicons } from "@expo/vector-icons";
import { useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useCurrency } from "../../components/CurrencyProvider";
import { DateField } from "../../components/DateField";
import { PaidViaField } from "../../components/PaidViaField";
import { ActionButton, AddButton, Card, EmptyState, Muted, Screen, Section, type ScreenHandle } from "../../components/ui";
import { colors, fonts } from "../../components/theme";
import {
  CATEGORY_HELP,
  CATEGORY_HELP_SHORT,
  canRemoveCategory,
  canRenameCategory,
  categoryLabel,
  expenseCategories,
  showExpenseCategory,
  slugifyCategoryKey,
} from "../../lib/categories";
import { currentDay } from "../../lib/history";
import { formatInr, parseMoney } from "../../lib/money";
import { currentMonth, formatMonth } from "../../lib/months";
import { useStore } from "../../lib/store";
import type { LineCategory, PaidVia } from "../../lib/types";
import { paidViaLabel } from "../../lib/paidVia";
import { isStandardOrSavedApp, STANDARD_SPEND_APPS, userSpendApps } from "../../lib/spendApps";

function isDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

export default function SpendScreen() {
  const store = useStore();
  useCurrency();
  const screenRef = useRef<ScreenHandle>(null);
  const amountRef = useRef<TextInput>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [spentOn, setSpentOn] = useState(currentDay());
  const [amount, setAmount] = useState("");
  const [lineId, setLineId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [appTag, setAppTag] = useState("");
  const [appDraft, setAppDraft] = useState<string | null>(null);
  const [paidVia, setPaidVia] = useState<PaidVia>("");
  const [showMore, setShowMore] = useState(false);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [formPulse, setFormPulse] = useState(false);
  const [filterApp, setFilterApp] = useState<string | null>(null);
  const [filterRail, setFilterRail] = useState<PaidVia | null>(null);
  const [addingItemFor, setAddingItemFor] = useState<string | null>(null);
  const [newItemName, setNewItemName] = useState("");
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [renamingCategoryId, setRenamingCategoryId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmRemoveCategoryId, setConfirmRemoveCategoryId] = useState<string | null>(null);
  const [manageBusy, setManageBusy] = useState(false);

  const groups = useMemo(
    () =>
      expenseCategories(store.categories).filter((group) =>
        showExpenseCategory(group, store.lines.some((line) => line.group === group.key)),
      ),
    [store.categories, store.lines],
  );

  const expenseLines = useMemo(
    () =>
      store.lines
        .filter((line) => groups.some((group) => group.key === line.group))
        .sort((a, b) => a.group.localeCompare(b.group) || a.sort - b.sort),
    [store.lines, groups],
  );

  const spends = useMemo(
    () =>
      [...store.spends].sort((a, b) => {
        if (a.spentOn !== b.spentOn) return a.spentOn < b.spentOn ? 1 : -1;
        return a.createdAt < b.createdAt ? 1 : -1;
      }),
    [store.spends],
  );

  const filteredSpends = useMemo(
    () =>
      spends.filter((spend) => {
        if (filterApp && spend.appTag !== filterApp) return false;
        if (filterRail && spend.paidVia !== filterRail) return false;
        return true;
      }),
    [spends, filterApp, filterRail],
  );

  const usedApps = useMemo(() => {
    const set = new Set<string>();
    for (const spend of spends) {
      if (spend.appTag) set.add(spend.appTag);
    }
    return [...set].sort();
  }, [spends]);
  const yourApps = useMemo(() => userSpendApps(spends.map((spend) => spend.appTag)), [spends]);
  const appInput = appDraft ?? (isStandardOrSavedApp(appTag, yourApps) ? "" : appTag);

  function selectApp(next: string) {
    setAppDraft(null);
    setAppTag((current) => (current.trim().toLowerCase() === next.trim().toLowerCase() ? "" : next));
  }

  const usedRails = useMemo(() => {
    const set = new Set<Exclude<PaidVia, "">>();
    for (const spend of spends) {
      if (spend.paidVia) set.add(spend.paidVia as Exclude<PaidVia, "">);
    }
    return [...set];
  }, [spends]);

  function resetForm() {
    setEditingId(null);
    setSpentOn(currentDay());
    setAmount("");
    setLineId(null);
    setNote("");
    setAppTag("");
    setAppDraft(null);
    setPaidVia("");
    setShowMore(false);
    setNotice("");
    setFormPulse(false);
  }

  function loadSpend(id: string) {
    const spend = store.spends.find((item) => item.id === id);
    if (!spend) return;
    setEditingId(spend.id);
    setSpentOn(spend.spentOn);
    setAmount(String(spend.amount));
    setLineId(spend.lineId);
    setNote(spend.note);
    setAppTag(spend.appTag || "");
    setAppDraft(null);
    setPaidVia(spend.paidVia || "");
    setShowMore(Boolean(spend.appTag || spend.paidVia));
    setNotice("Editing this spend above — change fields, then Save.");
    setFormPulse(true);
    screenRef.current?.scrollToTop();
    requestAnimationFrame(() => {
      amountRef.current?.focus();
    });
  }

  async function save() {
    if (saving) return;
    if (!isDay(spentOn.trim())) {
      setNotice("Use a date like 2026-11-24. Past dates are allowed.");
      return;
    }
    const value = parseMoney(amount);
    if (value <= 0) {
      setNotice("Enter an amount greater than zero.");
      return;
    }
    setNotice("");
    setSaving(true);
    try {
      await store.saveSpend(
        {
          spentOn: spentOn.trim(),
          lineId,
          amount: value,
          note: note.trim(),
          appTag: appTag.trim(),
          paidVia,
        },
        editingId ?? undefined,
      );
      resetForm();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not save this spend.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    if (saving) return;
    setSaving(true);
    setNotice("");
    try {
      await store.deleteSpend(id);
      if (editingId === id) resetForm();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not delete this spend.");
    } finally {
      setSaving(false);
    }
  }

  async function createItem(groupKey: string) {
    const name = newItemName.trim();
    if (!name) {
      setNotice("Enter an item name like Electricity Bill.");
      return;
    }
    setManageBusy(true);
    setNotice("");
    try {
      const sort = store.lines.filter((line) => line.group === groupKey).length + 1;
      await store.saveLine({ name, group: groupKey, amount: 0, sort, startMonth: currentMonth() });
      await store.reload();
      setAddingItemFor(null);
      setNewItemName("");
      setNotice(`Added ${name}. Tap it to tag this spend.`);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not add this item.");
    } finally {
      setManageBusy(false);
    }
  }

  async function createCategory() {
    const label = newCategoryName.trim();
    if (!label) {
      setNotice("Enter a category name like Transport.");
      return;
    }
    const key = slugifyCategoryKey(label);
    const known = store.categories.length > 0 ? store.categories : groups;
    if (known.some((item) => item.key === key || item.label.toLowerCase() === label.toLowerCase())) {
      setNotice("That category already exists.");
      return;
    }
    setManageBusy(true);
    setNotice("");
    try {
      const sortBase = store.categories.length > 0 ? store.categories : groups;
      const sort = Math.max(0, ...sortBase.map((item) => item.sort), groups.length) + 1;
      await store.saveCategory({ label, kind: "expense", key, sort });
      await store.reload();
      setAddingCategory(false);
      setNewCategoryName("");
      setAddingItemFor(null);
      setNotice(`Added ${label}. Add an item under it, then tag this spend.`);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not add this category.");
    } finally {
      setManageBusy(false);
    }
  }

  async function removeItem(id: string) {
    setManageBusy(true);
    setNotice("");
    try {
      await store.deleteLine(id);
      if (lineId === id) setLineId(null);
      await store.reload();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not remove this item.");
    } finally {
      setManageBusy(false);
    }
  }

  async function renameCategory(group: LineCategory) {
    const label = renameValue.trim();
    if (!label) {
      setNotice("Enter a category name.");
      return;
    }
    const known = store.categories.length > 0 ? store.categories : groups;
    if (known.some((item) => item.id !== group.id && item.label.toLowerCase() === label.toLowerCase())) {
      setNotice("That category already exists.");
      return;
    }
    setManageBusy(true);
    setNotice("");
    try {
      await store.saveCategory({ label, kind: group.kind, sort: group.sort }, group.id);
      await store.reload();
      setRenamingCategoryId(null);
      setRenameValue("");
      setNotice(`Renamed category to ${label}.`);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not rename this category.");
    } finally {
      setManageBusy(false);
    }
  }

  async function removeCategory(id: string) {
    setManageBusy(true);
    setNotice("");
    try {
      await store.deleteCategory(id);
      await store.reload();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not remove this category.");
    } finally {
      setManageBusy(false);
    }
  }

  return (
    <Screen ref={screenRef}>
      <View style={styles.introPad}>
        <Muted>
          Tag a spend to an item, or leave it untagged. {CATEGORY_HELP} Charts include Logged totals automatically.
        </Muted>
      </View>

      <Section title={editingId ? "Edit spend" : "New spend"}>
        <Card style={editingId || formPulse ? styles.editingCard : undefined}>
          {editingId ? (
            <View style={styles.editBanner}>
              <Ionicons name="create-outline" size={14} color={colors.amber} />
              <Text style={styles.editBannerText}>Editing logged spend</Text>
            </View>
          ) : null}
          <Text style={styles.label}>Date</Text>
          <DateField value={spentOn} onChange={setSpentOn} editable={!saving} />
          <Text style={styles.label}>Amount</Text>
          <TextInput
            ref={amountRef}
            value={amount}
            onChangeText={setAmount}
            editable={!saving}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor={colors.muted}
            style={styles.input}
          />
          <View style={styles.itemHeader}>
            <Text style={[styles.label, styles.itemHeaderLabel]}>Item</Text>
            <ActionButton
              label="Add category"
              icon="add-outline"
              variant="secondary"
              disabled={saving || manageBusy}
              onPress={() => {
                setAddingItemFor(null);
                setAddingCategory((prev) => !prev);
                setNewCategoryName("");
              }}
            />
          </View>
          <Muted>{CATEGORY_HELP_SHORT}</Muted>
          {addingCategory ? (
            <View style={styles.inlineAdd}>
              <TextInput
                value={newCategoryName}
                onChangeText={setNewCategoryName}
                editable={!manageBusy}
                placeholder="e.g. Transport"
                placeholderTextColor={colors.muted}
                style={styles.input}
                autoFocus
              />
              {notice ? <Text style={styles.notice}>{notice}</Text> : null}
              <View style={styles.actions}>
                <ActionButton
                  label={manageBusy ? "Adding…" : "Add category"}
                  icon="checkmark-outline"
                  variant="primary"
                  disabled={manageBusy || saving}
                  onPress={() => void createCategory()}
                />
                <ActionButton
                  label="Cancel"
                  variant="secondary"
                  disabled={manageBusy}
                  onPress={() => {
                    setAddingCategory(false);
                    setNewCategoryName("");
                  }}
                />
              </View>
            </View>
          ) : null}
          <View style={styles.chips}>
            <Pressable
              disabled={saving || manageBusy}
              onPress={() => setLineId(null)}
              style={[styles.chip, lineId === null && styles.chipOn, (saving || manageBusy) && styles.disabled]}
            >
              <Text style={[styles.chipText, lineId === null && styles.chipTextOn]}>Untagged</Text>
            </Pressable>
          </View>
          {groups.map((group) => {
            const lines = expenseLines.filter((line) => line.group === group.key);
            const hasLogged = (id: string) => store.spends.some((spend) => spend.lineId === id);
            const categoryHasLogged = lines.some((line) => hasLogged(line.id));
            return (
              <View key={group.id} style={styles.group}>
                <View style={styles.groupHeader}>
                  <Text style={styles.groupLabel}>{group.label}</Text>
                  <View style={styles.groupTools}>
                    {canRenameCategory(group) ? (
                      <Pressable
                        accessibilityLabel={`Rename ${group.label}`}
                        disabled={manageBusy || saving}
                        onPress={() => {
                          setAddingCategory(false);
                          setConfirmRemoveCategoryId(null);
                          setRenamingCategoryId(group.id);
                          setRenameValue(group.label);
                          setNotice("");
                        }}
                        hitSlop={8}
                        style={styles.iconBtn}
                      >
                        <Ionicons name="pencil-outline" size={16} color={colors.emerald} />
                      </Pressable>
                    ) : null}
                    {canRemoveCategory(group) && !categoryHasLogged ? (
                      <Pressable
                        accessibilityLabel={`Remove ${group.label}`}
                        disabled={manageBusy || saving}
                        onPress={() => {
                          setRenamingCategoryId(null);
                          setConfirmRemoveCategoryId(group.id);
                          setNotice("");
                        }}
                        hitSlop={8}
                        style={styles.iconBtn}
                      >
                        <Ionicons name="trash-outline" size={16} color={colors.coral} />
                      </Pressable>
                    ) : null}
                  </View>
                </View>
                {confirmRemoveCategoryId === group.id ? (
                  <View style={styles.inlineAdd}>
                    <Muted>Remove {group.label} and the items under it? You can add a new category later.</Muted>
                    <View style={styles.actions}>
                      <ActionButton
                        label={manageBusy ? "Removing…" : `Remove ${group.label}`}
                        icon="trash-outline"
                        variant="danger"
                        disabled={manageBusy || saving}
                        onPress={() => {
                          setConfirmRemoveCategoryId(null);
                          void removeCategory(group.id);
                        }}
                      />
                      <ActionButton
                        label="Cancel"
                        variant="secondary"
                        disabled={manageBusy}
                        onPress={() => setConfirmRemoveCategoryId(null)}
                      />
                    </View>
                  </View>
                ) : null}
                {renamingCategoryId === group.id ? (
                  <View style={styles.inlineAdd}>
                    <Muted>Rename {group.label}. Type the new name, then save. Items under it stay put.</Muted>
                    <TextInput
                      value={renameValue}
                      onChangeText={setRenameValue}
                      editable={!manageBusy}
                      placeholder="Category name"
                      placeholderTextColor={colors.muted}
                      style={styles.input}
                      autoFocus
                    />
                    <View style={styles.actions}>
                      <ActionButton
                        label={manageBusy ? "Saving…" : `Rename ${group.label}`}
                        icon="checkmark-outline"
                        variant="primary"
                        disabled={manageBusy || saving}
                        onPress={() => void renameCategory(group)}
                      />
                      <ActionButton
                        label="Cancel"
                        variant="secondary"
                        disabled={manageBusy}
                        onPress={() => {
                          setRenamingCategoryId(null);
                          setRenameValue("");
                        }}
                      />
                    </View>
                  </View>
                ) : null}
                <View style={styles.chips}>
                  {lines.map((line) => {
                    const on = lineId === line.id;
                    return (
                      <View key={line.id} style={styles.chipWrap}>
                        <Pressable
                          disabled={saving || manageBusy}
                          onPress={() => setLineId(line.id)}
                          style={[styles.chip, on && styles.chipOn, (saving || manageBusy) && styles.disabled]}
                        >
                          <Text style={[styles.chipText, on && styles.chipTextOn]}>{line.name}</Text>
                        </Pressable>
                        {!hasLogged(line.id) ? (
                          <Pressable
                            disabled={manageBusy || saving}
                            onPress={() => void removeItem(line.id)}
                            hitSlop={6}
                            style={styles.chipRemove}
                          >
                            <Ionicons name="close" size={12} color={colors.muted} />
                          </Pressable>
                        ) : null}
                      </View>
                    );
                  })}
                  <Pressable
                    disabled={saving || manageBusy}
                    onPress={() => {
                      setAddingCategory(false);
                      setAddingItemFor((prev) => (prev === group.key ? null : group.key));
                      setNewItemName("");
                    }}
                    style={[styles.chipGhost, (saving || manageBusy) && styles.disabled]}
                  >
                    <Ionicons name="add" size={14} color={colors.emerald} />
                    <Text style={styles.chipGhostText}>Item</Text>
                  </Pressable>
                </View>
                {addingItemFor === group.key ? (
                  <View style={styles.inlineAdd}>
                    <TextInput
                      value={newItemName}
                      onChangeText={setNewItemName}
                      editable={!manageBusy}
                      placeholder="e.g. Electricity Bill"
                      placeholderTextColor={colors.muted}
                      style={styles.input}
                    />
                    <View style={styles.actions}>
                      <ActionButton
                        label={manageBusy ? "Adding…" : "Add item"}
                        icon="checkmark-outline"
                        disabled={manageBusy}
                        onPress={() => void createItem(group.key)}
                      />
                      <ActionButton
                        label="Cancel"
                        variant="secondary"
                        disabled={manageBusy}
                        onPress={() => {
                          setAddingItemFor(null);
                          setNewItemName("");
                        }}
                      />
                    </View>
                  </View>
                ) : null}
              </View>
            );
          })}
          <Text style={styles.label}>Note</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            editable={!saving}
            placeholder="Optional"
            placeholderTextColor={colors.muted}
            style={styles.input}
          />

          <Pressable
            disabled={saving}
            onPress={() => setShowMore((prev) => !prev)}
            style={({ pressed }) => [styles.moreToggle, pressed && styles.pressed, saving && styles.disabled]}
          >
            <Text style={styles.moreToggleText}>More details</Text>
            <Ionicons name={showMore ? "chevron-up" : "chevron-down"} size={16} color={colors.emerald} />
          </Pressable>

          {showMore ? (
            <View style={styles.moreBox}>
              <Text style={styles.label}>App</Text>
              <Muted>Amazon is the usual app. A name you add is only on your book, and shows here after you log it.</Muted>
              <View style={styles.chips}>
                <Pressable
                  disabled={saving}
                  onPress={() => selectApp("")}
                  style={[styles.chip, appTag.trim() === "" && styles.chipOn, saving && styles.disabled]}
                >
                  <Text style={[styles.chipText, appTag.trim() === "" && styles.chipTextOn]}>None</Text>
                </Pressable>
                {STANDARD_SPEND_APPS.map((app) => {
                  const on = appTag.trim().toLowerCase() === app.toLowerCase();
                  return (
                    <Pressable
                      key={app}
                      disabled={saving}
                      onPress={() => selectApp(app)}
                      style={[styles.chip, on && styles.chipOn, saving && styles.disabled]}
                    >
                      <Text style={[styles.chipText, on && styles.chipTextOn]}>{app}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {yourApps.length > 0 ? (
                <>
                  <Text style={styles.label}>Your apps</Text>
                  <View style={styles.chips}>
                    {yourApps.map((app) => {
                      const on = appTag.trim().toLowerCase() === app.toLowerCase();
                      return (
                        <Pressable
                          key={app}
                          disabled={saving}
                          onPress={() => selectApp(app)}
                          style={[styles.chip, on && styles.chipOn, saving && styles.disabled]}
                        >
                          <Text style={[styles.chipText, on && styles.chipTextOn]}>{app}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              ) : null}
              <TextInput
                value={appInput}
                onChangeText={(text) => {
                  setAppDraft(text);
                  setAppTag(text);
                }}
                editable={!saving}
                placeholder="Or your own, like Zepto"
                placeholderTextColor={colors.muted}
                style={styles.input}
              />

              <Text style={styles.label}>Paid via</Text>
              <PaidViaField
                value={paidVia}
                onChange={setPaidVia}
                disabled={saving}
                used={[
                  ...store.spends.map((spend) => spend.paidVia),
                  ...(store.subscriptions ?? []).map((item) => item.paidVia),
                ]}
              />
            </View>
          ) : null}

          {notice ? <Text style={[styles.notice, editingId && !notice.includes("Could") ? styles.noticeHint : undefined]}>{notice}</Text> : null}
          <View style={styles.actions}>
            <AddButton
              label={saving ? (editingId ? "Saving…" : "Logging…") : editingId ? "Save changes" : "Log spend"}
              icon={editingId ? "checkmark-outline" : "receipt-outline"}
              disabled={saving}
              onPress={() => void save()}
            />
            {editingId ? (
              <ActionButton
                label="Cancel"
                icon="close-outline"
                variant="secondary"
                disabled={saving}
                onPress={resetForm}
              />
            ) : null}
          </View>
        </Card>
      </Section>

      <Section title="Logged">
        <Card>
          {usedApps.length > 0 || usedRails.length > 0 ? (
            <View style={styles.filterBlock}>
              {usedApps.length > 0 ? (
                <View style={styles.chips}>
                  <Pressable
                    onPress={() => setFilterApp(null)}
                    style={[styles.filterChip, filterApp === null && styles.filterChipOn]}
                  >
                    <Text style={[styles.filterChipText, filterApp === null && styles.filterChipTextOn]}>All apps</Text>
                  </Pressable>
                  {usedApps.map((app) => (
                    <Pressable
                      key={app}
                      onPress={() => setFilterApp((prev) => (prev === app ? null : app))}
                      style={[styles.filterChip, filterApp === app && styles.filterChipOn]}
                    >
                      <Text style={[styles.filterChipText, filterApp === app && styles.filterChipTextOn]}>{app}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              {usedRails.length > 0 ? (
                <View style={styles.chips}>
                  <Pressable
                    onPress={() => setFilterRail(null)}
                    style={[styles.filterChip, filterRail === null && styles.filterChipOn]}
                  >
                    <Text style={[styles.filterChipText, filterRail === null && styles.filterChipTextOn]}>All rails</Text>
                  </Pressable>
                  {usedRails.map((rail) => (
                    <Pressable
                      key={rail}
                      onPress={() => setFilterRail((prev) => (prev === rail ? null : rail))}
                      style={[styles.filterChip, filterRail === rail && styles.filterChipOn]}
                    >
                      <Text style={[styles.filterChipText, filterRail === rail && styles.filterChipTextOn]}>
                        {paidViaLabel(rail)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}

          {filteredSpends.length === 0 ? (
            <EmptyState
              title={spends.length === 0 ? "Nothing logged" : "No matching spends"}
              body={
                spends.length === 0
                  ? "Pick a date and amount above, optionally tag an item under your categories, then tap Log spend. Add categories that match how you spend when you need them."
                  : "Clear the app or rail filters to see more."
              }
            />
          ) : null}
          {filteredSpends.map((spend, index) => {
            const line = store.lines.find((item) => item.id === spend.lineId);
            const group = line ? categoryLabel(store.categories, line.group) : "";
            const detail = [
              formatMonth(spend.spentOn.slice(0, 7)),
              line ? `${group || "Expense"} · ${line.name}` : "Untagged",
              spend.appTag,
              spend.paidVia ? paidViaLabel(spend.paidVia) : "",
              spend.note,
            ]
              .filter(Boolean)
              .join(" · ");
            const isEditingRow = editingId === spend.id;
            return (
              <View key={spend.id} style={[styles.spendItem, index > 0 ? styles.rowDivider : undefined]}>
                <Pressable
                  disabled={saving}
                  onPress={() => loadSpend(spend.id)}
                  style={[styles.row, isEditingRow && styles.rowEditing, saving && styles.disabled]}
                >
                  <View style={styles.rowCopy}>
                    <Text style={styles.rowTitle}>{spend.spentOn}</Text>
                    <Text style={styles.rowDetail}>{detail}</Text>
                  </View>
                  <View style={styles.rowRight}>
                    <Text style={styles.rowMeta}>{formatInr(spend.amount)}</Text>
                    <Ionicons
                      name="create-outline"
                      size={14}
                      color={isEditingRow ? colors.amber : colors.muted}
                    />
                  </View>
                </Pressable>
                <View style={styles.spendActions}>
                  <ActionButton
                    label={saving && editingId === spend.id ? "Working…" : "Delete"}
                    icon="trash-outline"
                    variant="danger"
                    disabled={saving}
                    onPress={() => void remove(spend.id)}
                  />
                </View>
              </View>
            );
          })}
        </Card>
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  introPad: { width: "100%", paddingHorizontal: 4 },
  editingCard: {
    borderColor: colors.gold,
    borderWidth: 1,
    backgroundColor: colors.amberSoft,
  },
  editBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingBottom: 2,
  },
  editBannerText: {
    color: colors.amber,
    fontSize: 12,
    lineHeight: 16,
    fontFamily: fonts.uiSemi,
  },
  label: { color: colors.muted, fontSize: 12, lineHeight: 16, fontFamily: fonts.uiMedium, marginTop: 4 },
  itemHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginTop: 4,
    flexWrap: "wrap",
  },
  itemHeaderLabel: { marginTop: 0 },
  input: {
    width: "100%",
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.field,
    fontFamily: fonts.ui,
  },
  group: { gap: 6, marginTop: 2 },
  groupHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  groupTools: { flexDirection: "row", alignItems: "center", gap: 4 },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
  },
  groupLabel: {
    color: colors.emerald,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 1.8,
    textTransform: "uppercase",
    fontFamily: fonts.uiSemi,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, width: "100%", alignItems: "center" },
  chipWrap: { position: "relative" },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.borderNeutral,
    backgroundColor: colors.ivory,
    paddingVertical: 8,
    paddingHorizontal: 12,
    maxWidth: "100%",
  },
  chipOn: { backgroundColor: colors.emeraldDeep, borderColor: colors.emeraldDeep },
  chipText: { color: colors.ink, fontSize: 13, lineHeight: 17, fontFamily: fonts.uiMedium },
  chipTextOn: { color: colors.ivory },
  chipRemove: {
    position: "absolute",
    top: -4,
    right: -4,
    width: 18,
    height: 18,
    borderRadius: 999,
    backgroundColor: colors.mist,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
  },
  chipGhost: {
    borderRadius: 999,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.emerald,
    backgroundColor: "transparent",
    paddingVertical: 7,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  chipGhostText: { color: colors.emerald, fontSize: 13, lineHeight: 17, fontFamily: fonts.uiMedium },
  inlineAdd: { gap: 8, marginTop: 4 },
  moreToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 6,
    marginTop: 4,
  },
  moreToggleText: { color: colors.emerald, fontSize: 13, fontFamily: fonts.uiSemi },
  moreBox: {
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.line,
  },
  filterBlock: { gap: 8, paddingBottom: 6 },
  filterChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.mist,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  filterChipOn: { backgroundColor: colors.emeraldDeep, borderColor: colors.emeraldDeep },
  filterChipText: { color: colors.muted, fontSize: 12, lineHeight: 16, fontFamily: fonts.uiSemi },
  filterChipTextOn: { color: colors.ivory },
  notice: { color: colors.coral, fontSize: 13, lineHeight: 18, fontFamily: fonts.uiMedium },
  noticeHint: { color: colors.amber },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, paddingTop: 2 },
  spendItem: { width: "100%", minWidth: 0, gap: 4 },
  row: { width: "100%", minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  rowEditing: {
    backgroundColor: colors.amberSoft,
    borderRadius: 10,
    paddingHorizontal: 8,
    marginHorizontal: -8,
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.divider, marginTop: 6, paddingTop: 10 },
  rowCopy: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: colors.ink, fontSize: 15, lineHeight: 20, fontFamily: fonts.uiMedium },
  rowDetail: { color: colors.muted, fontSize: 12, lineHeight: 17, fontFamily: fonts.ui },
  rowRight: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 },
  rowMeta: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
    fontVariant: ["tabular-nums"],
    fontFamily: fonts.uiSemi,
  },
  spendActions: { flexDirection: "row", justifyContent: "flex-start", paddingBottom: 2 },
  disabled: { opacity: 0.55 },
  pressed: { opacity: 0.78 },
});
