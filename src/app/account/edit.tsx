/**
 * The customer's profile form.
 *
 * Everything the shop needs to prepare a rental lives here: who the customer
 * is, how to reach them, how they want to collect, when the occasion is, and
 * their measurements. It is a separate screen rather than an inline form so
 * the profile tab can stay a summary.
 */
import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';

import { db } from '../../../firebaseConfig';
import { notify } from '@/components/ui/alert-host';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DateField } from '@/components/ui/DateField';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { Select } from '@/components/ui/Select';
import { TextField } from '@/components/ui/TextField';
import { colors, radius, spacing } from '@/constants/rentify-theme';
import { isValidDateKey } from '@/domain/dates';
import { useAuthUser } from '@/hooks/use-auth-user';
import { recordAudit } from '@/lib/audit';
import { formatPhotoSize, pickCompressedPhoto } from '@/lib/photos';
import { PICKUP_PREFERENCE_LABELS } from '@/types';
import type { Measurements, PickupPreference, UserProfile } from '@/types';

const PICKUP_OPTIONS = (
  Object.keys(PICKUP_PREFERENCE_LABELS) as PickupPreference[]
).map((value) => ({ value, label: PICKUP_PREFERENCE_LABELS[value] }));

/** The measurement boxes, in the order the spec lists them. */
const MEASUREMENT_FIELDS: { key: keyof Measurements; label: string; placeholder: string }[] = [
  { key: 'size', label: 'Usual size', placeholder: 'e.g. M' },
  { key: 'height', label: 'Height (cm)', placeholder: 'e.g. 165' },
  { key: 'bust', label: 'Chest / bust (cm)', placeholder: 'e.g. 88' },
  { key: 'waist', label: 'Waist (cm)', placeholder: 'e.g. 70' },
  { key: 'hips', label: 'Hips (cm)', placeholder: 'e.g. 95' },
];

