/**
 * Admin shop settings.
 *
 * The same settings the shop edits itself, reachable by an admin so a pilot
 * shop can be set up or corrected without someone signing in as them. The
 * storefront name and deposit policy live on the shop's own account document,
 * because that is where the item page reads them from; the late fee and
 * buffer days live in `itemTypeRules` and drive the booking maths.
 *
 * Every save is written to the audit log, since this is one admin changing
 * another account's business rules.
 */
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { collection, doc, onSnapshot, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';

import { db } from '../../../firebaseConfig';
import { AdminHeader } from '@/components/admin-header';
import { notify } from '@/components/ui/alert-host';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { Select } from '@/components/ui/Select';
import { TextField } from '@/components/ui/TextField';
import { colors, spacing } from '@/constants/rentify-theme';
import { CATEGORIES } from '@/domain/categories';
import type { Category } from '@/domain/categories';
import { formatPesoPerDay, parseAmount } from '@/domain/money';
import { DEFAULT_TYPE_RULES, rulesForType } from '@/domain/rules';
import { useAuthUser } from '@/hooks/use-auth-user';
import { useTypeRules } from '@/hooks/use-type-rules';
import { recordAudit } from '@/lib/audit';
import type { UserProfile } from '@/types';

interface RuleDraft {
  lateFeePerDay: string;
  bufferDays: string;
}

/** The storefront form, tagged with the account it was seeded from. */
interface ShopDraft {
  shopId: string;
  shopName: string;
  depositPolicy: string;
}

export default function AdminSettingsScreen() {
  const user = useAuthUser();
  const [shops, setShops] = useState<UserProfile[]>([]);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [shopDraft, setShopDraft] = useState<ShopDraft | null>(null);
  const [savingShop, setSavingShop] = useState(false);
  const [savingRules, setSavingRules] = useState(false);
  const [loading, setLoading] = useState(true);

  const { rules } = useTypeRules();
  const [ruleEdits, setRuleEdits] = useState<Partial<Record<Category, Partial<RuleDraft>>>>({});

  useEffect(() => {
    // Keyed on the account so the listener closes when it changes.
    if (!user) return;
    return onSnapshot(
      collection(db, 'users'),
      (snapshot) => {
        const rows = snapshot.docs.map(
          (entry) => ({ id: entry.id, ...entry.data() }) as UserProfile,
        );
        setShops(rows.filter((profile) => profile.role === 'shop'));
        setLoading(false);
      },
      (error) => {
        console.error('Could not load the shop accounts:', error);
        setLoading(false);
      },
    );
  }, [user]);

  // Until an admin picks one, the shop with a storefront name is the one
  // worth editing; the pilot only has the one.
  const selected = useMemo(() => {
    if (shops.length === 0) return null;
    if (chosenId) return shops.find((shop) => shop.id === chosenId) ?? null;
    return shops.find((shop) => shop.shopName?.trim()) ?? shops[0];
  }, [shops, chosenId]);

  // The form holds the id it was seeded from, so a live snapshot cannot
  // overwrite an edit in progress and switching accounts still reseeds.
  const form: ShopDraft = {
    shopId: selected?.id ?? '',
    shopName: selected?.shopName ?? '',
    depositPolicy: selected?.policies?.depositPolicy ?? '',
    ...(shopDraft?.shopId === selected?.id ? shopDraft : {}),
  };

  const drafts = useMemo(
    () =>
      CATEGORIES.reduce(
        (next, category) => {
          const saved = rulesForType(category, rules);
          next[category] = {
            lateFeePerDay: ruleEdits[category]?.lateFeePerDay ?? String(saved.lateFeePerDay),
            bufferDays: ruleEdits[category]?.bufferDays ?? String(saved.bufferDays),
          };
          return next;
        },
        {} as Record<Category, RuleDraft>,
      ),
    [rules, ruleEdits],
  );

  const ruleProblems = useMemo(() => {
    const found: Partial<Record<Category, string>> = {};
    CATEGORIES.forEach((category) => {
      const draft = drafts[category];
      if (parseAmount(draft.lateFeePerDay) === null) {
        found[category] = 'Enter a late fee of 0 or more.';
        return;
      }
      const buffer = Number(draft.bufferDays);
      if (!Number.isInteger(buffer) || buffer < 0 || buffer > 30) {
        found[category] = 'Buffer days must be a whole number from 0 to 30.';
      }
    });
    return found;
  }, [drafts]);

  const hasRuleProblems = Object.keys(ruleProblems).length > 0;

  const saveShop = async () => {
    if (!selected) return;
    setSavingShop(true);
    try {
      await setDoc(
        doc(db, 'users', selected.id),
        {
          shopName: form.shopName.trim(),
          // Merged rather than replaced: the shop owns its payment details,
          // and an admin editing the deposit policy must not wipe them.
          policies: {
            ...(selected.policies ?? {}),
            depositPolicy: form.depositPolicy.trim(),
          },
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      void recordAudit({
        action: 'accountUpdated',
        actorRole: 'admin',
        targetId: selected.id,
        targetLabel: selected.email || selected.id,
        summary: `Edited the storefront name and deposit policy for ${form.shopName.trim() || 'a shop account'}.`,
      });
      notify('Settings saved', 'Customers see the new storefront details straight away.');
    } catch (error) {
      console.error('Could not save the shop settings:', error);
      notify('Not saved', 'We could not save these settings. Please try again.');
    } finally {
      setSavingShop(false);
    }
  };

  const saveRules = async () => {
    if (hasRuleProblems) {
      notify('Check the rules', 'Fix the highlighted fields before saving.');
      return;
    }
    setSavingRules(true);
    try {
      const changed = CATEGORIES.filter((category) => {
        const saved = rulesForType(category, rules);
        const draft = drafts[category];
        return (
          (parseAmount(draft.lateFeePerDay) ?? 0) !== saved.lateFeePerDay ||
          Number(draft.bufferDays) !== saved.bufferDays
        );
      });

      const batch = writeBatch(db);
      CATEGORIES.forEach((category) => {
        const draft = drafts[category];
        batch.set(
          doc(db, 'itemTypeRules', category),
          {
            type: category,
            lateFeePerDay: parseAmount(draft.lateFeePerDay) ?? 0,
            bufferDays: Number(draft.bufferDays),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
      });
      await batch.commit();
      setRuleEdits({});

      if (changed.length > 0) {
        void recordAudit({
          action: 'ruleChanged',
          actorRole: 'admin',
          targetLabel: changed.join(', '),
          summary: `Changed the late fee or buffer days for ${changed.join(', ')}.`,
        });
      }
      notify(
        'Rules saved',
        'New bookings use these late fees and buffer days. Bookings already taken keep the rule that applied when they were made.',
      );
    } catch (error) {
      console.error('Could not save the clothing type rules:', error);
      notify('Not saved', 'We could not save these rules. Please try again.');
    } finally {
      setSavingRules(false);
    }
  };

  if (loading) return <Loading fullScreen message="Loading shop settings…" />;

  return (
    <Screen contained>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <AdminHeader
          active="settings"
          title="Shop settings"
          subtitle="The storefront details and the rules that drive late fees and availability."
        />

        {shops.length === 0 ? (
          <EmptyState
            icon="storefront-outline"
            title="No shop account yet"
            description="Create a shop account under Staff first, then its settings appear here."
          />
        ) : (
          <>
            {shops.length > 1 ? (
              <Select
                label="Shop account"
                options={shops.map((shop) => ({
                  value: shop.id,
                  label: shop.shopName?.trim() || shop.email || shop.id,
                }))}
                value={selected?.id ?? null}
                onChange={setChosenId}
              />
            ) : null}

            <Card style={styles.card}>
              <Text style={styles.cardTitle}>Storefront</Text>
              <TextField
                label="Shop name"
                value={form.shopName}
                onChangeText={(value) => setShopDraft({ ...form, shopName: value })}
                placeholder="Rentify"
              />
              <TextField
                label="Deposit policy"
                value={form.depositPolicy}
                onChangeText={(value) => setShopDraft({ ...form, depositPolicy: value })}
                multiline
                textAlignVertical="top"
                placeholder="What the deposit covers and when it is returned."
                style={styles.policyInput}
              />
              <Text style={styles.note}>
                Customers read both of these on the item page before they book.
              </Text>
              <Button title="Save storefront" loading={savingShop} onPress={() => void saveShop()} />
            </Card>

            <Text style={styles.sectionTitle}>Rules per clothing type</Text>
            <Text style={styles.sectionNote}>
              The daily late fee and the cleaning days held after each rental. Buffer days block
              the item automatically, so it cannot be booked again too soon.
            </Text>

            {CATEGORIES.map((category) => {
              const draft = drafts[category];
              const problem = ruleProblems[category];
              const buffer = Number(draft.bufferDays);
              return (
                <Card key={category} style={styles.card}>
                  <Text style={styles.cardTitle}>{category}</Text>
                  <View style={styles.fields}>
                    <TextField
                      label="Late fee per day"
                      value={draft.lateFeePerDay}
                      onChangeText={(value) =>
                        setRuleEdits((current) => ({
                          ...current,
                          [category]: { ...current[category], lateFeePerDay: value },
                        }))
                      }
                      keyboardType="numeric"
                      placeholder={String(DEFAULT_TYPE_RULES.lateFeePerDay)}
                      style={styles.field}
                    />
                    <TextField
                      label="Buffer days after return"
                      value={draft.bufferDays}
                      onChangeText={(value) =>
                        setRuleEdits((current) => ({
                          ...current,
                          [category]: { ...current[category], bufferDays: value },
                        }))
                      }
                      keyboardType="number-pad"
                      placeholder={String(DEFAULT_TYPE_RULES.bufferDays)}
                      style={styles.field}
                    />
                  </View>
                  {problem ? (
                    <Text style={styles.problem}>{problem}</Text>
                  ) : (
                    <Text style={styles.note}>
                      {formatPesoPerDay(parseAmount(draft.lateFeePerDay) ?? 0)} late ·{' '}
                      {buffer === 0
                        ? 'available again the next day'
                        : `${buffer} cleaning day${buffer === 1 ? '' : 's'} held`}
                    </Text>
                  )}
                </Card>
              );
            })}

            <Button
              title="Save rules"
              loading={savingRules}
              disabled={hasRuleProblems}
              onPress={() => void saveRules()}
            />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  card: { gap: spacing.md },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  policyInput: { minHeight: 84, paddingTop: 11 },
  note: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '700', marginTop: spacing.sm },
  sectionNote: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  fields: { flexDirection: 'row', gap: spacing.md },
  field: { flex: 1 },
  problem: { color: colors.danger, fontSize: 12 },
});
