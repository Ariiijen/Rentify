/**
 * Picking and shrinking photos.
 *
 * Rentify stores photos as data URLs inside their Firestore document rather
 * than in a storage bucket, so every picture has to fit inside the 1 MiB
 * document limit alongside the rest of the document. A phone camera shot is
 * several megabytes, so instead of rejecting it we resize the long edge and
 * re-encode as JPEG, dropping quality a step at a time until it fits.
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

/** How large a photo may be in each role, as base64 characters. */
export const PHOTO_LIMITS = {
  /** A lone catalog photo shares its document with the rest of the item. */
  item: 700_000,
  /**
   * One shot in an item's gallery. Up to `MAX_ITEM_PHOTOS` of these share a
   * single document, so each gets roughly a quarter of the budget a lone
   * photo would have had. That is the price of a gallery without a storage
   * bucket, and it is why the cap is four rather than open-ended.
   */
  itemGallery: 200_000,
  /** Profile photos sit next to measurements and contact details. */
  avatar: 220_000,
  /**
   * The artwork behind a category card on the customer home. Each one has a
   * document to itself, so it can afford to be larger than an avatar without
   * weighing down anything else.
   */
  categoryCover: 300_000,
} as const;

export type PhotoKind = keyof typeof PHOTO_LIMITS;

/** How many photos one item may carry, given the 1 MiB document limit. */
export const MAX_ITEM_PHOTOS = 4;

/** Longest edge kept for each role, in pixels. */
const MAX_EDGE: Record<PhotoKind, number> = {
  item: 1200,
  itemGallery: 900,
  avatar: 512,
  categoryCover: 1000,
};

/** The crop frame the picker offers, matching where the photo ends up. */
const ASPECT: Record<PhotoKind, [number, number]> = {
  item: [3, 4],
  itemGallery: [3, 4],
  avatar: [1, 1],
  /** Category cards are wider than they are tall. */
  categoryCover: [4, 3],
};

/**
 * Quality steps tried in order. The first that fits wins, so a already-small
 * photo keeps its detail and only an oversized one is pushed down the list.
 */
const QUALITY_STEPS = [0.7, 0.55, 0.4, 0.25] as const;

export type PickPhotoSource = 'library' | 'camera';

export type PickPhotoResult =
  | { status: 'cancelled' }
  | { status: 'denied'; message: string }
  | { status: 'failed'; message: string }
  | {
      status: 'ok';
      /** A `data:image/jpeg;base64,…` URL, ready to write to Firestore. */
      dataUrl: string;
      /** Final encoded size in bytes, for the "Photo saved at 180 KB" note. */
      bytes: number;
    };

/** Rough byte count of a base64 string, which encodes 3 bytes per 4 chars. */
function base64Bytes(base64: string): number {
  return Math.floor((base64.length * 3) / 4);
}

/**
 * Resizes and compresses until the result fits `limit`, returning null when
 * even the lowest quality step is still too big.
 *
 * `size` is the picked image's own dimensions. They are needed because the
 * web backend does not work the missing side out of `height: null` the way
 * the native one does: it hands the null to the canvas and throws. Both
 * sides are therefore given in pixels, kept to the original ratio.
 */
async function compressToFit(
  uri: string,
  kind: PhotoKind,
  size: { width?: number; height?: number },
): Promise<string | null> {
  const limit = PHOTO_LIMITS[kind];
  let edge = MAX_EDGE[kind];
  const ratio =
    size.width && size.height && size.width > 0 ? size.height / size.width : null;

  // Two passes: the quality steps first, then the same steps at half the
  // dimensions. A photo that survives both is unusable rather than merely big.
  for (let pass = 0; pass < 2; pass += 1) {
    const context = ImageManipulator.manipulate(uri);
    // Without a known ratio there is nothing safe to resize to, so the
    // quality steps alone carry the photo down to the limit.
    if (ratio !== null) {
      context.resize({ width: edge, height: Math.round(edge * ratio) });
    }
    const rendered = await context.renderAsync();

    for (const compress of QUALITY_STEPS) {
      const result = await rendered.saveAsync({
        compress,
        format: SaveFormat.JPEG,
        base64: true,
      });
      if (result.base64 && result.base64.length <= limit) return result.base64;
    }
    edge = Math.round(edge / 2);
  }
  return null;
}

/**
 * Asks for the right permission, opens the picker, then shrinks the result.
 *
 * Returns a tagged result rather than throwing or showing its own alert, so
 * each screen can word the message for what the customer or attendant was
 * doing at the time.
 */
export async function pickCompressedPhoto(
  source: PickPhotoSource,
  kind: PhotoKind,
): Promise<PickPhotoResult> {
  try {
    const permission =
      source === 'library'
        ? await ImagePicker.requestMediaLibraryPermissionsAsync()
        : await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      return {
        status: 'denied',
        message:
          source === 'library'
            ? 'Allow photo library access to choose a photo.'
            : 'Allow camera access to take a photo.',
      };
    }

    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: ASPECT[kind],
      quality: 1,
    };
    const result =
      source === 'library'
        ? await ImagePicker.launchImageLibraryAsync(options)
        : await ImagePicker.launchCameraAsync(options);
    if (result.canceled || !result.assets[0]) return { status: 'cancelled' };

    const asset = result.assets[0];
    const base64 = await compressToFit(asset.uri, kind, {
      width: asset.width,
      height: asset.height,
    });
    if (!base64) {
      return {
        status: 'failed',
        message: 'This photo is too detailed to store. Try a tighter crop or another photo.',
      };
    }
    return {
      status: 'ok',
      dataUrl: `data:image/jpeg;base64,${base64}`,
      bytes: base64Bytes(base64),
    };
  } catch (error) {
    console.error(`Could not prepare a ${kind} photo from the ${source}:`, error);
    return { status: 'failed', message: 'We could not prepare that photo. Please try another.' };
  }
}

/** "182 KB", for the note shown under a chosen photo. */
export function formatPhotoSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}
