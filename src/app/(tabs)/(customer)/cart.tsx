import { useEffect, useMemo, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { deleteDoc, doc, onSnapshot, setDoc } from 'firebase/firestore';

import { db } from '../../../../firebaseConfig';
import { notify, showAlert } from '@/components/ui/alert-host';
import { PaymentNote } from '@/components/payment-note';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DateField } from '@/components/ui/DateField';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { colors, radius } from '@/constants/rentify-theme';
import {
  createBooking,
  InvalidBookingError,
  UnavailableError,
} from '@/domain/bookings';
import { isValidDateKey } from '@/domain/dates';
import { formatPeso } from '@/domain/money';
import { rentalDays as countRentalDays } from '@/domain/rules';
import { useAuthUser } from '@/hooks/use-auth-user';
import { useShopPolicies } from '@/hooks/use-shop-policies';
import { useTypeRules } from '@/hooks/use-type-rules';
import type { CartItem } from '@/types';


export default function CartScreen() {
  const user = useAuthUser();
  const { rules: typeRules } = useTypeRules();
  const [items, setItems] = useState<CartItem[]>([]);
  /**
   * The pieces the customer has unticked, held as the exceptions rather than
   * the selection. Anything added to the cart then arrives ticked, and an id
   * left behind by a piece that has since gone does nothing.
   */
  const [excluded, setExcluded] = useState<string[]>([]);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      doc(db, 'carts', user.uid),
      (snapshot) => {
        const lines = snapshot.data()?.items;
        setItems(Array.isArray(lines) ? (lines as CartItem[]) : []);
        setLoading(false);
        setLoadError(false);
      },
      (error) => {
        console.error('Could not load cart:', error);
        setLoading(false);
        setLoadError(true);
      },
    );
  }, [user, reloadCount]);

  const rentalDays = useMemo(() => {
    if (!isValidDateKey(startDate) || !isValidDateKey(endDate) || startDate > endDate) {
      return 1;
    }
    return countRentalDays(startDate, endDate);
  }, [endDate, startDate]);

  const selected = useMemo(
    () => items.filter((item) => !excluded.includes(item.itemId)),
    [excluded, items],
  );
  const allSelected = items.length > 0 && selected.length === items.length;

  const toggleItem = (itemId: string) => {
    setExcluded((current) =>
      current.includes(itemId)
        ? current.filter((id) => id !== itemId)
        : [...current, itemId],
    );
  };

  const toggleAll = () => {
    setExcluded(allSelected ? items.map((item) => item.itemId) : []);
  };

  // Falls back to the cart's first piece so the payment instructions stay put
  // while the customer is still deciding what to tick.
  const shopPolicies = useShopPolicies(selected[0]?.shopId ?? items[0]?.shopId);

  const rentalSubtotal = useMemo(
    () => selected.reduce((total, item) => total + item.price * rentalDays, 0),
    [selected, rentalDays],
  );
  const depositTotal = useMemo(
    () => selected.reduce((total, item) => total + (item.deposit ?? 0), 0),
    [selected],
  );

  const persistRentalDates = async () => {
    if (!user || items.length === 0) return;
    const hasValidRange =
      isValidDateKey(startDate) && isValidDateKey(endDate) && startDate <= endDate;
    const days = hasValidRange ? countRentalDays(startDate, endDate) : 1;
    const datedItems = items.map((item) => ({ ...item, startDate, endDate }));

    try {
      await setDoc(
        doc(db, 'carts', user.uid),
        {
          userId: user.uid,
          items: datedItems,
          total: datedItems.reduce(
            (total, item) => total + item.price * days + (item.deposit ?? 0),
            0,
          ),
        },
        { merge: true },
      );
    } catch (error) {
      console.error('Could not save rental dates:', error);
      notify('Dates not saved', 'We could not save your rental dates.');
    }
  };

  const writeCart = async (nextItems: CartItem[]) => {
    if (!user) return;
    if (nextItems.length === 0) {
      await deleteDoc(doc(db, 'carts', user.uid));
      return;
    }
    await setDoc(
      doc(db, 'carts', user.uid),
      {
        userId: user.uid,
        items: nextItems,
        total: nextItems.reduce(
          (total, item) => total + item.price * rentalDays + (item.deposit ?? 0),
          0,
        ),
      },
      { merge: true },
    );
  };

  const removeItem = async (itemId: string) => {
    if (!user) return;
    try {
      await writeCart(items.filter((item) => item.itemId !== itemId));
    } catch (error) {
      console.error('Could not remove item from cart:', error);
      notify('Item not removed', 'Please try again.');
    }
  };

  const checkout = async () => {
    if (!user) {
      notify('Sign in required', 'Sign in to check out.');
      return;
    }
    if (selected.length === 0) return;

    // A piece with no shop on it used to check out with an empty shopId,
    // which filed a request no dashboard could ever list: the shop reads its
    // queue by shopId, so the booking simply vanished. Better to stop here
    // and say so than to take a request nobody will see.
    const shopId = selected[0].shopId;
    if (!shopId) {
      notify(
        'This piece is not linked to a shop',
        'We cannot send the request because no shop owns this listing yet. Please contact the shop so they can fix it.',
      );
      return;
    }

    // One booking belongs to one shop, so a tick list spanning two of them
    // would file the second shop's pieces under the first.
    if (selected.some((item) => item.shopId !== shopId)) {
      notify(
        'One shop at a time',
        'Tick pieces from a single shop, send that request, then check out the rest.',
      );
      return;
    }

    setSaving(true);
    try {
      // createBooking owns date validation, availability and the rules
      // snapshot, so the website, the app and the walk-in form agree.
      await createBooking({
        userId: user.uid,
        shopId,
        customerName: user.displayName || user.email || 'Customer',
        startDate,
        endDate,
        source: 'online',
        typeRules,
        lines: selected.map((item) => ({
          itemId: item.itemId,
          name: item.name,
          type: item.type ?? '',
          price: item.price,
          deposit: item.deposit,
          size: item.size,
          photoUrl: item.photoUrl,
          setPieces: item.setPieces,
        })),
      });
      // Only what was ticked has been requested; the rest stays in the cart.
      const kept = items.filter((item) => excluded.includes(item.itemId));
      await writeCart(kept);
      setExcluded([]);

      await showAlert(
        'Booking requested',
        kept.length === 0
          ? 'Your rental request has been sent to the shop. It stays pending until they confirm it.'
          : `Your request for ${selected.length} piece${selected.length === 1 ? '' : 's'} has been sent to the shop. The rest is still in your cart.`,
        [{ label: 'View my bookings' }],
      );
      router.replace('/(tabs)/(customer)/bookings' as Href);
      return;
    } catch (error) {
      if (error instanceof InvalidBookingError) {
        notify('Check your dates', error.message);
        return;
      }
      if (error instanceof UnavailableError) {
        notify('Dates no longer available', error.message);
        return;
      }
      console.error('Could not check out cart:', error);
      notify('Checkout failed', 'Your cart was not submitted. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen style={styles.screen}>
      <FlatList
        data={items}
        keyExtractor={(item) => item.itemId}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.eyebrow}>YOUR PICKS</Text>
            <Text style={styles.title}>Shopping cart</Text>
            <Text style={styles.subtitle}>
              Tick what you want to rent, then choose dates to see your total.
            </Text>
            {items.length > 0 && !loading ? (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: allSelected }}
                accessibilityLabel="Select every piece in the cart"
                onPress={toggleAll}
                style={styles.selectAll}
              >
                <View style={[styles.box, allSelected && styles.boxTicked]}>
                  {allSelected ? (
                    <Ionicons name="checkmark" size={15} color={colors.onPrimary} />
                  ) : null}
                </View>
                <Text style={styles.selectAllText}>
                  {selected.length} of {items.length} selected
                </Text>
              </Pressable>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <Loading message="Loading your cart…" />
          ) : loadError ? (
            <ErrorState
              title="Cart could not load"
              message="We could not load your cart. Check your connection and try again."
              onRetry={() => {
                setLoading(true);
                setLoadError(false);
                setReloadCount((count) => count + 1);
              }}
            />
          ) : (
            <EmptyState
              icon="cart-outline"
              title="Your cart is waiting"
              description="Add a rental from Browse and it will show up here."
            />
          )
        }
        renderItem={({ item }) => {
          const ticked = !excluded.includes(item.itemId);
          return (
          <Card style={[styles.cartCard, !ticked && styles.cartCardUnticked]}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: ticked }}
              accessibilityLabel={`Include ${item.name} in this checkout`}
              onPress={() => toggleItem(item.itemId)}
              style={styles.tick}
            >
              <View style={[styles.box, ticked && styles.boxTicked]}>
                {ticked ? (
                  <Ionicons name="checkmark" size={15} color={colors.onPrimary} />
                ) : null}
              </View>
            </Pressable>
            {item.photoUrl ? (
              <Image source={{ uri: item.photoUrl }} style={styles.thumbnail} />
            ) : (
              <View style={[styles.thumbnail, styles.thumbnailFallback]}>
                <Ionicons name="shirt-outline" size={25} color={colors.primaryDark} />
              </View>
            )}
            <View style={styles.itemInfo}>
              <Text style={styles.itemName} numberOfLines={1}>{item.name}</Text>
              <Text style={styles.itemDetail}>{item.size ? `Size ${item.size} · ` : ''}{formatPeso(item.price)} / day</Text>
              <Text style={styles.itemDetail}>Deposit {formatPeso(item.deposit ?? 0)}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove ${item.name} from cart`}
              onPress={() => removeItem(item.itemId)}
              style={styles.removeButton}
            >
              <Ionicons name="trash-outline" size={19} color={colors.danger} />
            </Pressable>
          </Card>
          );
        }}
        ListFooterComponent={
          items.length === 0 || loading ? undefined : (
            <View style={styles.checkoutSection}>
              <Text style={styles.sectionTitle}>Rental dates</Text>
              <Card style={styles.dateCard}>
                <DateField
                  label="Pickup date"
                  value={startDate}
                  onChangeText={setStartDate}
                  onBlur={() => void persistRentalDates()}
                />
                <DateField
                  label="Return date"
                  value={endDate}
                  onChangeText={setEndDate}
                  onBlur={() => void persistRentalDates()}
                />
              </Card>
              <Card style={styles.summaryCard}>
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Rental ({rentalDays} day{rentalDays === 1 ? '' : 's'})</Text>
                  <Text style={styles.totalValue}>{formatPeso(rentalSubtotal)}</Text>
                </View>
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Refundable deposits</Text>
                  <Text style={styles.totalValue}>{formatPeso(depositTotal)}</Text>
                </View>
                <View style={styles.divider} />
                <View style={styles.totalRow}>
                  <Text style={styles.grandLabel}>Total due</Text>
                  <Text style={styles.grandTotal}>{formatPeso(rentalSubtotal + depositTotal)}</Text>
                </View>
              </Card>
              <PaymentNote
                paymentDetails={shopPolicies.paymentDetails}
                depositPolicy={shopPolicies.depositPolicy}
              />
              <Button
                title={
                  selected.length > 0 && selected.length < items.length
                    ? `Checkout ${selected.length} of ${items.length}`
                    : 'Checkout'
                }
                icon="lock-closed-outline"
                loading={saving}
                disabled={selected.length === 0}
                onPress={checkout}
              />
              {selected.length === 0 ? (
                <Text style={styles.selectHint}>
                  Tick at least one piece to send a rental request.
                </Text>
              ) : null}
            </View>
          )
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: 17,
  },
  list: {
    flexGrow: 1,
    paddingTop: 20,
    paddingBottom: 24,
  },
  header: {
    marginBottom: 17,
  },
  eyebrow: {
    color: colors.primaryDark,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 5,
  },
  title: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '800',
  },
  subtitle: {
    color: colors.muted,
    fontSize: 13,
    marginTop: 4,
  },
  selectAll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minHeight: 44,
    marginTop: 8,
  },
  selectAllText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  cartCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    marginBottom: 10,
  },
  /** Unticked pieces stay readable but drop out of the eye's path. */
  cartCardUnticked: {
    opacity: 0.55,
  },
  tick: {
    width: 40,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -6,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: radius.sharp,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxTicked: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  selectHint: {
    color: colors.muted,
    fontSize: 12,
    textAlign: 'center',
  },
  thumbnail: {
    width: 68,
    height: 76,
    borderRadius: 12,
    backgroundColor: colors.lavender,
  },
  thumbnailFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemInfo: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 12,
    gap: 5,
  },
  itemName: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  itemDetail: {
    color: colors.muted,
    fontSize: 12,
  },
  removeButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF0F0',
  },
  checkoutSection: {
    gap: 12,
    marginTop: 9,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
  },
  dateCard: {
    gap: 14,
  },
  summaryCard: {
    gap: 13,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  totalLabel: {
    color: colors.muted,
    fontSize: 14,
  },
  totalValue: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
  },
  grandLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  grandTotal: {
    color: colors.primaryDark,
    fontSize: 19,
    fontWeight: '800',
  },
});