export default function EditProfileScreen() {
  const user = useAuthUser();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [pickupPreference, setPickupPreference] = useState<PickupPreference>('inStore');
  const [eventDate, setEventDate] = useState('');
  const [measurements, setMeasurements] = useState<Measurements>({});
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoBytes, setPhotoBytes] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [pickingPhoto, setPickingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  // Read once rather than subscribing: a live snapshot would overwrite what
  // the customer is part-way through typing.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      try {
        const snapshot = await getDoc(doc(db, 'users', user.uid));
        if (cancelled) return;
        const data = (snapshot.data() ?? {}) as Partial<UserProfile>;
        setFullName(data.fullName ?? '');
        setPhone(data.phone ?? '');
        setAddress(data.address ?? '');
        setPickupPreference(data.pickupPreference ?? 'inStore');
        setEventDate(data.eventDate ?? '');
        setMeasurements(data.measurements ?? {});
        setPhotoUrl(data.photoUrl ?? '');
        setLoading(false);
        setLoadError(false);
      } catch (error) {
        if (cancelled) return;
        console.error('Could not load the profile for editing:', error);
        setLoadError(true);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, reloadCount]);

  const choosePhoto = async (source: 'library' | 'camera') => {
    setPickingPhoto(true);
    const result = await pickCompressedPhoto(source, 'avatar');
    setPickingPhoto(false);
    if (result.status === 'cancelled') return;
    if (result.status !== 'ok') {
      notify('Photo not added', result.message);
      return;
    }
    setPhotoUrl(result.dataUrl);
    setPhotoBytes(result.bytes);
  };

  const save = async () => {
    if (!user) {
      notify('Sign in required', 'Sign in again before saving your profile.');
      return;
    }
    if (eventDate && !isValidDateKey(eventDate)) {
      notify('Check the event date', 'Enter the date as YYYY-MM-DD, or leave it empty.');
      return;
    }

    setSaving(true);
    setSaved(false);
    try {
      await setDoc(
        doc(db, 'users', user.uid),
        {
          email: user.email ?? '',
          role: 'customer',
          fullName: fullName.trim(),
          phone: phone.trim(),
          address: address.trim(),
          pickupPreference,
          eventDate: eventDate.trim(),
          measurements,
          photoUrl,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      void recordAudit({
        action: 'accountUpdated',
        actorRole: 'customer',
        summary: 'Updated their own profile details.',
      });
      notify('Profile saved', 'The shop will see these details on your next booking.');
      setSaved(true);
      setTimeout(() => router.back(), 900);
    } catch (error) {
      console.error('Could not save the customer profile:', error);
      const code =
        typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
      notify(
        'Changes not saved',
        code === 'permission-denied'
          ? 'Firestore rejected this write. Check the rules allow you to update your own profile.'
          : 'We could not save your changes. Your edits are still here; please try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Loading fullScreen message="Loading your details…" />;

  if (loadError) {
    return (
      <ErrorState
        fullScreen
        title="Profile unavailable"
        message="We could not load your details. Check your connection and try again."
        onRetry={() => {
          setLoading(true);
          setLoadError(false);
          setReloadCount((count) => count + 1);
        }}
      />
    );
  }

  return (
    <Screen contained>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Photo</Text>
          <View style={styles.photoRow}>
            {photoUrl ? (
              <Image source={{ uri: photoUrl }} style={styles.avatar} />
            ) : (
              <View style={styles.avatarFallback}>
                <Ionicons name="person-outline" size={28} color={colors.primaryDark} />
              </View>
            )}
            <View style={styles.photoActions}>
              <Button
                title="Choose photo"
                variant="secondary"
                icon="image-outline"
                loading={pickingPhoto}
                onPress={() => void choosePhoto('library')}
              />
              <Button
                title="Take photo"
                variant="secondary"
                icon="camera-outline"
                disabled={pickingPhoto}
                onPress={() => void choosePhoto('camera')}
              />
              {photoUrl ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setPhotoUrl('');
                    setPhotoBytes(null);
                  }}
                  style={styles.removePhoto}
                >
                  <Text style={styles.removePhotoText}>Remove photo</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
          <Text style={styles.hint}>
            {photoBytes === null
              ? 'Photos are resized and compressed before they are saved.'
              : `Saved at about ${formatPhotoSize(photoBytes)} after compression.`}
          </Text>
        </Card>

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Contact</Text>
          <TextField
            label="Full name"
            value={fullName}
            onChangeText={setFullName}
            placeholder="How the shop should address you"
            editable={!saving}
          />
          <View>
            <Text style={styles.readOnlyLabel}>Email</Text>
            <Text style={styles.readOnlyValue}>{user?.email ?? 'Not available'}</Text>
            <Text style={styles.hint}>
              Your email is your sign-in, so it cannot be changed here.
            </Text>
          </View>
          <TextField
            label="Mobile number"
            value={phone}
            onChangeText={setPhone}
            placeholder="09XX XXX XXXX"
            keyboardType="phone-pad"
            editable={!saving}
          />
          <TextField
            label="Address"
            value={address}
            onChangeText={setAddress}
            placeholder="Street, barangay, city"
            editable={!saving}
            multiline
            textAlignVertical="top"
            style={styles.addressInput}
          />
        </Card>

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Rental preferences</Text>
          <Select
            label="Preferred pickup"
            options={PICKUP_OPTIONS}
            value={pickupPreference}
            onChange={setPickupPreference}
          />
          <DateField label="Event date" value={eventDate} onChangeText={setEventDate} />
          <Text style={styles.hint}>
            Telling the shop when your occasion is helps them hold the right dates for you.
          </Text>
        </Card>

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Measurements</Text>
          <View style={styles.measurementGrid}>
            {MEASUREMENT_FIELDS.map((field) => (
              <TextField
                key={field.key}
                label={field.label}
                value={measurements[field.key] ?? ''}
                onChangeText={(value) =>
                  setMeasurements((current) => ({ ...current, [field.key]: value }))
                }
                placeholder={field.placeholder}
                editable={!saving}
                style={styles.measurementInput}
              />
            ))}
          </View>
        </Card>

        <Button
          title="Save profile"
          successTitle="Profile saved"
          success={saved}
          loading={saving}
          onPress={() => void save()}
        />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  card: { gap: spacing.md },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  avatar: { width: 84, height: 84, borderRadius: radius.pill },
  avatarFallback: {
    width: 84,
    height: 84,
    borderRadius: radius.pill,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoActions: { flex: 1, minWidth: 0, gap: spacing.sm },
  removePhoto: { minHeight: 38, justifyContent: 'center' },
  removePhotoText: { color: colors.danger, fontSize: 12, fontWeight: '700' },
  hint: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  readOnlyLabel: { color: colors.muted, fontSize: 13, fontWeight: '500', marginBottom: 5 },
  readOnlyValue: { color: colors.text, fontSize: 14, fontWeight: '600', marginBottom: 4 },
  addressInput: { minHeight: 74, paddingTop: 11 },
  measurementGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  measurementInput: { width: '47%' },
});
