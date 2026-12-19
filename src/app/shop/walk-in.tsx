/**
 * Walk-in booking taken at the counter.
 *
 * The form itself lives in `WalkInForm`, because the calendar takes walk-ins
 * on the same page as its grid. This screen is the route staff reach from the
 * status board when they are not looking at the calendar.
 */
import { ScrollView, StyleSheet, Text } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { WalkInForm } from '@/components/walk-in-form';
import { colors, spacing } from '@/constants/rentify-theme';
import { isValidDateKey, todayKey } from '@/domain/dates';
import { useShopItems } from '@/hooks/use-shop-items';
import { useTypeRules } from '@/hooks/use-type-rules';

export default function WalkInBookingScreen() {
  const params = useLocalSearchParams<{ date?: string; item?: string }>();
  const { rules: typeRules, loading: rulesLoading } = useTypeRules();
  const { items, loading: itemsLoading, error: itemsError, retry } = useShopItems();

  const initialDate = isValidDateKey(params.date) ? params.date : todayKey();

  if (itemsLoading || rulesLoading) {
    return <Loading fullScreen message="Loading the catalog…" />;
  }

  if (itemsError) {
    return (
      <ErrorState
        fullScreen
        title="Catalog unavailable"
        message="We could not load your items. Check your connection and try again."
        onRetry={retry}
      />
    );
  }

  return (
    <Screen contained>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Text style={styles.intro}>
          Taken at the counter. It lands on the same calendar as online reservations and is
          confirmed straight away.
        </Text>
        <WalkInForm
          items={items}
          typeRules={typeRules}
          initialItemId={params.item ?? null}
          initialStartDate={initialDate}
          onCreated={(bookingId) => router.replace(`/shop/booking-details/${bookingId}`)}
        />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.lg },
  intro: { color: colors.muted, fontSize: 12, lineHeight: 18 },
});
