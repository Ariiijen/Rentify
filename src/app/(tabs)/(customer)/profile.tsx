import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { signOut, sendPasswordResetEmail } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { Ionicons } from '@expo/vector-icons';

import { auth, db } from '../../../../firebaseConfig';
import { confirmAction, notify } from '@/components/ui/alert-host';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { Loading } from '@/components/ui/Loading';
import { Screen } from '@/components/ui/Screen';
import { colors, palette, radius, spacing } from '@/constants/rentify-theme';
import { formatDisplayDate } from '@/domain/dates';
import { useAuthUser } from '@/hooks/use-auth-user';
import { PICKUP_PREFERENCE_LABELS } from '@/types';
import type { UserProfile } from '@/types';

interface LinkRowProps {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
  badge?: number;
  onPress: () => void;
}

function LinkRow({ icon, title, description, badge, onPress }: LinkRowProps) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.linkRow}>
      <View style={styles.linkIcon}>
        <Ionicons name={icon} size={20} color={colors.primaryDark} />
      </View>
      <View style={styles.linkCopy}>
        <Text style={styles.linkTitle}>{title}</Text>
        <Text style={styles.linkDescription} numberOfLines={2}>
          {description}
        </Text>
      </View>
      {badge ? (
        <View style={styles.unreadPip}>
          <Text style={styles.unreadPipText}>{badge > 9 ? '9+' : badge}</Text>
        </View>
      ) : null}
      <Ionicons name="chevron-forward" size={17} color={colors.muted} />
    </Pressable>
  );
}

