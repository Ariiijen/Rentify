/**
 * Layout for the static help screens, so FAQ, How It Works and Book A Fitting
 * read as one set rather than three separately styled pages.
 */
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ReactNode } from 'react';

import { Card } from '@/components/ui/Card';
import { Screen } from '@/components/ui/Screen';
import { colors, spacing } from '@/constants/rentify-theme';

export interface InfoSection {
  heading: string;
  body: string;
}

interface InfoPageProps {
  intro: string;
  sections: InfoSection[];
  /** Anything that belongs under the sections, such as a call to action. */
  footer?: ReactNode;
}

export function InfoPage({ intro, sections, footer }: InfoPageProps) {
  return (
    <Screen contained>
      <ScrollView contentContainerStyle={styles.page}>
        <Text style={styles.intro}>{intro}</Text>
        {sections.map((section, index) => (
          <Card key={section.heading} style={styles.card}>
            <View style={styles.headingRow}>
              <Text style={styles.number}>{String(index + 1).padStart(2, '0')}</Text>
              <Text style={styles.heading}>{section.heading}</Text>
            </View>
            <Text style={styles.body}>{section.body}</Text>
          </Card>
        ))}
        {footer}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  intro: { color: colors.text, fontSize: 14, lineHeight: 21 },
  card: { gap: spacing.sm },
  headingRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  number: { color: colors.primaryDark, fontSize: 11, fontWeight: '800', letterSpacing: 0.8 },
  heading: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '700', lineHeight: 21 },
  body: { color: colors.muted, fontSize: 13, lineHeight: 20 },
});
