import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import type { Href } from 'expo-router';
import { doc, onSnapshot } from 'firebase/firestore';

import { auth, db } from '../../../firebaseConfig';
import { notify, showAlert } from '@/components/ui/alert-host';
import { PaymentNote } from '@/components/payment-note';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DateField } from '@/components/ui/DateField';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { colors } from '@/constants/rentify-theme';
import { categoryLabel } from '@/domain/categories';
import {
  createBooking,
  InvalidBookingError,
  UnavailableError,
} from '@/domain/bookings';
import { formatPeso, formatPesoPerDay } from '@/domain/money';
import {
  RETURN_GRACE_DAYS,
  rentalDays,
  returnDeadline,
  rulesForType,
} from '@/domain/rules';
import { formatDisplayDate, isValidDateKey } from '@/domain/dates';
import { useAuthUser } from '@/hooks/use-auth-user';
import { useShopPolicies } from '@/hooks/use-shop-policies';
import { useTypeRules } from '@/hooks/use-type-rules';
import type { Item } from '@/types';

export default function BookingScreen() {
  const { itemId } = useLocalSearchParams<{ itemId: string }>();
  const user = useAuthUser();
  const { rules: typeRules } = useTypeRules();
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [role, setRole] = useState<string | null>(null);
  const [roleLoading, setRoleLoading] = useState(true);
  const [item, setItem] = useState<Item | null>(null);
  // Nothing to load without an id, so do not start in a loading state.
  const [itemLoading, setItemLoading] = useState(Boolean(itemId));
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const shopPolicies = useShopPolicies(item?.shopId);

  useEffect(() => {
    // Keyed on the account so the listener closes when it changes.
    if (!user) return;
    return onSnapshot(
      doc(db, 'users', user.uid),
      (snapshot) => {
        const accountRole = snapshot.data()?.role;
        setRole(typeof accountRole === 'string' ? accountRole : null);
        setRoleLoading(false);
      },
      (error) => {
        console.error('Could not verify booking access:', error);
        setRoleLoading(false);
        setLoadError(true);
      },
    );
  }, [user, reloadCount]);

  useEffect(() => {
    if (!itemId) return;
    return onSnapshot(
      doc(db, 'items', itemId),
      (snapshot) => {
        setItem(snapshot.exists() ? ({ id: snapshot.id, ...snapshot.data() } as Item) : null);
        setItemLoading(false);
        setLoadError(false);
      },
      (error) => {
        console.error('Could not load the rental item:', error);
        setItemLoading(false);
        setLoadError(true);
      },
    );
  }, [itemId, reloadCount]);

  const retry = () => {
    setRoleLoading(true);
    setItemLoading(true);
    setLoadError(false);
    setReloadCount((count) => count + 1);
  };

  const rules = rulesForType(item?.type, typeRules);
  const datesReady = isValidDateKey(startDate) && isValidDateKey(endDate) && startDate <= endDate;
  const days = datesReady ? rentalDays(startDate, endDate) : 0;
  const rentalTotal = days * (item?.price ?? 0);

  const requestBooking = async () => {
    const user = auth.currentUser;
    if (!user) {
      notify('Sign in required', 'Sign in to request a booking.');
      return;
    }
    if (role !== 'customer') {
      notify('Customer account required', 'Only customers can request bookings.');
      return;
    }
    if (!itemId || !item) {
      notify('Booking unavailable', 'This rental item could not be identified.');
      return;
    }
    // Same reason as the cart: a request with no shop on it never reaches
    // anyone's queue, because the shop lists its requests by shopId.
    if (!item.shopId) {
      notify(
        'This piece is not linked to a shop',
        'We cannot send the request because no shop owns this listing yet. Please contact the shop so they can fix it.',
      );
      return;
    }

    setSaving(true);
    try {
      // The same transaction the cart and the walk-in form use, so the
      // availability rules cannot differ between entry points.
      await createBooking({
        userId: user.uid,
        shopId: item.shopId,
        customerName: user.displayName || user.email || 'Customer',
        startDate,
        endDate,
        source: 'online',
        typeRules,
        lines: [
          {
            itemId,
            name: item.name,
            type: typeof item.type === 'string' ? item.type : '',
            price: item.price,
            deposit: item.deposit,
            size: item.size ?? '',
            photoUrl: item.photoUrl,
            setPieces: item.setPieces,
          },
        ],
      });
      await showAlert(
        'Request sent',
        'Your booking stays pending until the shop confirms it.',
        [{ label: 'View my bookings' }],
      );
      router.replace('/(tabs)/(customer)/bookings' as Href);
    } catch (error) {
      if (error instanceof InvalidBookingError) {
        notify('Check your dates', error.message);
        return;
      }
      if (error instanceof UnavailableError) {
        notify('Dates unavailable', error.message);
        return;
      }
      console.error('Could not request booking:', error);
      notify('Booking not saved', 'We could not submit your request. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  if (roleLoading || itemLoading) {
    return (
      <Screen style={styles.centered}>
        <Loading message="Loading this rental…" />
      </Screen>
    );
  }
  if (loadError) {
    return (
      <Screen style={styles.centered}>
        <ErrorState
          title="Booking unavailable"
          message="We could not load this rental. Check your connection and try again."
          onRetry={retry}
        />
      </Screen>
    );
  }
  if (role === 'shop') {
    return <Redirect href={'/(tabs)/(shop)/dashboard' as Href} />;
  }
  if (role !== 'customer') {
    return (
      <Screen style={styles.centered}>
        <Text style={styles.note}>A customer account is required to request a booking.</Text>
      </Screen>
    );
  }
  if (!item) {
    return (
      <Screen style={styles.centered}>
        <ErrorState
          title="Rental not found"
          message="This item may have been removed from the catalog."
        />
      </Screen>
    );
  }

  return (
    <Screen style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Choose your dates</Text>
        <Text style={styles.subtitle}>
          Send a request for this rental. It stays pending until the shop confirms.
        </Text>

        <Card style={styles.itemCard}>
          <Text style={styles.itemName}>{item.name}</Text>
          <Text style={styles.itemMeta}>
            {categoryLabel(item.type)} · {formatPeso(item.price)}/day
          </Text>
        </Card>

        <Card style={styles.form}>
          <DateField label="Pickup date" value={startDate} onChangeText={setStartDate} />
          <DateField label="Return date" value={endDate} onChangeText={setEndDate} />

          {datesReady ? (
            <View style={styles.summary}>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>
                  Rental ({days} day{days === 1 ? '' : 's'})
                </Text>
                <Text style={styles.summaryValue}>{formatPeso(rentalTotal)}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Deposit at pickup</Text>
                <Text style={styles.summaryValue}>{formatPeso(item.deposit)}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Free return window</Text>
                <Text style={styles.summaryValue}>
                  until {formatDisplayDate(returnDeadline(endDate))}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Late fee after that</Text>
                <Text style={styles.summaryValue}>{formatPesoPerDay(rules.lateFeePerDay)}</Text>
              </View>
            </View>
          ) : null}

          <PaymentNote
            paymentDetails={shopPolicies.paymentDetails}
            depositPolicy={shopPolicies.depositPolicy}
            style={styles.paymentNote}
          />

          <Text style={styles.note}>
            You have {RETURN_GRACE_DAYS} days after your return date to bring it back for free.
            Dates are checked against existing reservations and cleaning days before your
            request is saved.
          </Text>
          <Button
            title="Send booking request"
            loading={saving}
            disabled={!datesReady}
            onPress={requestBooking}
          />
        </Card>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: 18,
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingTop: 26,
    paddingBottom: 28,
    gap: 8,
  },
  title: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '800',
  },
  subtitle: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
    marginBottom: 12,
  },
  itemCard: {
    gap: 4,
    marginBottom: 12,
  },
  itemName: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  itemMeta: {
    color: colors.muted,
    fontSize: 13,
  },
  form: {
    gap: 17,
  },
  summary: {
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 14,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  summaryLabel: {
    color: colors.muted,
    fontSize: 13,
  },
  summaryValue: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  paymentNote: {
    marginTop: 4,
  },
  note: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
  },
});
