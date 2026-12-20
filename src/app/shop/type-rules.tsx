import { useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { deleteDoc, doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';

import { db } from '../../../firebaseConfig';
import { confirmAction, notify } from '@/components/ui/alert-host';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { colors, radius, spacing } from '@/constants/rentify-theme';
import { CATEGORIES, CATEGORY_ICONS, CATEGORY_IMAGES } from '@/domain/categories';
import type { Category } from '@/domain/categories';
import { formatPesoPerDay, parseAmount } from '@/domain/money';
import { DEFAULT_TYPE_RULES, rulesForType } from '@/domain/rules';
import { useCategoryCovers } from '@/hooks/use-category-covers';
import { useTypeRules } from '@/hooks/use-type-rules';
import { recordAudit } from '@/lib/audit';
import { pickCompressedPhoto } from '@/lib/photos';
import { Ionicons } from '@expo/vector-icons';

interface DraftRule {
  lateFeePerDay: string;
  bufferDays: string;
}

type Drafts = Record<Category, DraftRule>;

export default function ShopTypeRulesScreen() {
  const [reloadCount, setReloadCount] = useState(0);
  const { rules, loading, error } = useTypeRules(reloadCount);
  // Only edited fields are held in state; everything else reads through from
  // the saved rules, so a live update cannot stamp on an edit in progress.
  const [edits, setEdits] = useState<Partial<Record<Category, Partial<DraftRule>>>>({});
  const [saving, setSaving] = useState(false);
  const covers = useCategoryCovers();
  const [pickingFor, setPickingFor] = useState<Category | null>(null);

  const drafts = useMemo(
    () =>
      CATEGORIES.reduce((next, category) => {
        const saved = rulesForType(category, rules);
        next[category] = {
          lateFeePerDay: edits[category]?.lateFeePerDay ?? String(saved.lateFeePerDay),
          bufferDays: edits[category]?.bufferDays ?? String(saved.bufferDays),
        };
        return next;
      }, {} as Drafts),
    [rules, edits],
  );

  const problems = useMemo(() => {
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

  const hasProblems = Object.keys(problems).length > 0;

  const update = (category: Category, field: keyof DraftRule, value: string) => {
    setEdits((current) => ({
      ...current,
      [category]: { ...current[category], [field]: value },
    }));
  };

  /**
   * Cover photos are written on their own as soon as one is picked, rather
   * than waiting for Save. Choosing a photo is already a deliberate act, and
   * keeping the picture out of the rules batch means a slow upload cannot
   * hold up a late-fee change.
   */
  const chooseCover = async (category: Category, source: 'library' | 'camera') => {
    setPickingFor(category);
    const result = await pickCompressedPhoto(source, 'categoryCover');
    setPickingFor(null);
    if (result.status === 'cancelled') return;
    if (result.status !== 'ok') {
      notify(
        result.status === 'denied' ? 'Photo access needed' : 'Photo unavailable',
        result.message,
      );
      return;
    }
    try {
      await setDoc(doc(db, 'categoryCovers', category), {
        type: category,
        photoUrl: result.dataUrl,
        updatedAt: serverTimestamp(),
      });
      void recordAudit({
        action: 'contentEdited',
        actorRole: 'shop',
        targetLabel: category,
        summary: `Changed the ${category} photo on the customer home.`,
      });
    } catch (photoError) {
      console.error('Could not save the category cover photo:', photoError);
      notify('Photo not saved', 'Please check your connection and try again.');
    }
  };

  const removeCover = async (category: Category) => {
    const confirmed = await confirmAction(
      `Remove your ${category} photo?`,
      'The picture that comes with Rentify will show on the customer home instead.',
      { confirmLabel: 'Remove photo', destructive: true },
    );
    if (!confirmed) return;
    try {
      await deleteDoc(doc(db, 'categoryCovers', category));
    } catch (photoError) {
      console.error('Could not remove the category cover photo:', photoError);
      notify('Photo not removed', 'Please check your connection and try again.');
    }
  };

  const save = async () => {
    if (hasProblems) {
      notify('Check the rules', 'Fix the highlighted fields before saving.');
      return;
    }
    setSaving(true);
    try {
      // Captured before the write so the log can name what actually moved.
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
      setEdits({});
      if (changed.length > 0) {
        void recordAudit({
          action: 'ruleChanged',
          actorRole: 'shop',
          targetLabel: changed.join(', '),
          summary: `Changed the late fee or buffer days for ${changed.join(', ')}.`,
        });
      }
      notify(
        'Rules saved',
        'New bookings will use these late fees and buffer days. Bookings already taken keep the rule that applied when they were made.',
      );
    } catch (saveError) {
      console.error('Could not save clothing type rules:', saveError);
      notify('Rules not saved', 'Please check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <Screen style={styles.centered}>
        <Loading message="Loading your rules…" />
      </Screen>
    );
  }

  if (error) {
    return (
      <Screen style={styles.centered}>
        <ErrorState
          title="Rules unavailable"
          message="We could not load your clothing type rules."
          onRetry={() => setReloadCount((count) => count + 1)}
        />
      </Screen>
    );
  }

  return (
    <Screen style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Rules per clothing type</Text>
        <Text style={styles.subtitle}>
          Set the photo customers see on the home screen, the daily late fee, and how many
          cleaning days each type needs after a rental. Buffer days are held automatically,
          so the item cannot be booked again too soon.
        </Text>

        {CATEGORIES.map((category) => {
          const draft = drafts[category];
          const problem = problems[category];
          const buffer = Number(draft.bufferDays);
          return (
            <Card key={category} style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.iconCircle}>
                  <Ionicons name={CATEGORY_ICONS[category]} size={20} color={colors.primaryDark} />
                </View>
                <Text style={styles.categoryName}>{category}</Text>
              </View>

              <View style={styles.cover}>
                <Image
                  source={
                    covers[category] ? { uri: covers[category] } : CATEGORY_IMAGES[category]
                  }
                  style={styles.coverImage}
                  resizeMode="cover"
                  accessibilityIgnoresInvertColors
                />
                <View style={styles.coverSide}>
                  <Text style={styles.coverHint}>
                    {covers[category]
                      ? 'Your photo, on the customer home.'
                      : 'The photo Rentify ships with. Upload your own to replace it.'}
                  </Text>
                  <View style={styles.coverButtons}>
                    <Button
                      title="Library"
                      icon="image-outline"
                      variant="secondary"
                      disabled={pickingFor !== null}
                      loading={pickingFor === category}
                      onPress={() => void chooseCover(category, 'library')}
                      style={styles.coverButton}
                    />
                    <Button
                      title="Camera"
                      icon="camera-outline"
                      variant="secondary"
                      disabled={pickingFor !== null}
                      onPress={() => void chooseCover(category, 'camera')}
                      style={styles.coverButton}
                    />
                  </View>
                  {covers[category] ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void removeCover(category)}
                      hitSlop={6}
                    >
                      <Text style={styles.coverRemove}>Remove my photo</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>

              <View style={styles.fields}>
                <TextField
                  label="Late fee per day"
                  value={draft.lateFeePerDay}
                  onChangeText={(value) => update(category, 'lateFeePerDay', value)}
                  keyboardType="numeric"
                  placeholder={String(DEFAULT_TYPE_RULES.lateFeePerDay)}
                  style={styles.field}
                />
                <TextField
                  label="Buffer days after return"
                  value={draft.bufferDays}
                  onChangeText={(value) => update(category, 'bufferDays', value)}
                  keyboardType="number-pad"
                  placeholder={String(DEFAULT_TYPE_RULES.bufferDays)}
                  style={styles.field}
                />
              </View>

              {problem ? (
                <Text style={styles.problem}>{problem}</Text>
              ) : (
                <Text style={styles.summary}>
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
          loading={saving}
          disabled={hasProblems}
          onPress={save}
          style={styles.save}
        />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 18 },
  centered: { alignItems: 'center', justifyContent: 'center' },
  content: { paddingTop: spacing.xl, paddingBottom: spacing.xxl, gap: spacing.md },
  title: { color: colors.text, fontSize: 24, fontWeight: '800' },
  subtitle: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: spacing.xs,
  },
  card: { gap: spacing.md },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.peach,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryName: { color: colors.text, fontSize: 16, fontWeight: '700' },
  cover: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  coverImage: {
    width: 96,
    height: 72,
    borderRadius: radius.sharp,
    backgroundColor: colors.peach,
  },
  coverSide: { flex: 1, gap: spacing.xs },
  coverHint: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  coverButtons: { flexDirection: 'row', gap: spacing.sm },
  coverButton: { flex: 1 },
  coverRemove: { color: colors.danger, fontSize: 11, fontWeight: '700' },
  fields: { flexDirection: 'row', gap: spacing.md },
  field: { flex: 1 },
  summary: { color: colors.muted, fontSize: 12 },
  problem: { color: colors.danger, fontSize: 12 },
  save: { marginTop: spacing.sm },
});
