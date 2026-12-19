/**
 * Admin content management for the three help pages.
 *
 * Saving writes `content/{pageId}`, which the customer screens prefer over
 * the copy built into the app. Resetting deletes that document so the built-in
 * copy takes over again, which is why there is no way to save an empty page:
 * the reset button is the supported way back.
 */
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';

import { auth, db } from '../../../firebaseConfig';
import { AdminHeader } from '@/components/admin-header';
import { confirmAction, notify } from '@/components/ui/alert-host';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { Select } from '@/components/ui/Select';
import { TextField } from '@/components/ui/TextField';
import { colors, spacing } from '@/constants/rentify-theme';
import {
  CONTENT_PAGE_IDS,
  CONTENT_PAGE_TITLES,
  DEFAULT_CONTENT,
  resolveContent,
} from '@/domain/content';
import type { ContentPageId } from '@/domain/content';
import { recordAudit } from '@/lib/audit';
import type { ContentPage, ContentSection } from '@/types';

const PAGE_OPTIONS = CONTENT_PAGE_IDS.map((id) => ({
  value: id,
  label: CONTENT_PAGE_TITLES[id],
}));

/** The page being edited, tagged with which page it was loaded from. */
interface Draft {
  pageId: ContentPageId;
  intro: string;
  sections: ContentSection[];
  usingDefault: boolean;
}

