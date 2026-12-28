import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text } from 'react-native';
import type { PressableProps, StyleProp, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, hardShadow, radius } from '@/constants/rentify-theme';

/** `dark` is the design's ink button: white label, used for the hero call to action. */
type ButtonVariant = 'primary' | 'secondary' | 'dark';

interface ButtonProps extends Omit<PressableProps, 'children'> {
  title: string;
  variant?: ButtonVariant;
  loading?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: StyleProp<ViewStyle>;
  magnetic?: boolean;
  success?: boolean;
  successTitle?: string;
}

export function Button({
  title,
  variant = 'primary',
  loading = false,
  disabled = false,
  icon,
  style,
  magnetic = false,
  success = false,
  successTitle,
  ...props
}: ButtonProps) {
  const [hovered, setHovered] = useState(false);
  const [lift] = useState(() => new Animated.Value(0));
  const [pulse] = useState(() => new Animated.Value(1));
  const [ring] = useState(() => new Animated.Value(0));
  const isDisabled = disabled || loading;
  const foreground = variant === 'dark' ? colors.surface : colors.text;

  useEffect(() => {
    Animated.timing(lift, {
      toValue: magnetic && hovered ? -3 : 0,
      duration: 180,
      useNativeDriver: true,
    }).start();
  }, [hovered, lift, magnetic]);

  useEffect(() => {
    if (!success) return;
    pulse.setValue(1);
    ring.setValue(0);
    Animated.parallel([
      Animated.sequence([
        Animated.spring(pulse, { toValue: 1.06, damping: 8, stiffness: 220, useNativeDriver: true }),
        Animated.spring(pulse, { toValue: 1, damping: 10, stiffness: 180, useNativeDriver: true }),
      ]),
      Animated.sequence([
        Animated.timing(ring, { toValue: 1, duration: 260, useNativeDriver: true }),
        Animated.timing(ring, { toValue: 0, duration: 420, useNativeDriver: true }),
      ]),
    ]).start();
  }, [pulse, ring, success]);

  return (
    <Animated.View
      style={[
        styles.wrapper,
        style,
        {
          transform: [
            { translateY: lift },
            { scale: pulse },
          ],
        },
      ]}
    >
      {success ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.successRing,
            {
              opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0, 0.55] }),
              transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.12] }) }],
            },
          ]}
        />
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: isDisabled, busy: loading }}
        disabled={isDisabled}
        onHoverIn={(event) => {
          setHovered(true);
          props.onHoverIn?.(event);
        }}
        onHoverOut={(event) => {
          setHovered(false);
          props.onHoverOut?.(event);
        }}
        style={({ pressed }) => [
          styles.button,
          styles[variant],
          isDisabled && styles.disabled,
          pressed && !isDisabled && styles.pressed,
        ]}
        {...props}
      >
        {loading ? (
          <ActivityIndicator color={foreground} />
        ) : (
          <>
            <Ionicons
              name={success ? 'checkmark-circle-outline' : (icon ?? 'ellipse-outline')}
              size={success ? 18 : icon ? 17 : 0}
              color={foreground}
            />
            <Text style={[styles.label, { color: foreground }]}>
              {success && successTitle ? successTitle : title}
            </Text>
          </>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignSelf: 'stretch',
  },
  successRing: {
    position: 'absolute',
    top: -5,
    right: -5,
    bottom: -5,
    left: -5,
    borderRadius: radius.sharp,
    borderWidth: 2,
    borderColor: colors.primaryDark,
  },
  button: {
    minHeight: 46,
    borderRadius: radius.sharp,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  primary: {
    backgroundColor: colors.primary,
    ...hardShadow,
  },
  secondary: {
    // Outlined rather than filled, so it stays clearly below the pink primary.
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  dark: {
    backgroundColor: colors.text,
    ...hardShadow,
  },
  disabled: {
    opacity: 0.55,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.99 }],
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
  },
});
