import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore';

import { db } from '../../../firebaseConfig';
import { PhotoCarousel } from '@/components/photo-carousel';
import { notify, showAlert } from '@/components/ui/alert-host';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { colors, palette, radius, spacing } from '@/constants/rentify-theme';
import { formatPeso } from '@/domain/money';
import { useAuthUser } from '@/hooks/use-auth-user';
import type { CartItem, Item, ItemStatus, UserRole } from '@/types';

const statuses: ItemStatus[] = [
  'available',
  'cleaning',
  'repair',
];

const statusLabels: Partial<Record<ItemStatus, string>> = {
  available: 'Available',
  cleaning: 'Cleaning',
  repair: 'Repair',
};

const sizeGuides = [
  { size: 'S', bust: '84–88', waist: '66–70', hips: '90–94' },
  { size: 'M', bust: '89–94', waist: '71–76', hips: '95–100' },
  { size: 'L', bust: '95–102', waist: '77–84', hips: '101–108' },
  { size: 'XL', bust: '103–110', waist: '85–92', hips: '109–116' },
];


export default function ItemDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useAuthUser();
  const [item, setItem] = useState<Item | null>(null);
  const [shopProfile, setShopProfile] = useState<{ shopId: string; name: string } | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [selectedSize, setSelectedSize] = useState('');
  const [loading, setLoading] = useState(true);
  const [roleLoading, setRoleLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [adding, setAdding] = useState(false);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    if (!id) return;
    return onSnapshot(
      doc(db, 'items', id),
      (snapshot) => {
        const nextItem = snapshot.exists()
          ? ({ id: snapshot.id, ...snapshot.data() } as Item)
          : null;
        setItem(nextItem);
        setSelectedSize((current) => {
          if (!nextItem) return '';
          const availableSizes = nextItem.sizes?.length
            ? nextItem.sizes
            : nextItem.size
              ? [nextItem.size]
              : ['S', 'M', 'L', 'XL'];
          return availableSizes.includes(current) ? current : availableSizes[0];
        });
        setLoadError(false);
        setLoading(false);
      },
      (error) => {
        console.error('Could not load rental item:', error);
        setLoadError(true);
        setLoading(false);
      },
    );
  }, [id, reloadCount]);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      doc(db, 'users', user.uid),
      (snapshot) => {
        const accountRole = snapshot.data()?.role;
        setRole(accountRole === 'shop' || accountRole === 'customer' ? accountRole : null);
        setRoleLoading(false);
      },
      (error) => {
        console.error('Could not load item viewer role:', error);
        setRoleLoading(false);
        setLoadError(true);
      },
    );
  }, [user, reloadCount]);

  useEffect(() => {
    if (!item?.shopId) return;
    const shopId = item.shopId;
    return onSnapshot(
      doc(db, 'users', shopId),
      (snapshot) => {
        const profile = snapshot.data();
        setShopProfile({
          shopId,
          name:
            typeof profile?.shopName === 'string' && profile.shopName.trim()
              ? profile.shopName
              : 'View shop',
        });
      },
      (error) => {
        console.error('Could not load item shop name:', error);
        setShopProfile({ shopId, name: 'View shop' });
      },
    );
  }, [item?.shopId]);

  const availableSizes = useMemo(() => {
    if (item?.sizes?.length) return item.sizes;
    if (item?.size) return [item.size];
    return ['S', 'M', 'L', 'XL'];
  }, [item]);
  const isOwner = role === 'shop' && item?.shopId === user?.uid;
  const shopName =
    item?.shopId && shopProfile?.shopId === item.shopId ? shopProfile.name : 'View shop';

  const addToCart = async () => {
    if (!user || !item) {
      notify('Sign in required', 'Sign in to add a rental to your cart.');
      return;
    }
    setAdding(true);
    try {
      const cartRef = doc(db, 'carts', user.uid);
      const snapshot = await getDoc(cartRef);
      const existing = Array.isArray(snapshot.data()?.items)
        ? (snapshot.data()?.items as CartItem[])
        : [];
      if (existing.some((entry) => entry.itemId === item.id)) {
        notify('Already in your cart', 'This item is already in your rental cart.');
        return;
      }

      const cartItem: CartItem = {
        itemId: item.id,
        name: item.name,
        // Carried so checkout can resolve this type's late-fee and buffer rules.
        type: typeof item.type === 'string' ? item.type : '',
        price: item.price,
        deposit: item.deposit ?? 0,
        photoUrl: item.photoUrl ?? '',
        shopId: item.shopId ?? '',
        startDate: '',
        endDate: '',
        size: selectedSize,
        setPieces: item.setPieces ?? [],
      };
      const items = [...existing, cartItem];
      await setDoc(
        cartRef,
        {
          userId: user.uid,
          items,
          total: items.reduce((total, entry) => total + entry.price + entry.deposit, 0),
        },
        { merge: true },
      );
      const viewCart = await showAlert(
        'Added to cart',
        `${item.name} has been added to your cart.`,
        [{ label: 'Keep browsing', cancel: true }, { label: 'View cart' }],
      );
      if (viewCart === 1) router.push('/(tabs)/(customer)/cart' as Href);
    } catch (error) {
      console.error('Could not add item to cart:', error);
      notify('Could not add item', 'Please try again.');
    } finally {
      setAdding(false);
    }
  };

  const updateStatus = async (status: ItemStatus) => {
    if (!id || !isOwner) return;
    setUpdating(true);
    try {
      await setDoc(doc(db, 'items', id), { status }, { merge: true });
    } catch (error) {
      console.error('Could not update item status:', error);
      notify('Status not updated', 'Please try changing the status again.');
    } finally {
      setUpdating(false);
    }
  };

  if (loading || roleLoading) {
    return <Loading fullScreen message="Loading this piece…" />;
  }

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Item unavailable"
        message="We could not load this rental. Check your connection and try again."
        onRetry={() => {
          setLoading(true);
          setRoleLoading(true);
          setLoadError(false);
          setReloadCount((count) => count + 1);
        }}
      />
    );
  }

  if (!item || !role) {
    return (
      <ErrorState
        fullScreen
        title="Item not found"
        message="This item is no longer listed. It may have been removed by the shop."
      />
    );
  }

  // Older documents only have photoUrl; newer ones carry the full gallery.
  const photos = (item.photoUrls?.length ? item.photoUrls : [item.photoUrl]).filter(
    (uri): uri is string => Boolean(uri),
  );
  const setPieces = item.setPieces?.filter((piece) => piece.trim().length > 0) ?? [];

  return (
    <Screen style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <PhotoCarousel photos={photos} />

        <View style={styles.detailsContent}>
        <Card style={styles.card}>
          <Text style={styles.name}>{item.name}</Text>
          <Text style={styles.type}>{item.type}</Text>
          {role === 'customer' && item.shopId ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={`View ${shopName || 'shop'} profile`}
              onPress={() =>
                router.push({
                  pathname: '/shop-profile/[id]',
                  params: { id: item.shopId! },
                })
              }
              style={styles.shopLink}
            >
              <Ionicons name="storefront-outline" size={16} color={colors.primaryDark} />
              <Text style={styles.shopLinkText}>{shopName || 'View shop'}</Text>
              <Ionicons name="chevron-forward" size={15} color={colors.muted} />
            </Pressable>
          ) : null}

          {setPieces.length > 0 ? (
            <View style={styles.chipRow}>
              {setPieces.map((piece) => (
                <View key={piece} style={styles.chip}>
                  <Text style={styles.chipText}>{piece}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {item.color ? <Text style={styles.detail}>Color: {item.color}</Text> : null}

          <Text style={styles.priceLine}>
            <Text style={styles.rate}>{formatPeso(item.price)}</Text> per day
            {' + '}
            {formatPeso(item.deposit)} deposit
          </Text>

          {role === 'customer' ? (
            <Text style={styles.detail}>
              {item.status === 'available' ? (
                <>
                  <Text style={styles.availableWord}>Available.</Text> Your dates are confirmed
                  when the booking is made.
                </>
              ) : (
                <>
                  <Text style={styles.unavailableWord}>Not available.</Text> This piece is in{' '}
                  {(statusLabels[item.status] ?? 'use').toLowerCase()}.
                </>
              )}
            </Text>
          ) : null}

          {setPieces.length > 0 ? (
            <Text style={styles.fineprint}>
              Staff tick these pieces off at pick-up and again when you return the set, so bring
              every piece back to get your deposit.
            </Text>
          ) : null}
        </Card>

        {role === 'customer' ? (
          <>
            <Card style={styles.card}>
              <Text style={styles.panelTitle}>Choose your size</Text>
              <View style={styles.sizeList}>
                {availableSizes.map((size) => (
                  <Button
                    key={size}
                    title={size}
                    variant={selectedSize === size ? 'primary' : 'secondary'}
                    onPress={() => setSelectedSize(size)}
                    style={styles.sizeButton}
                  />
                ))}
              </View>

              <View style={styles.guideBox}>
                <Text style={styles.guideTitle}>
                  Size guide <Text style={styles.guideUnit}>(cm)</Text>
                </Text>
                <View style={styles.tableHeader}>
                  <Text style={[styles.tableCell, styles.tableHeading]}>Size</Text>
                  <Text style={[styles.tableCell, styles.tableHeading]}>Bust</Text>
                  <Text style={[styles.tableCell, styles.tableHeading]}>Waist</Text>
                  <Text style={[styles.tableCell, styles.tableHeading]}>Hips</Text>
                </View>
                {sizeGuides.map((row) => (
                  <View key={row.size} style={styles.tableRow}>
                    <Text style={styles.tableCell}>{row.size}</Text>
                    <Text style={styles.tableCell}>{row.bust}</Text>
                    <Text style={styles.tableCell}>{row.waist}</Text>
                    <Text style={styles.tableCell}>{row.hips}</Text>
                  </View>
                ))}
                <Text style={styles.guideNote}>
                  Please check the item&apos;s listed size with the shop if you need a specific fit.
                </Text>
              </View>
            </Card>

            <Card style={styles.card}>
              <View style={styles.reviewHeading}>
                <Text style={styles.panelTitle}>Reviews</Text>
                <View style={styles.rating}>
                  <Ionicons name="star" size={15} color={colors.warning} />
                  <Text style={styles.ratingText}>—</Text>
                </View>
              </View>
              <Text style={styles.guideNote}>No reviews yet. Be the first to review this rental.</Text>
            </Card>

            <Button
              title="Add to Cart"
              icon="cart-outline"
              loading={adding}
              disabled={item.status !== 'available'}
              onPress={addToCart}
              style={styles.primaryAction}
            />
          </>
        ) : isOwner ? (
          <>
            <Text style={styles.panelTitle}>Rental status</Text>
            <Text style={styles.guideNote}>Update availability for your customers.</Text>
            <Button
              title="Edit Item"
              icon="create-outline"
              variant="secondary"
              onPress={() =>
                router.push(`/shop/edit-item/${item.id}` as Href)
              }
              style={styles.primaryAction}
            />
            <View style={styles.statusGrid}>
              {statuses.map((status) => (
                <Button
                  key={status}
                  title={statusLabels[status] ?? status}
                  variant={status === item.status ? 'primary' : 'secondary'}
                  disabled={updating}
                  onPress={() => updateStatus(status)}
                  style={styles.statusButton}
                />
              ))}
            </View>
          </>
        ) : (
          <Card style={styles.card}>
            <Text style={styles.guideNote}>Shop owners can manage only items in their inventory.</Text>
          </Card>
        )}
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: 0,
  },
  content: {
    paddingBottom: 28,
  },
  detailsContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    gap: spacing.md,
  },
  card: {
    gap: spacing.sm,
  },
  type: {
    color: colors.muted,
    fontSize: 13,
  },
  name: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '700',
  },
  shopLink: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairlineSoft,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairlineSoft,
  },
  shopLinkText: { flex: 1, color: colors.primaryDark, fontSize: 13, fontWeight: '600' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: {
    borderRadius: radius.sharp,
    backgroundColor: palette.reserved,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  chipText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  detail: {
    color: colors.text,
    fontSize: 13,
    lineHeight: 20,
  },
  priceLine: { color: colors.text, fontSize: 14 },
  // `booked` pink is a fill; the darker stop carries it as text.
  rate: { color: colors.primaryDark, fontWeight: '700' },
  availableWord: { color: colors.success, fontWeight: '700' },
  unavailableWord: { color: colors.danger, fontWeight: '700' },
  fineprint: { color: colors.muted, fontSize: 11, lineHeight: 17 },
  panelTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  sizeList: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  sizeButton: {
    flex: 1,
    minHeight: 42,
  },
  guideBox: {
    borderWidth: 1,
    borderColor: colors.hairlineSoft,
    borderRadius: radius.sharp,
    padding: spacing.md,
    gap: spacing.sm,
  },
  guideTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  guideUnit: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '500',
  },
  tableHeader: {
    flexDirection: 'row',
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairlineSoft,
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 5,
  },
  tableCell: {
    flex: 1,
    textAlign: 'center',
    color: colors.muted,
    fontSize: 12,
  },
  tableHeading: {
    color: colors.text,
    fontWeight: '700',
  },
  guideNote: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
  },
  reviewHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ratingText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  primaryAction: {
    marginTop: 12,
  },
  statusGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 9,
    marginTop: 5,
  },
  statusButton: {
    minHeight: 44,
    paddingHorizontal: 13,
  },
});
