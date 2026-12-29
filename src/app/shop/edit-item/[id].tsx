import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Href } from 'expo-router';
import { router, useLocalSearchParams } from 'expo-router';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';

import { db } from '../../../../firebaseConfig';
import { confirmAction, notify } from '@/components/ui/alert-host';
import { PhotoGalleryField } from '@/components/photo-gallery-field';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { Select } from '@/components/ui/Select';
import { TextField } from '@/components/ui/TextField';
import { colors } from '@/constants/rentify-theme';
import { CATEGORIES, normalizeCategory } from '@/domain/categories';
import type { Category } from '@/domain/categories';
import { useAuthUser } from '@/hooks/use-auth-user';
import { MAX_ITEM_PHOTOS } from '@/lib/photos';
import type { ItemStatus } from '@/types';

const itemStatuses: ('available' | 'cleaning' | 'repair')[] = [
  'available',
  'cleaning',
  'repair',
];

export default function EditShopItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useAuthUser();
  const [name, setName] = useState('');
  const [category, setCategory] = useState<Category>(CATEGORIES[0]);
  const [price, setPrice] = useState('');
  const [deposit, setDeposit] = useState('');
  const [size, setSize] = useState('');
  const [color, setColor] = useState('');
  const [pieces, setPieces] = useState('');
  const [status, setStatus] = useState<ItemStatus>('available');
  const [replacement, setReplacement] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [pickingPhoto, setPickingPhoto] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notOwned, setNotOwned] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [removing, setRemoving] = useState(false);
  /** What Firestore actually holds, which the status buttons above do not show. */
  const [liveStatus, setLiveStatus] = useState<ItemStatus>('available');
  /** The delete below makes the document vanish; that is not "not your item". */
  const removed = useRef(false);

  useEffect(() => {
    if (!id || !user) return;
    return onSnapshot(
      doc(db, 'items', id),
      (snapshot) => {
        if (removed.current) return;
        const item = snapshot.data();
        if (!snapshot.exists() || item?.shopId !== user.uid) {
          setNotOwned(true);
          setLoading(false);
          return;
        }
        setName(typeof item.name === 'string' ? item.name : '');
        setCategory(normalizeCategory(item.type) ?? CATEGORIES[0]);
        setPrice(String(item.price ?? ''));
        setDeposit(String(item.deposit ?? ''));
        setSize(
          Array.isArray(item.sizes) && item.sizes.length > 0
            ? item.sizes.join(', ')
            : typeof item.size === 'string'
              ? item.size
              : '',
        );
        setColor(typeof item.color === 'string' ? item.color : '');
        setPieces(Array.isArray(item.setPieces) ? item.setPieces.join(', ') : '');
        setReplacement(item.replacementPrice ? String(item.replacementPrice) : '');
        // Documents written before galleries existed only have `photoUrl`.
        setPhotos(
          (Array.isArray(item.photoUrls) && item.photoUrls.length > 0
            ? item.photoUrls
            : [item.photoUrl]
          )
            .filter((entry: unknown): entry is string => typeof entry === 'string' && entry !== '')
            .slice(0, MAX_ITEM_PHOTOS),
        );
        setStatus(
          item.status === 'cleaning' || item.status === 'repair'
            ? item.status
            : 'available',
        );
        setLiveStatus((item.status ?? 'available') as ItemStatus);
        setLoading(false);
        setLoadError(false);
      },
      (error) => {
        console.error('Could not load shop item for editing:', error);
        setLoading(false);
        setLoadError(true);
      },
    );
  }, [id, user, reloadCount]);

  const save = async () => {
    if (!id || !user || notOwned) return;
    const parsedPrice = Number(price);
    const parsedDeposit = Number(deposit);
    const parsedReplacement = replacement.trim() ? Number(replacement) : 0;
    const sizes = size.split(',').map((entry) => entry.trim()).filter(Boolean);
    const setPieces = pieces.split(',').map((entry) => entry.trim()).filter(Boolean);
    if (!name.trim() || !price.trim() || !deposit.trim() || sizes.length === 0) {
      notify('Complete the form', 'Name, price, deposit and size are required.');
      return;
    }
    if (
      !Number.isFinite(parsedPrice) ||
      parsedPrice < 0 ||
      !Number.isFinite(parsedDeposit) ||
      parsedDeposit < 0 ||
      !Number.isFinite(parsedReplacement) ||
      parsedReplacement < 0
    ) {
      notify('Check the amounts', 'Price, deposit and replacement must be valid amounts.');
      return;
    }

    setSaving(true);
    try {
      await updateDoc(doc(db, 'items', id), {
        name: name.trim(),
        type: category,
        price: parsedPrice,
        deposit: parsedDeposit,
        replacementPrice: parsedReplacement,
        size: sizes[0],
        sizes,
        color: color.trim(),
        setPieces,
        // The first photo is what the catalog shows, and older screens still
        // read `photoUrl`, so both stay in step.
        photoUrl: photos[0] ?? '',
        photoUrls: photos,
        status,
      });
      notify('Item updated', 'Your inventory changes have been saved.');
      router.back();
    } catch (error) {
      console.error('Could not update shop item:', error);
      notify('Changes not saved', 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!id || !user || notOwned) return;

    // A piece that is spoken for still has to be handed over and taken back,
    // and the booking it belongs to reads its name off its own copy but the
    // counter screens read the item. Let it finish its rental first.
    if (liveStatus !== 'available' && liveStatus !== 'cleaning' && liveStatus !== 'repair') {
      notify('Still out on a rental', 'Finish or cancel its booking before deleting this piece.');
      return;
    }

    setRemoving(true);
    try {
      // Locks are the dates a booking is holding. They are cleared when one
      // is returned, declined or cancelled, so any left here means the piece
      // is still committed to someone whatever its status says.
      const held = await getDocs(
        query(collection(db, 'itemLocks'), where('itemId', '==', id), limit(1)),
      );
      if (!held.empty) {
        notify('Dates are still held', 'A booking is holding this piece. Cancel it first.');
        return;
      }

      const confirmed = await confirmAction(
        'Delete this item?',
        `"${name.trim() || 'This piece'}" will be removed from your inventory and the storefront. Past rentals keep their own record of it.`,
        { confirmLabel: 'Delete', destructive: true },
      );
      if (!confirmed) return;

      removed.current = true;
      await deleteDoc(doc(db, 'items', id));
      notify('Item deleted', 'It is no longer in your inventory.');
      router.replace('/(tabs)/(shop)/inventory' as Href);
    } catch (error) {
      removed.current = false;
      console.error('Could not delete shop item:', error);
      notify('Item not deleted', 'We could not remove this piece. Please try again.');
    } finally {
      setRemoving(false);
    }
  };

  if (loading) {
    return <Loading fullScreen message="Loading this item…" />;
  }
  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Item unavailable"
        message="We could not load this item. Check your connection and try again."
        onRetry={() => {
          setLoading(true);
          setLoadError(false);
          setReloadCount((count) => count + 1);
        }}
      />
    );
  }
  if (notOwned) {
    return (
      <ErrorState
        fullScreen
        title="Not your item"
        message="This item is not in your shop inventory."
      />
    );
  }

  return (
    <Screen style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Edit item</Text>
        <Text style={styles.subtitle}>Update your rental listing.</Text>
        <Card style={styles.form}>
          <PhotoGalleryField
            photos={photos}
            onChange={setPhotos}
            picking={pickingPhoto}
            onPickingChange={setPickingPhoto}
            disabled={saving}
          />
          <TextField label="Name" value={name} onChangeText={setName} maxLength={80} />
          <Select
            label="Category"
            options={CATEGORIES}
            value={category}
            onChange={setCategory}
          />
          <View style={styles.amountRow}>
            <TextField
              label="Price / day"
              value={price}
              onChangeText={setPrice}
              keyboardType="decimal-pad"
              style={styles.amountInput}
            />
            <TextField
              label="Deposit"
              value={deposit}
              onChangeText={setDeposit}
              keyboardType="decimal-pad"
              style={styles.amountInput}
            />
          </View>
          <TextField
            label="Replacement price (optional)"
            value={replacement}
            onChangeText={setReplacement}
            keyboardType="decimal-pad"
          />
          <Text style={styles.hint}>
            What the whole set costs to replace, split across the pieces below.
          </Text>
          <TextField
            label="Size(s)"
            value={size}
            onChangeText={setSize}
            placeholder="e.g. S, M, L (comma-separated)"
            autoCapitalize="characters"
          />
          <TextField
            label="Color"
            value={color}
            onChangeText={setColor}
            placeholder="e.g. Emerald green"
          />
          <TextField
            label="Pieces in the set"
            value={pieces}
            onChangeText={setPieces}
            placeholder="e.g. Gown, Belt, Shawl (comma-separated)"
          />
          <Text style={styles.hint}>
            Staff tick these off at pick-up and again on return, so anything missing is caught at
            the counter.
          </Text>
          <Text style={styles.label}>Availability status</Text>
          <View style={styles.statuses}>
            {itemStatuses.map((value) => (
              <Button
                key={value}
                title={value === 'available' ? 'Available' : value === 'cleaning' ? 'Cleaning' : 'Repair'}
                variant={status === value ? 'primary' : 'secondary'}
                onPress={() => setStatus(value)}
                style={styles.statusButton}
              />
            ))}
          </View>
          <Button title="Save changes" loading={saving} onPress={save} />
        </Card>
        <Card style={styles.dangerCard}>
          <Text style={styles.dangerTitle}>Delete this item</Text>
          <Text style={styles.hint}>
            It leaves your inventory and the storefront for good. Bookings that already went out
            keep their own record, so your sales figures are unaffected.
          </Text>
          <Button
            title="Delete item"
            variant="secondary"
            icon="trash-outline"
            loading={removing}
            disabled={saving}
            onPress={remove}
          />
        </Card>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 17 },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { paddingTop: 22, paddingBottom: 28, gap: 8 },
  title: { color: colors.text, fontSize: 27, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 13, marginBottom: 11 },
  form: { gap: 17 },
  amountRow: { flexDirection: 'row', gap: 11 },
  amountInput: { flex: 1 },
  label: { color: colors.text, fontSize: 14, fontWeight: '600' },
  hint: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: -8 },
  dangerCard: { gap: 11, marginTop: 17 },
  dangerTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  statuses: { flexDirection: 'row', gap: 8 },
  statusButton: { flex: 1, minHeight: 45, paddingHorizontal: 8 },
  errorText: { color: colors.muted, fontSize: 15, textAlign: 'center' },
});
