/**
 * Swipeable item photos.
 *
 * Paging works the same on a phone and in a browser, so there is only one
 * gallery implementation to keep in step.
 */
import { useRef, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, radius, spacing } from '@/constants/rentify-theme';
import { useBreakpoint } from '@/hooks/use-breakpoint';

interface PhotoCarouselProps {
  photos: string[];
  /** Fixed height for the frame. Defaults to a portrait-ish crop. */
  height?: number;
}

export function PhotoCarousel({ photos, height }: PhotoCarouselProps) {
  const { width } = useWindowDimensions();
  const { isCompact } = useBreakpoint();
  const [index, setIndex] = useState(0);
  const scrollRef = useRef<ScrollViewInstance>(null);

  const frameWidth = isCompact ? width : Math.min(width, 640);
  const frameHeight = height ?? (isCompact ? 360 : 420);

  if (photos.length === 0) {
    return (
      <View style={[styles.fallback, { height: frameHeight }]}>
        <Ionicons name="shirt-outline" size={64} color={colors.primaryDark} />
        <Text style={styles.fallbackText}>No photos yet</Text>
      </View>
    );
  }

  return (
    <View>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(event) => {
          const page = Math.round(event.nativeEvent.contentOffset.x / frameWidth);
          setIndex(Math.max(0, Math.min(photos.length - 1, page)));
        }}
        style={{ height: frameHeight }}
      >
        {photos.map((uri, position) => (
          <Image
            key={`${uri.slice(0, 32)}-${position}`}
            source={{ uri }}
            style={{ width: frameWidth, height: frameHeight }}
            resizeMode="cover"
            accessibilityLabel={`Photo ${position + 1} of ${photos.length}`}
          />
        ))}
      </ScrollView>

      {photos.length > 1 ? (
        <View style={styles.dots}>
          {photos.map((uri, position) => (
            <Pressable
              key={`dot-${uri.slice(0, 16)}-${position}`}
              accessibilityRole="button"
              accessibilityLabel={`Show photo ${position + 1}`}
              onPress={() => {
                setIndex(position);
                scrollRef.current?.scrollTo({ x: position * frameWidth, animated: true });
              }}
              style={[styles.dot, position === index && styles.dotActive]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: {
    backgroundColor: colors.peach,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  fallbackText: { color: colors.muted, fontSize: 12 },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.sm,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.border,
  },
  dotActive: { backgroundColor: colors.primaryDark, width: 20 },
});