function DetailCell({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailCell}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

export default function CustomerProfileScreen() {
  const user = useAuthUser();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [resetting, setResetting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      doc(db, 'users', user.uid),
      (snapshot) => {
        setProfile({ id: snapshot.id, ...(snapshot.data() ?? {}) } as UserProfile);
        setLoadError(false);
        setLoading(false);
      },
      (error) => {
        console.error('Could not load customer profile:', error);
        setLoadError(true);
        setLoading(false);
      },
    );
  }, [user, reloadCount]);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      doc(db, 'conversations', user.uid),
      (snapshot) => setUnread(Number(snapshot.data()?.unreadForCustomer ?? 0)),
      (error) => {
        // Only the badge depends on this, so a failure stays in the console.
        console.error('Could not load the message badge:', error);
      },
    );
  }, [user]);

  const logout = async () => {
    const confirmed = await confirmAction(
      'Log out of Rentify?',
      'You will need to sign in again to see your bookings and wishlist.',
      { confirmLabel: 'Log out', destructive: true },
    );
    if (!confirmed) return;
    setSigningOut(true);
    try {
      await signOut(auth);
    } catch (error) {
      console.error('Could not sign out:', error);
      notify('Sign out failed', 'Please try again.');
      setSigningOut(false);
    }
  };

  const resetPassword = async () => {
    if (!user?.email) {
      notify('Email unavailable', 'Your account does not have an email address.');
      return;
    }
    setResetting(true);
    try {
      await sendPasswordResetEmail(auth, user.email);
      notify('Reset email sent', `Check ${user.email} for a password reset link.`);
    } catch (error) {
      console.error('Could not send password reset email:', error);
      notify('Reset email not sent', 'Please try again in a moment.');
    } finally {
      setResetting(false);
    }
  };

  const displayName =
    profile?.fullName?.trim() || user?.email?.split('@')[0] || 'Rentify member';
  const measurements = profile?.measurements ?? {};
  const measurementSummary = [
    measurements.size ? `Size ${measurements.size}` : null,
    measurements.height ? `Height ${measurements.height}cm` : null,
    measurements.bust ? `Chest ${measurements.bust}cm` : null,
    measurements.waist ? `Waist ${measurements.waist}cm` : null,
    measurements.hips ? `Hips ${measurements.hips}cm` : null,
  ]
    .filter(Boolean)
    .join('  ·  ');

  return (
    <Screen edges={['left', 'right']} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.identity}>
            {profile?.photoUrl ? (
              <Image source={{ uri: profile.photoUrl }} style={styles.avatar} />
            ) : (
              <View style={styles.avatarFallback}>
                <Ionicons name="person-outline" size={27} color={colors.primaryDark} />
              </View>
            )}
            <View style={styles.identityText}>
              <Text style={styles.name} numberOfLines={1}>
                {displayName}
              </Text>
              <Text style={styles.email} numberOfLines={1}>
                {user?.email ?? 'No email on file'}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Edit profile"
              onPress={() => router.push('/account/edit' as Href)}
              style={styles.headerAction}
            >
              <Ionicons name="create-outline" size={21} color={colors.text} />
            </Pressable>
          </View>
        </View>

        <Card style={styles.card}>
          <View style={styles.cardHeading}>
            <Text style={styles.cardTitle}>My details</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/account/edit' as Href)}
              style={styles.editLink}
            >
              <Text style={styles.editLinkText}>Edit</Text>
            </Pressable>
          </View>

          {loading ? (
            <Loading message="Loading your details…" />
          ) : loadError ? (
            <ErrorState
              title="Details unavailable"
              message="We could not load your profile. Check your connection and try again."
              onRetry={() => {
                setLoading(true);
                setLoadError(false);
                setReloadCount((count) => count + 1);
              }}
            />
          ) : (
            <>
              <View style={styles.detailGrid}>
                <DetailCell label="Mobile number" value={profile?.phone || 'Not added'} />
                <DetailCell
                  label="Preferred pickup"
                  value={PICKUP_PREFERENCE_LABELS[profile?.pickupPreference ?? 'inStore']}
                />
                <DetailCell label="Address" value={profile?.address || 'Not added'} />
                <DetailCell
                  label="Event date"
                  value={profile?.eventDate ? formatDisplayDate(profile.eventDate) : 'Not set'}
                />
              </View>
              <View style={styles.measurementBlock}>
                <Text style={styles.detailLabel}>Measurements</Text>
                <Text style={styles.measurementText}>
                  {measurementSummary || 'Your measurements are not set yet.'}
                </Text>
              </View>
            </>
          )}
        </Card>

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>My rentals</Text>
          <LinkRow
            icon="chatbubble-ellipses-outline"
            title="Messages"
            description="Ask the shop about sizes, dates or a piece you have your eye on."
            badge={unread}
            onPress={() => router.push('/messages' as Href)}
          />
          <LinkRow
            icon="time-outline"
            title="Rental history"
            description="Everything you have rented, with dates and what you paid."
            onPress={() => router.push('/account/history' as Href)}
          />
          <LinkRow
            icon="heart-outline"
            title="Wishlist"
            description="The pieces you have saved for later."
            onPress={() => router.push('/(tabs)/(customer)/wishlist' as Href)}
          />
        </Card>

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Help</Text>
          <LinkRow
            icon="help-circle-outline"
            title="FAQ"
            description="Answers to the questions the shop is asked most."
            onPress={() => router.push('/info/faq' as Href)}
          />
          <LinkRow
            icon="list-outline"
            title="How it works"
            description="Renting with Rentify, from browsing to returning."
            onPress={() => router.push('/info/how-it-works' as Href)}
          />
          <LinkRow
            icon="calendar-outline"
            title="Book a fitting"
            description="Try a piece on in store before you commit to the dates."
            onPress={() => router.push('/info/book-a-fitting' as Href)}
          />
        </Card>

        <View style={styles.accountActions}>
          <Pressable
            accessibilityRole="button"
            onPress={() => void resetPassword()}
            disabled={resetting}
            style={styles.footerAction}
          >
            <Text style={styles.footerText}>
              {resetting ? 'Sending reset email…' : 'Reset password'}
            </Text>
          </Pressable>
          <Button
            title={signingOut ? 'Logging out…' : 'Log out'}
            icon="log-out-outline"
            variant="dark"
            disabled={signingOut}
            onPress={() => void logout()}
            style={styles.logoutButton}
          />
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: 0, backgroundColor: colors.background },
  content: { paddingBottom: spacing.xl, gap: spacing.md },
  header: {
    backgroundColor: palette.reserved,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg,
  },
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  avatar: { width: 52, height: 52, borderRadius: radius.pill },
  avatarFallback: {
    width: 52,
    height: 52,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityText: { flex: 1, minWidth: 0, gap: 2 },
  name: { color: colors.text, fontSize: 18, fontWeight: '700' },
  email: { color: colors.text, fontSize: 11 },
  headerAction: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  card: { marginHorizontal: spacing.lg, padding: spacing.lg, gap: spacing.md },
  cardHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  editLink: { minHeight: 36, justifyContent: 'center' },
  editLinkText: { color: colors.primaryDark, fontSize: 12, fontWeight: '700' },
  detailGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  detailCell: { flexGrow: 1, flexBasis: '42%', minWidth: 0, gap: 3 },
  detailLabel: { color: colors.muted, fontSize: 11 },
  detailValue: { color: colors.text, fontSize: 13, fontWeight: '600', lineHeight: 18 },
  measurementBlock: {
    gap: 3,
    borderTopWidth: 1,
    borderTopColor: colors.hairlineSoft,
    paddingTop: spacing.md,
  },
  measurementText: { color: colors.text, fontSize: 12, lineHeight: 18, fontWeight: '600' },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56 },
  linkIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.sharp,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkCopy: { flex: 1, minWidth: 0, gap: 2 },
  linkTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  linkDescription: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  unreadPip: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadPipText: { color: colors.onPrimary, fontSize: 10, fontWeight: '700' },
  accountActions: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  footerAction: { minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  footerText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  logoutButton: { alignSelf: 'center', paddingHorizontal: spacing.xl },
});
