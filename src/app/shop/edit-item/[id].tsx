import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { doc, onSnapshot, updateDoc } from 'firebase/firestore';

import { db } from '../../../../firebaseConfig';
import { notify } from '@/components/ui/alert-host';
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

  useEffect(() => {
    if (!id || !user) return;
    return onSnapshot(
      doc(db, 'items', id),
      (snapshot) => {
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
  statuses: { flexDirection: 'row', gap: 8 },
  statusButton: { flex: 1, minHeight: 45, paddingHorizontal: 8 },
  errorText: { color: colors.muted, fontSize: 15, textAlign: 'center' },
});
