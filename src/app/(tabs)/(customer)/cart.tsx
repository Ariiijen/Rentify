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
import { TextField } from '@/components/ui/TextField';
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

/**
 * What the customer fills in for one gown. Each piece is rented on its own
 * terms, so the dates and the note belong to the line rather than to the cart.
 */
interface RentalForm {
  startDate: string;
  endDate: string;
  note: string;
}

const BLANK_FORM: RentalForm = { startDate: '', endDate: '', note: '' };

/** A range only counts once both ends read as dates and run the right way. */
function daysFor(form: RentalForm): number {
  if (!isValidDateKey(form.startDate) || !isValidDateKey(form.endDate)) return 1;
  if (form.startDate > form.endDate) return 1;
  return countRentalDays(form.startDate, form.endDate);
}

function isComplete(form: RentalForm): boolean {
  return (
    isValidDateKey(form.startDate) &&
    isValidDateKey(form.endDate) &&
    form.startDate <= form.endDate
  );
}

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
  const [forms, setForms] = useState<Record<string, RentalForm>>({});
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
        const cart = Array.isArray(lines) ? (lines as CartItem[]) : [];
        setItems(cart);
        // Seeded from the cart rather than replaced by it, so a date being
        // typed is not overwritten when the document echoes back.
        setForms((current) => {
          const next = { ...current };
          for (const line of cart) {
            next[line.itemId] ??= {
              startDate: line.startDate ?? '',
              endDate: line.endDate ?? '',
              note: '',
            };
          }
          return next;
        });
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

  const formFor = (itemId: string): RentalForm => forms[itemId] ?? BLANK_FORM;

  const setForm = (itemId: string, patch: Partial<RentalForm>) => {
    setForms((current) => ({
      ...current,
      [itemId]: { ...(current[itemId] ?? BLANK_FORM), ...patch },
    }));
  };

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

  /** Saves one gown's dates onto every other ticked gown. */
  const copyDatesToAll = (itemId: string) => {
    const { startDate, endDate } = formFor(itemId);
    setForms((current) => {
      const next = { ...current };
      for (const item of selected) {
        next[item.itemId] = { ...(next[item.itemId] ?? BLANK_FORM), startDate, endDate };
      }
      return next;
    });
  };

  // Falls back to the cart's first piece so the payment instructions stay put
  // while the customer is still deciding what to tick.
  const shopPolicies = useShopPolicies(selected[0]?.shopId ?? items[0]?.shopId);

  const rentalSubtotal = useMemo(
    () =>
      selected.reduce(
        (total, item) => total + item.price * daysFor(forms[item.itemId] ?? BLANK_FORM),
        0,
      ),
    [forms, selected],
  );
  const depositTotal = useMemo(
    () => selected.reduce((total, item) => total + (item.deposit ?? 0), 0),
    [selected],
  );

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
          (total, item) =>
            total +
            item.price * daysFor(forms[item.itemId] ?? BLANK_FORM) +
            (item.deposit ?? 0),
          0,
        ),
      },
      { merge: true },
    );
  };

  /** Keeps the typed dates if the customer leaves and comes back. */
  const persistRentalDates = async () => {
    if (!user || items.length === 0) return;
    try {
      await writeCart(
        items.map((item) => {
          const form = formFor(item.itemId);
          return { ...item, startDate: form.startDate, endDate: form.endDate };
        }),
      );
    } catch (error) {
      console.error('Could not save rental dates:', error);
      notify('Dates not saved', 'We could not save your rental dates.');
    }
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
    const unlinked = selected.find((item) => !item.shopId);
    if (unlinked) {
      notify(
        'This piece is not linked to a shop',
        `We cannot send the request for ${unlinked.name} because no shop owns that listing yet. Please contact the shop so they can fix it.`,
      );
      return;
    }

    // One booking belongs to one shop, so a tick list spanning two of them
    // would show the wrong payment instructions beneath it.
    if (selected.some((item) => item.shopId !== selected[0].shopId)) {
      notify(
        'One shop at a time',
        'Tick pieces from a single shop, send that request, then check out the rest.',
      );
      return;
    }

    // Checked across every gown before any of them is filed, so a date typed
    // wrongly on the last one cannot leave the first already requested.
    const incomplete = selected.find((item) => !isComplete(formFor(item.itemId)));
    if (incomplete) {
      notify(
        'Check your dates',
        `Give ${incomplete.name} a pickup and return date, with the return on or after the pickup.`,
      );
      return;
    }

    setSaving(true);
    const booked: CartItem[] = [];
    const refused: { name: string; reason: string }[] = [];

    try {
      // One request per gown, each on its own dates. createBooking owns date
      // validation, availability and the rules snapshot, so the website, the
      // app and the walk-in form agree.
      for (const item of selected) {
        const form = formFor(item.itemId);
        try {
          await createBooking({
            userId: user.uid,
            shopId: item.shopId as string,
            customerName: user.displayName || user.email || 'Customer',
            startDate: form.startDate,
            endDate: form.endDate,
            note: form.note,
            source: 'online',
            typeRules,
            lines: [
              {
                itemId: item.itemId,
                name: item.name,
                type: item.type ?? '',
                price: item.price,
                deposit: item.deposit,
                size: item.size,
                photoUrl: item.photoUrl,
                setPieces: item.setPieces,
              },
            ],
          });
          booked.push(item);
        } catch (error) {
          if (error instanceof InvalidBookingError || error instanceof UnavailableError) {
            refused.push({ name: item.name, reason: error.message });
            continue;
          }
          console.error('Could not check out a cart line:', error);
          refused.push({ name: item.name, reason: 'Something went wrong. Please try again.' });
        }
      }
    } finally {
      setSaving(false);
    }

    if (booked.length > 0) {
      const bookedIds = booked.map((item) => item.itemId);
      await writeCart(items.filter((item) => !bookedIds.includes(item.itemId)));
      setForms((current) => {
        const next = { ...current };
        for (const id of bookedIds) delete next[id];
        return next;
      });
    }

    if (refused.length === 0) {
      await showAlert(
        'Booking requested',
        booked.length === 1
          ? 'Your rental request has been sent to the shop. It stays pending until they confirm it.'
          : `${booked.length} rental requests have been sent to the shop. Each stays pending until they confirm it.`,
        [{ label: 'View my bookings' }],
      );
      router.replace('/(tabs)/(customer)/bookings' as Href);
      return;
    }

    const detail = refused.map(({ name, reason }) => `${name}: ${reason}`).join('\n\n');
    if (booked.length === 0) {
      notify('Nothing could be requested', detail);
      return;
    }
    await showAlert(
      'Some pieces could not be requested',
      `${booked.length} request${booked.length === 1 ? ' is' : 's are'} on their way. These are still in your cart:\n\n${detail}`,
      [{ label: 'OK' }],
    );
  };

  return (
    <Screen edges={['left', 'right']} style={styles.screen}>
      <FlatList
        data={items}
        keyExtractor={(item) => item.itemId}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.eyebrow}>YOUR PICKS</Text>
            <Text style={styles.title}>Shopping cart</Text>
            <Text style={styles.subtitle}>
              Tick what you want to rent and give each piece its own dates.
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
          const form = formFor(item.itemId);
          const days = daysFor(form);
          return (
            <Card style={[styles.cartCard, !ticked && styles.cartCardUnticked]}>
              <View style={styles.cartRow}>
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
              </View>

              {ticked ? (
                <View style={styles.form}>
                  <View style={styles.formDivider} />
                  <DateField
                    label="Pickup date"
                    value={form.startDate}
                    onChangeText={(value) => setForm(item.itemId, { startDate: value })}
                    onBlur={() => void persistRentalDates()}
                  />
                  <DateField
                    label="Return date"
                    value={form.endDate}
                    onChangeText={(value) => setForm(item.itemId, { endDate: value })}
                    onBlur={() => void persistRentalDates()}
                  />
                  <TextField
                    label="Note to the shop (optional)"
                    value={form.note}
                    onChangeText={(value) => setForm(item.itemId, { note: value })}
                    placeholder="Fitting, alterations, anything they should know"
                    multiline
                    maxLength={300}
                    style={styles.noteInput}
                  />
                  <View style={styles.formFooter}>
                    <Text style={styles.lineTotal}>
                      {days} day{days === 1 ? '' : 's'} · {formatPeso(item.price * days)}
                    </Text>
                    {selected.length > 1 && isComplete(form) ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => copyDatesToAll(item.itemId)}
                        hitSlop={6}
                      >
                        <Text style={styles.copyDates}>Use these dates for all</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              ) : null}
            </Card>
          );
        }}
        ListFooterComponent={
          items.length === 0 || loading ? undefined : (
            <View style={styles.checkoutSection}>
              <Card style={styles.summaryCard}>
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>
                    Rental ({selected.length} piece{selected.length === 1 ? '' : 's'})
                  </Text>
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
                  selected.length > 1
                    ? `Send ${selected.length} requests`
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
              ) : selected.length > 1 ? (
                <Text style={styles.selectHint}>
                  Each piece is requested separately, on its own dates.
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
    padding: 12,
    marginBottom: 10,
  },
  /** Unticked pieces stay readable but drop out of the eye's path. */
  cartCardUnticked: {
    opacity: 0.55,
  },
  cartRow: {
    flexDirection: 'row',
    alignItems: 'center',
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
  form: {
    gap: 12,
    marginTop: 12,
  },
  formDivider: {
    height: 1,
    backgroundColor: colors.border,
  },
  noteInput: {
    minHeight: 64,
    paddingTop: 11,
    textAlignVertical: 'top',
  },
  formFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  lineTotal: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  copyDates: {
    color: colors.primaryDark,
    fontSize: 12,
    fontWeight: '700',
  },
  checkoutSection: {
    gap: 12,
    marginTop: 9,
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
  selectHint: {
    color: colors.muted,
    fontSize: 12,
    textAlign: 'center',
  },
});
