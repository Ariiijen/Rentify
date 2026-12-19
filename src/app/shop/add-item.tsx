import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';

import { auth, db } from '../../../firebaseConfig';
import { notify } from '@/components/ui/alert-host';
import { PhotoGalleryField } from '@/components/photo-gallery-field';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Screen } from '@/components/ui/Screen';
import { Select } from '@/components/ui/Select';
import { TextField } from '@/components/ui/TextField';
import { colors } from '@/constants/rentify-theme';
import { CATEGORIES } from '@/domain/categories';
import type { Category } from '@/domain/categories';

const categories = CATEGORIES;

export default function ShopAddItemScreen() {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<Category>(categories[0]);
  const [price, setPrice] = useState('');
  const [deposit, setDeposit] = useState('');
  const [replacement, setReplacement] = useState('');
  const [size, setSize] = useState('');
  const [color, setColor] = useState('');
  const [pieces, setPieces] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [pickingPhoto, setPickingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const user = auth.currentUser;
    const parsedPrice = Number(price);
    const parsedDeposit = Number(deposit);
    const parsedReplacement = replacement.trim() ? Number(replacement) : 0;
    const sizes = size.split(',').map((entry) => entry.trim()).filter(Boolean);
    const setPieces = pieces.split(',').map((entry) => entry.trim()).filter(Boolean);
    if (!user) {
      notify('Sign in required', 'Sign in as a shop owner to add inventory.');
      return;
    }
    if (!name.trim() || !price.trim() || !deposit.trim() || !size.trim()) {
      notify('Complete the form', 'Add a name, price, deposit, and size.');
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
      await addDoc(collection(db, 'items'), {
        shopId: user.uid,
        name: name.trim(),
        type: category,
        price: parsedPrice,
        deposit: parsedDeposit,
        replacementPrice: parsedReplacement,
        size: sizes[0],
        sizes,
        color: color.trim(),
        // The first photo is what the catalog shows, and older screens still
        // read `photoUrl`, so both stay in step.
        photoUrl: photos[0] ?? '',
        photoUrls: photos,
        setPieces,
        status: 'available',
        createdAt: serverTimestamp(),
      });
      notify('Item added', 'Your item is now in your inventory.');
      router.replace('/(tabs)/(shop)/inventory' as Href);
    } catch (error) {
      console.error('Could not save shop inventory item:', error);
      notify('Item not saved', 'We could not add this item. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Add new item</Text>
        <Text style={styles.subtitle}>Add a piece to your rental collection.</Text>
        <Card style={styles.form}>
          <PhotoGalleryField
            photos={photos}
            onChange={setPhotos}
            picking={pickingPhoto}
            onPickingChange={setPickingPhoto}
            disabled={saving}
          />
          <TextField
            label="Item name"
            value={name}
            onChangeText={setName}
            placeholder="e.g. Embroidered evening gown"
            maxLength={80}
          />
          <Select
            label="Category"
            options={categories}
            value={category}
            onChange={setCategory}
          />
          <View style={styles.amountRow}>
            <TextField
              label="Price / day"
              value={price}
              onChangeText={setPrice}
              placeholder="0.00"
              keyboardType="decimal-pad"
              style={styles.amountInput}
            />
            <TextField
              label="Deposit"
              value={deposit}
              onChangeText={setDeposit}
              placeholder="0.00"
              keyboardType="decimal-pad"
              style={styles.amountInput}
            />
          </View>
          <TextField
            label="Replacement price (optional)"
            value={replacement}
            onChangeText={setReplacement}
            placeholder="0.00"
            keyboardType="decimal-pad"
          />
          <Text style={styles.hint}>
            What the whole set costs to replace. Split across the pieces below, so staff have a
            figure to quote when one does not come back.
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
          <Button title="Save item" loading={saving} onPress={save} />
        </Card>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 17 },
  content: { paddingTop: 22, paddingBottom: 28, gap: 8 },
  title: { color: colors.text, fontSize: 27, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 13, marginBottom: 11 },
  form: { gap: 16 },
  label: { color: colors.text, fontSize: 14, fontWeight: '600' },
  hint: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: -8 },
  amountRow: { flexDirection: 'row', gap: 11 },
  amountInput: { flex: 1 },
});
