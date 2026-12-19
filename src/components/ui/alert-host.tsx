/**
 * Cross-platform dialogs.
 *
 * `Alert.alert` from React Native is a no-op in react-native-web, so every
 * message it carries would be silently swallowed on the website. These
 * helpers render a themed modal instead, which behaves the same on the
 * website and in the app.
 *
 * Mount `<AlertHost />` once in the root layout, then call `notify` or
 * `confirmAction` from anywhere, including outside React.
 */
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, radius, spacing } from '@/constants/rentify-theme';

export interface AlertAction {
  label: string;
  /** Styles the button as the dangerous choice. */
  destructive?: boolean;
  /** Marks the button that a dismissal should resolve to. */
  cancel?: boolean;
}

interface AlertRequest {
  title: string;
  message?: string;
  actions: AlertAction[];
  resolve: (index: number) => void;
}

let listener: ((request: AlertRequest | null) => void) | null = null;
const queue: AlertRequest[] = [];

function push(request: AlertRequest) {
  queue.push(request);
  if (queue.length === 1) listener?.(request);
}

function next() {
  queue.shift();
  listener?.(queue[0] ?? null);
}

/**
 * Shows a dialog and resolves with the index of the chosen action.
 * A dismissal resolves to the cancel action, or the last action.
 */
export function showAlert(
  title: string,
  message?: string,
  actions: AlertAction[] = [{ label: 'OK' }],
): Promise<number> {
  return new Promise((resolve) => {
    if (!listener) {
      // Without a host mounted there is nothing to show, so do not hang.
      console.warn(`AlertHost is not mounted; dropping dialog: ${title}`);
      resolve(0);
      return;
    }
    push({ title, message, actions, resolve });
  });
}

/** A message with a single acknowledgement button. */
export function notify(title: string, message?: string): void {
  void showAlert(title, message);
}

/** True when the user picked the confirming action. */
export async function confirmAction(
  title: string,
  message: string,
  options: { confirmLabel?: string; cancelLabel?: string; destructive?: boolean } = {},
): Promise<boolean> {
  const chosen = await showAlert(title, message, [
    { label: options.cancelLabel ?? 'Cancel', cancel: true },
    { label: options.confirmLabel ?? 'Confirm', destructive: options.destructive },
  ]);
  return chosen === 1;
}

export function AlertHost() {
  const [request, setRequest] = useState<AlertRequest | null>(null);

  useEffect(() => {
    listener = setRequest;
    return () => {
      listener = null;
    };
  }, []);

  const choose = (index: number) => {
    request?.resolve(index);
    next();
  };

  const dismiss = () => {
    if (!request) return;
    const cancelIndex = request.actions.findIndex((action) => action.cancel);
    choose(cancelIndex >= 0 ? cancelIndex : request.actions.length - 1);
  };

  return (
    <Modal
      visible={request !== null}
      transparent
      animationType="fade"
      onRequestClose={dismiss}
    >
      <Pressable style={styles.backdrop} onPress={dismiss} accessibilityLabel="Close dialog">
        {/* Swallows taps so pressing the card itself does not dismiss it. */}
        <Pressable style={styles.card} onPress={() => {}}>
          <Text style={styles.title}>{request?.title}</Text>
          {request?.message ? <Text style={styles.message}>{request.message}</Text> : null}
          <View style={styles.actions}>
            {(request?.actions ?? []).map((action, index) => (
              <Pressable
                key={`${action.label}-${index}`}
                accessibilityRole="button"
                onPress={() => choose(index)}
                style={({ pressed }) => [
                  styles.action,
                  action.cancel && styles.actionCancel,
                  pressed && styles.actionPressed,
                ]}
              >
                <Text
                  style={[
                    styles.actionText,
                    action.cancel && styles.actionTextCancel,
                    action.destructive && styles.actionTextDestructive,
                  ]}
                >
                  {action.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(43, 43, 43, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: radius.sharp,
    padding: spacing.xl,
    gap: spacing.sm,
  },
  title: { color: colors.text, fontSize: 17, fontWeight: '800' },
  message: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  actions: { gap: spacing.sm, marginTop: spacing.sm },
  action: {
    minHeight: 46,
    borderRadius: radius.sharp,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  actionCancel: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionPressed: { opacity: 0.85 },
  actionText: { color: colors.onPrimary, fontSize: 14, fontWeight: '700' },
  actionTextCancel: { color: colors.text },
  actionTextDestructive: { color: colors.onPrimary },
});
