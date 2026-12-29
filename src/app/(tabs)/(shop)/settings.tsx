import { useEffect, useRef, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { signOut } from 'firebase/auth';
import {
  collection,
  doc,
  getDocFromServer,
  onSnapshot,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { Ionicons } from '@expo/vector-icons';

import { auth, db } from '../../../../firebaseConfig';
import { confirmAction, notify } from '@/components/ui/alert-host';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { EmptyState } from '@/components/ui/EmptyState';
import { Screen } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { colors } from '@/constants/rentify-theme';
import { formatPeso } from '@/domain/money';
import { useAuthUser } from '@/hooks/use-auth-user';
import { pickCompressedPhoto } from '@/lib/photos';
import type { Booking, CartItem, Item } from '@/types';


function includesItem(booking: Booking, itemId: string) {
  return (
    booking.itemId === itemId ||
    booking.items?.some((rentalItem: CartItem) => rentalItem.itemId === itemId) === true
  );
}

export default function ShopProfileScreen() {
  const user = useAuthUser();
  const dirtyRef = useRef(false);
  const [items, setItems] = useState<Item[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [shopName, setShopName] = useState('');
  const [depositPolicy, setDepositPolicy] = useState('');
  const [paymentDetails, setPaymentDetails] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [pickingPhoto, setPickingPhoto] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      doc(db, 'users', user.uid),
      (snapshot) => {
        if (dirtyRef.current) {
          setLoading(false);
          return;
        }
        const data = snapshot.data();
        const policies = data?.policies;
        setShopName(typeof data?.shopName === 'string' ? data.shopName : '');
        setPhotoUrl(typeof data?.photoUrl === 'string' ? data.photoUrl : '');
        setDepositPolicy(
          policies && typeof policies.depositPolicy === 'string'
            ? policies.depositPolicy
            : '',
        );
        setPaymentDetails(
          policies && typeof policies.paymentDetails === 'string'
            ? policies.paymentDetails
            : '',
        );
        setLoadError(false);
        setLoading(false);
      },
      (error) => {
        console.error('Could not load shop profile:', error);
        setLoadError(true);
        setLoading(false);
      },
    );
  }, [user, reloadCount]);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      query(collection(db, 'items'), where('shopId', '==', user.uid)),
      (snapshot) => {
        setItems(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }) as Item));
      },
      (error) => {
        console.error('Could not load shop profile items:', error);
        setLoadError(true);
      },
    );
  }, [user, reloadCount]);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      query(collection(db, 'bookings'), where('shopId', '==', user.uid)),
      (snapshot) => {
        setBookings(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }) as Booking));
      },
      (error) => {
        console.error('Could not load shop rental totals:', error);
        setLoadError(true);
      },
    );
  }, [user, reloadCount]);

  const savePolicies = async () => {
    if (!user) {
      notify('Sign in required', 'Sign in again before saving your shop profile.');
      return;
    }
    setSaving(true);
    try {
      // Late fees now live per clothing type in itemTypeRules, edited on the
      // Rules per clothing type screen.
      await setDoc(
        doc(db, 'users', user.uid),
        {
          email: user.email ?? '',
          role: 'shop',
          shopName: shopName.trim(),
          photoUrl,
          policies: {
            depositPolicy: depositPolicy.trim(),
            paymentDetails: paymentDetails.trim(),
          },
        },
        { merge: true },
      );
      const savedProfile = await getDocFromServer(doc(db, 'users', user.uid));
      if (!savedProfile.exists()) {
        throw new Error('The shop profile document was not found after saving.');
      }
      const savedData = savedProfile.data();
      const savedPolicies = savedData.policies;
      setShopName(typeof savedData.shopName === 'string' ? savedData.shopName : '');
      setDepositPolicy(
        savedPolicies && typeof savedPolicies.depositPolicy === 'string'
          ? savedPolicies.depositPolicy
          : '',
      );
      setPaymentDetails(
        savedPolicies && typeof savedPolicies.paymentDetails === 'string'
          ? savedPolicies.paymentDetails
          : '',
      );
      dirtyRef.current = false;
      setIsEditing(false);
      notify('Policies saved', 'Your shop information has been updated.');
    } catch (error) {
      console.error('Could not save shop policies:', error);
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String(error.code)
          : '';
      const message =
        code === 'permission-denied'
          ? 'Firestore rejected this write. Check your Firestore rules allow signed-in users to update their own users/{uid} document.'
          : code === 'unavailable'
            ? 'Firestore is unavailable. Check your connection and try saving again.'
            : 'We could not confirm the saved shop profile with Firestore. Your edits are still on this screen; please try again.';
      notify('Policies not saved', message);
    } finally {
      setSaving(false);
    }
  };

  const chooseShopPhoto = async (source: 'library' | 'camera') => {
    setPickingPhoto(true);
    const result = await pickCompressedPhoto(source, 'avatar');
    setPickingPhoto(false);
    if (result.status === 'cancelled') return;
    if (result.status !== 'ok') {
      notify(result.status === 'denied' ? 'Photo access needed' : 'Photo unavailable', result.message);
      return;
    }
    dirtyRef.current = true;
    setPhotoUrl(result.dataUrl);
  };

  const logout = async () => {
    const confirmed = await confirmAction(
      'Log out of Rentify?',
      'You will need to sign in again to manage bookings and inventory.',
      { confirmLabel: 'Log out', destructive: true },
    );
    if (!confirmed) return;
    setSigningOut(true);
    try {
      await signOut(auth);
    } catch (error) {
      console.error('Could not sign out shop owner:', error);
      notify('Sign out failed', 'Please try again.');
      setSigningOut(false);
    }
  };

  return (
    <Screen edges={['left', 'right']} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View>
          <Text style={styles.eyebrow}>SHOP SETTINGS</Text>
          <Text style={styles.title}>Profile</Text>
          <Text style={styles.subtitle}>Manage your shop and rental policies.</Text>
        </View>

        <Card style={styles.accountCard}>
          {photoUrl ? (
            <Image source={{ uri: photoUrl }} style={styles.avatar} />
          ) : (
            <View style={styles.avatar}>
              <Ionicons name="storefront-outline" size={28} color={colors.primaryDark} />
            </View>
          )}
          <View style={styles.accountInfo}>
            <Text style={styles.accountLabel}>SHOP OWNER</Text>
            <Text style={styles.accountEmail}>{user?.email ?? 'Email unavailable'}</Text>
            {isEditing ? (
              <View style={styles.photoActions}>
                <Button
                  title="Gallery"
                  icon="images-outline"
                  variant="secondary"
                  loading={pickingPhoto}
                  onPress={() => void chooseShopPhoto('library')}
                  style={styles.photoAction}
                />
                <Button
                  title="Camera"
                  icon="camera-outline"
                  variant="secondary"
                  disabled={pickingPhoto}
                  onPress={() => void chooseShopPhoto('camera')}
                  style={styles.photoAction}
                />
              </View>
            ) : null}
          </View>
        </Card>

        <Card style={styles.form}>
          <Text style={styles.sectionTitle}>Shop information</Text>
          <TextField
            label="Shop name"
            value={shopName}
            onChangeText={(value) => {
              dirtyRef.current = true;
              setShopName(value);
            }}
            placeholder="Your shop name"
            maxLength={70}
            editable={isEditing && !loading && !saving}
          />
          <Text style={styles.sectionTitle}>Rental policies</Text>
          <TextField
            label="Deposit policy"
            value={depositPolicy}
            onChangeText={(value) => {
              dirtyRef.current = true;
              setDepositPolicy(value);
            }}
            placeholder="Explain when deposits are refunded"
            multiline
            textAlignVertical="top"
            style={styles.policyInput}
            editable={isEditing && !loading && !saving}
          />
          <TextField
            label="Payment details"
            value={paymentDetails}
            onChangeText={(value) => {
              dirtyRef.current = true;
              setPaymentDetails(value);
            }}
            placeholder="GCash 0917 123 4567 · BPI 1234-5678-90"
            multiline
            textAlignVertical="top"
            style={styles.policyInput}
            editable={isEditing && !loading && !saving}
          />
          <Text style={styles.policyHint}>
            Shown to customers when they book. Rentify records payments but never moves money, so
            settle at the counter or through whichever of these the customer uses.
          </Text>
          {loading ? <Loading message="Loading your shop details…" /> : null}
          {loadError ? (
            <ErrorState
              title="Shop details unavailable"
              message="We could not load everything about your shop. Check your connection and try again."
              onRetry={() => {
                setLoading(true);
                setLoadError(false);
                setReloadCount((count) => count + 1);
              }}
            />
          ) : null}
          <Button
            title={isEditing ? 'Save shop details' : 'Edit profile'}
            loading={saving}
            disabled={loading}
            onPress={() => {
              if (isEditing) {
                void savePolicies();
              } else {
                setIsEditing(true);
              }
            }}
          />
        </Card>

        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/shop/type-rules' as Href)}
        >
          <Card style={styles.linkCard}>
            <View style={styles.linkIcon}>
              <Ionicons name="options-outline" size={20} color={colors.primaryDark} />
            </View>
            <View style={styles.linkText}>
              <Text style={styles.linkTitle}>Clothing types</Text>
              <Text style={styles.linkSubtitle}>
                Home screen photo, late fee per day and cleaning buffer days
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </Card>
        </Pressable>

        <View style={styles.listingHeader}>
          <View>
            <Text style={styles.sectionTitle}>Shop listings</Text>
            <Text style={styles.listingSubtitle}>
              {items.length} {items.length === 1 ? 'item' : 'items'} posted
            </Text>
          </View>
          <Ionicons name="storefront-outline" size={22} color={colors.primaryDark} />
        </View>
        {items.length === 0 ? (
          <Card style={styles.emptyListings}>
            <EmptyState
              icon="shirt-outline"
              title="No listings yet"
              description="Items you post will appear here with their rental details."
            />
          </Card>
        ) : (
          items.map((item) => {
            const completedRentals = bookings.filter(
              (booking) =>
                booking.status === 'returned' && includesItem(booking, item.id),
            ).length;
            const rating =
              typeof (item as Item & { rating?: number }).rating === 'number'
                ? (item as Item & { rating: number }).rating
                : null;
            const reviewCount =
              typeof (item as Item & { reviewCount?: number }).reviewCount === 'number'
                ? (item as Item & { reviewCount: number }).reviewCount
                : 0;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${item.name}`}
                onPress={() => router.push(`/shop/edit-item/${item.id}`)}
              >
                <Card style={styles.listingCard}>
                  {item.photoUrl ? (
                    <Image source={{ uri: item.photoUrl }} style={styles.listingImage} />
                  ) : (
                    <View style={[styles.listingImage, styles.imageFallback]}>
                      <Ionicons name="shirt-outline" size={27} color={colors.primaryDark} />
                    </View>
                  )}
                  <View style={styles.listingInfo}>
                    <Text style={styles.listingName} numberOfLines={1}>{item.name}</Text>
                    <Text style={styles.listingType} numberOfLines={1}>{item.type}</Text>
                    <Text style={styles.listingPrice}>
                      {formatPeso(item.price)}<Text style={styles.perDay}> / day</Text>
                    </Text>
                    <View style={styles.metricsRow}>
                      <View style={styles.metric}>
                        <Ionicons name="star" size={13} color="#E9A323" />
                        <Text style={styles.metricText}>
                          {rating !== null && reviewCount > 0
                            ? `${rating.toFixed(1)} (${reviewCount})`
                            : 'No reviews'}
                        </Text>
                      </View>
                      <Text style={styles.metricText}>{completedRentals} rentals</Text>
                    </View>
                  </View>
                  <Ionicons name="chevron-forward" size={17} color={colors.muted} />
                </Card>
              </Pressable>
            );
          })
        )}

        <Button
          title="Log out"
          variant="secondary"
          icon="log-out-outline"
          loading={signingOut}
          onPress={logout}
        />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 17 },
  content: { paddingTop: 21, paddingBottom: 25, gap: 13 },
  eyebrow: { color: colors.primaryDark, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  title: { color: colors.text, fontSize: 27, fontWeight: '800', marginTop: 4 },
  subtitle: { color: colors.muted, fontSize: 13, marginTop: 4 },
  accountCard: { flexDirection: 'row', alignItems: 'flex-start', padding: 14 },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 18,
    backgroundColor: colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  accountInfo: { flex: 1, gap: 5 },
  accountLabel: { color: colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: 0.7 },
  accountEmail: { color: colors.text, fontSize: 13, fontWeight: '600' },
  photoActions: { flexDirection: 'row', gap: 8, marginTop: 5 },
  photoAction: { flex: 1, minHeight: 38 },
  form: { gap: 15 },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  policyInput: { minHeight: 90, paddingTop: 12 },
  policyHint: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: -8 },
  listingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 5,
    marginBottom: -5,
  },
  listingSubtitle: { color: colors.muted, fontSize: 12, marginTop: 3 },
  linkCard: { flexDirection: 'row', alignItems: 'center', gap: 13, padding: 14 },
  linkIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.peach,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkText: { flex: 1, gap: 3 },
  linkTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  linkSubtitle: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  emptyListings: { paddingVertical: 4 },
  listingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
  },
  listingImage: {
    width: 76,
    height: 88,
    borderRadius: 12,
    backgroundColor: colors.lavender,
  },
  imageFallback: { alignItems: 'center', justifyContent: 'center' },
  listingInfo: { flex: 1, minWidth: 0, paddingHorizontal: 12, gap: 4 },
  listingName: { color: colors.text, fontSize: 14, fontWeight: '700' },
  listingType: { color: colors.muted, fontSize: 11, textTransform: 'capitalize' },
  listingPrice: { color: colors.text, fontSize: 13, fontWeight: '800' },
  perDay: { color: colors.muted, fontSize: 10, fontWeight: '500' },
  metricsRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 2 },
  metric: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  metricText: { color: colors.muted, fontSize: 10, fontWeight: '600' },
});