export default function AdminContentScreen() {
  const [pageId, setPageId] = useState<ContentPageId>('faq');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);

  // The draft carries its own page id, so "still loading" is simply a draft
  // that belongs to a different page than the one selected.
  const loading = draft?.pageId !== pageId;
  const intro = draft?.intro ?? '';
  const sections = draft?.sections ?? [];
  const usingDefault = draft?.usingDefault ?? true;

  // Read once per page rather than subscribing, so a save elsewhere cannot
  // wipe out what the admin is part-way through typing.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const snapshot = await getDoc(doc(db, 'content', pageId));
        if (cancelled) return;
        const resolved = resolveContent(
          pageId,
          snapshot.data() as Partial<ContentPage> | undefined,
        );
        setDraft({ pageId, ...resolved, usingDefault: !snapshot.exists() });
      } catch (error) {
        if (cancelled) return;
        console.error('Could not load the help page for editing:', error);
        setDraft({ pageId, ...DEFAULT_CONTENT[pageId], usingDefault: true });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pageId]);

  const setIntro = (value: string) => {
    setDraft((current) => (current ? { ...current, intro: value } : current));
  };

  const setSections = (next: (current: ContentSection[]) => ContentSection[]) => {
    setDraft((current) => (current ? { ...current, sections: next(current.sections) } : current));
  };

  const updateSection = (index: number, field: keyof ContentSection, value: string) => {
    setSections((current) =>
      current.map((section, position) =>
        position === index ? { ...section, [field]: value } : section,
      ),
    );
  };

  const moveSection = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= sections.length) return;
    setSections((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const save = async () => {
    const user = auth.currentUser;
    if (!user) {
      notify('Sign in required', 'Sign in again before saving.');
      return;
    }
    const cleaned = sections
      .map((section) => ({ heading: section.heading.trim(), body: section.body.trim() }))
      .filter((section) => section.heading || section.body);
    if (!intro.trim() || cleaned.length === 0) {
      notify(
        'Nothing to save',
        'A page needs an introduction and at least one section. Use Reset to go back to the built-in text.',
      );
      return;
    }

    setSaving(true);
    try {
      await setDoc(doc(db, 'content', pageId), {
        intro: intro.trim(),
        sections: cleaned,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      setDraft({ pageId, intro: intro.trim(), sections: cleaned, usingDefault: false });
      void recordAudit({
        action: 'contentEdited',
        actorRole: 'admin',
        targetId: pageId,
        targetLabel: CONTENT_PAGE_TITLES[pageId],
        summary: `Edited the ${CONTENT_PAGE_TITLES[pageId]} page.`,
      });
      notify('Page saved', 'Customers see the new text straight away.');
    } catch (error) {
      console.error('Could not save the help page:', error);
      notify('Not saved', 'We could not save this page. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    const confirmed = await confirmAction(
      'Reset to the built-in text?',
      `Your edits to ${CONTENT_PAGE_TITLES[pageId]} will be discarded and the version that ships with the app will be shown again.`,
      { confirmLabel: 'Reset', destructive: true },
    );
    if (!confirmed) return;

    setResetting(true);
    try {
      await deleteDoc(doc(db, 'content', pageId));
      setDraft({ pageId, ...DEFAULT_CONTENT[pageId], usingDefault: true });
      void recordAudit({
        action: 'contentEdited',
        actorRole: 'admin',
        targetId: pageId,
        targetLabel: CONTENT_PAGE_TITLES[pageId],
        summary: `Reset the ${CONTENT_PAGE_TITLES[pageId]} page to the built-in text.`,
      });
      notify('Page reset', 'The built-in text is showing again.');
    } catch (error) {
      console.error('Could not reset the help page:', error);
      notify('Not reset', 'We could not reset this page. Please try again.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <Screen contained>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <AdminHeader
          active="content"
          title="Content"
          subtitle="The text customers read on FAQ, How It Works and Book A Fitting."
        />

        <Select horizontal options={PAGE_OPTIONS} value={pageId} onChange={setPageId} />

        {loading ? (
          <Loading message="Loading the page…" />
        ) : (
          <>
            <Text style={styles.status}>
              {usingDefault
                ? 'This page is showing the text built into the app. Saving replaces it.'
                : 'This page has been edited. Reset puts the built-in text back.'}
            </Text>

            <Card style={styles.card}>
              <TextField
                label="Introduction"
                value={intro}
                onChangeText={setIntro}
                multiline
                textAlignVertical="top"
                editable={!saving}
                style={styles.introInput}
              />
            </Card>

            {sections.map((section, index) => (
              <Card key={index} style={styles.card}>
                <View style={styles.sectionHead}>
                  <Text style={styles.sectionNumber}>
                    SECTION {String(index + 1).padStart(2, '0')}
                  </Text>
                  <View style={styles.sectionTools}>
                    <IconButton
                      icon="arrow-up"
                      label="Move this section up"
                      disabled={index === 0}
                      onPress={() => moveSection(index, -1)}
                    />
                    <IconButton
                      icon="arrow-down"
                      label="Move this section down"
                      disabled={index === sections.length - 1}
                      onPress={() => moveSection(index, 1)}
                    />
                    <IconButton
                      icon="trash-outline"
                      label="Remove this section"
                      tone="danger"
                      onPress={() =>
                        setSections((current) =>
                          current.filter((_, position) => position !== index),
                        )
                      }
                    />
                  </View>
                </View>
                <TextField
                  label="Heading"
                  value={section.heading}
                  onChangeText={(value) => updateSection(index, 'heading', value)}
                  editable={!saving}
                />
                <TextField
                  label="Body"
                  value={section.body}
                  onChangeText={(value) => updateSection(index, 'body', value)}
                  multiline
                  textAlignVertical="top"
                  editable={!saving}
                  style={styles.bodyInput}
                />
              </Card>
            ))}

            <Button
              title="Add a section"
              variant="secondary"
              icon="add"
              onPress={() => setSections((current) => [...current, { heading: '', body: '' }])}
            />
            <Button title="Save page" loading={saving} onPress={() => void save()} />
            <Button
              title="Reset to the built-in text"
              variant="secondary"
              loading={resetting}
              disabled={usingDefault}
              onPress={() => void reset()}
            />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

interface IconButtonProps {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  disabled?: boolean;
  tone?: 'default' | 'danger';
  onPress: () => void;
}

function IconButton({ icon, label, disabled = false, tone = 'default', onPress }: IconButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={[styles.iconButton, disabled && styles.iconButtonDisabled]}
    >
      <Ionicons
        name={icon}
        size={16}
        color={tone === 'danger' ? colors.danger : colors.text}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  status: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  card: { gap: spacing.md },
  introInput: { minHeight: 84, paddingTop: 11 },
  bodyInput: { minHeight: 104, paddingTop: 11 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sectionNumber: { color: colors.primaryDark, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  sectionTools: { flexDirection: 'row', gap: 4 },
  iconButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  iconButtonDisabled: { opacity: 0.35 },
});
