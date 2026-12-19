/**
 * The gallery editor on the add-item and edit-item forms.
 *
 * An item carries up to `MAX_ITEM_PHOTOS` shots so a customer can see the
 * back and the detail, not just the front. They all live in the item's own
 * Firestore document, which is why each is compressed harder than a lone
 * photo would be and why the cap is four.
 *
 * The first photo is the one the catalog and the booking cards show, so it
 * can be chosen rather than being whichever was added first.
 */
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { confirmAction, notify } from '@/components/ui/alert-host';
import { Button } from '@/components/ui/Button';
import { colors, radius, spacing } from '@/constants/rentify-theme';
import { MAX_ITEM_PHOTOS, pickCompressedPhoto } from '@/lib/photos';

interface PhotoGalleryFieldProps {
  photos: string[];
  onChange: (next: string[]) => void;
  /** True while a pick is in flight, so the buttons can show progress. */
  picking: boolean;
  onPickingChange: (picking: boolean) => void;
  disabled?: boolean;
}

export function PhotoGalleryField({
  photos,
  onChange,
  picking,
  onPickingChange,
  disabled = false,
}: PhotoGalleryFieldProps) {
  const full = photos.length >= MAX_ITEM_PHOTOS;

  const addPhoto = async (source: 'library' | 'camera') => {
    if (full) {
      notify(
        'That is the limit',
        `An item can carry ${MAX_ITEM_PHOTOS} photos. Remove one before adding another.`,
      );
      return;
    }

    onPickingChange(true);
    const result = await pickCompressedPhoto(source, 'itemGallery');
    onPickingChange(false);

    if (result.status === 'cancelled') return;
    if (result.status !== 'ok') {
      notify(
        result.status === 'denied' ? 'Photo access needed' : 'Photo unavailable',
        result.message,
      );
      return;
    }
    onChange([...photos, result.dataUrl]);
  };

  const removePhoto = async (index: number) => {
    const confirmed = await confirmAction(
      'Remove this photo?',
      index === 0 && photos.length > 1
        ? 'This is the main photo. The next one takes its place in the catalog.'
        : 'It will no longer be shown with this item.',
      { confirmLabel: 'Remove', destructive: true },
    );
    if (!confirmed) return;
    onChange(photos.filter((_, position) => position !== index));
  };

  const makeMain = (index: number) => {
    if (index === 0) return;
    const next = [...photos];
    const [moved] = next.splice(index, 1);
    onChange([moved, ...next]);
  };

  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text style={styles.label}>Photos</Text>
        <Text style={styles.count}>
          {photos.length} of {MAX_ITEM_PHOTOS}
        </Text>
      </View>

      {photos.length === 0 ? (
        <View style={styles.placeholder}>
          <Ionicons name="camera-outline" size={31} color={colors.primaryDark} />
          <Text style={styles.placeholderText}>Add at least two photos</Text>
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
          {photos.map((uri, index) => (
            <View key={`${index}-${uri.slice(-24)}`} style={styles.thumbWrap}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  index === 0 ? 'Main photo' : `Make photo ${index + 1} the main photo`
                }
                disabled={disabled || index === 0}
                onPress={() => makeMain(index)}
              >
                <Image source={{ uri }} style={styles.thumb} resizeMode="cover" />
              </Pressable>
              {index === 0 ? (
                <View style={styles.mainTag}>
                  <Text style={styles.mainTagText}>Main</Text>
                </View>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove photo ${index + 1}`}
                disabled={disabled}
                onPress={() => void removePhoto(index)}
                style={styles.remove}
              >
                <Ionicons name="close" size={14} color={colors.surface} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      )}

      <View style={styles.actions}>
        <Button
          title="Gallery"
          icon="images-outline"
          variant="secondary"
          loading={picking}
          disabled={disabled || full}
          onPress={() => void addPhoto('library')}
          style={styles.action}
        />
        <Button
          title="Camera"
          icon="camera-outline"
          variant="secondary"
          disabled={disabled || picking || full}
          onPress={() => void addPhoto('camera')}
          style={styles.action}
        />
      </View>

      <Text style={styles.note}>
        {photos.length > 1
          ? 'Tap a photo to make it the main one. Photos are compressed so the whole set fits in the item record.'
          : 'Photos are resized and compressed so the whole set fits in the item record.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { color: colors.text, fontSize: 14, fontWeight: '600' },
  count: { color: colors.muted, fontSize: 11, fontWeight: '700' },
  placeholder: {
    aspectRatio: 16 / 9,
    width: '100%',
    borderRadius: radius.sharp,
    backgroundColor: colors.lavender,
    borderStyle: 'dashed',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  placeholderText: { color: colors.muted, fontSize: 13 },
  strip: { flexDirection: 'row', gap: spacing.sm, paddingVertical: 2 },
  thumbWrap: { width: 108 },
  thumb: {
    width: 108,
    height: 144,
    borderRadius: radius.sharp,
    backgroundColor: colors.lavender,
  },
  mainTag: {
    position: 'absolute',
    left: 4,
    bottom: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sharp,
    backgroundColor: colors.primary,
  },
  mainTagText: { color: colors.onPrimary, fontSize: 10, fontWeight: '800' },
  remove: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 24,
    height: 24,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.text,
  },
  actions: { flexDirection: 'row', gap: 9 },
  action: { flex: 1, minHeight: 44 },
  note: { color: colors.muted, fontSize: 10, lineHeight: 15 },
});
