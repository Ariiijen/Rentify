import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { ReactNode } from 'react';
import type { TextInputProps, TextStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import {
  createUserWithEmailAndPassword,
  signOut,
  signInWithEmailAndPassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';

import { auth, db } from '../../firebaseConfig';
import { colors, palette } from '@/constants/rentify-theme';
import { recordAudit } from '@/lib/audit';
import type { UserRole } from '@/types';

/** The pink button and tab gradient, from the two stops the design pairs. */
const PINK_GRADIENT = [palette.booked, palette.returned] as const;

const fieldTint = 'rgba(55, 52, 58, 0.06)';
const inkMuted = 'rgba(55, 52, 58, 0.6)';

/**
 * The browser draws its own focus ring, which clashes with the pink one below.
 * `outlineStyle` is a react-native-web style, so it is not in the RN types.
 */
const noWebOutline =
  Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : null;

type SignUpRole = Extract<UserRole, 'customer' | 'shop'>;

const ROLE_LABELS: Record<SignUpRole, string> = {
  customer: 'Customer',
  shop: 'Shop owner',
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getAuthErrorMessage(error: unknown) {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String(error.code)
      : '';

  switch (code) {
    case 'auth/invalid-email':
      return 'Enter a valid email address and try again.';
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'That email and password combination was not recognized.';
    case 'auth/email-already-in-use':
      return 'An account already exists for this email. Log in instead.';
    case 'auth/weak-password':
      return 'Choose a password with at least 6 characters.';
    case 'auth/network-request-failed':
      return 'Please check your internet connection and try again.';
    default:
      return 'We could not complete your request. Please try again.';
  }
}

interface FieldProps extends TextInputProps {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  /** Rendered inside the field, on the right, such as the password reveal. */
  action?: ReactNode;
}

function Field({ icon, label, action, style, ...props }: FieldProps) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.field}>
      <Ionicons name={icon} size={16} color={inkMuted} style={styles.fieldIcon} />
      <TextInput
        {...props}
        accessibilityLabel={label}
        placeholderTextColor={inkMuted}
        onFocus={(event) => {
          setFocused(true);
          props.onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          props.onBlur?.(event);
        }}
        style={[
          styles.input,
          noWebOutline,
          focused && styles.inputFocused,
          Boolean(action) && styles.inputWithAction,
          style,
        ]}
      />
      {action}
    </View>
  );
}

export default function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [role, setRole] = useState<SignUpRole>('customer');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const isSignUp = mode === 'signup';

  /**
   * Picking a different account type starts a different sign-in, so nothing
   * typed for the previous one should be left sitting in the boxes. Moving
   * between log in and sign up is the same person continuing, and keeps what
   * they have already typed.
   */
  const clearForm = () => {
    setFullName('');
    setPhone('');
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setError('');
  };

  const switchMode = (next: 'login' | 'signup') => {
    setMode(next);
    setError('');
  };

  const submit = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    setError('');

    if (!normalizedEmail || !password) {
      setError('Enter your email and password to continue.');
      return;
    }
    if (!EMAIL_PATTERN.test(normalizedEmail)) {
      setError('Enter a valid email address, like name@example.com.');
      return;
    }
    // Only on sign-up: a short password on the log-in tab is simply a wrong
    // password, and saying otherwise tells the visitor our policy instead.
    if (isSignUp && password.length < 6) {
      setError('Choose a password with at least 6 characters.');
      return;
    }
    if (isSignUp && !fullName.trim()) {
      setError('Enter your full name so the shop knows who is renting.');
      return;
    }

    setBusy(true);
    try {
      let signedInUser: User;
      if (isSignUp) {
        const credential = await createUserWithEmailAndPassword(
          auth,
          normalizedEmail,
          password,
        );
        const name = fullName.trim();
        await setDoc(doc(db, 'users', credential.user.uid), {
          email: normalizedEmail,
          role,
          fullName: name,
          phone: phone.trim() || null,
          createdAt: serverTimestamp(),
        });
        // Bookings label the customer from the auth profile, so the name has
        // to live there too or staff only ever see an email address.
        await updateProfile(credential.user, { displayName: name });
        signedInUser = credential.user;
      } else {
        const credential = await signInWithEmailAndPassword(auth, normalizedEmail, password);
        signedInUser = credential.user;
      }

      const profile = await getDoc(doc(db, 'users', signedInUser.uid));
      const savedRole: UserRole | undefined = profile.data()?.role;
      if (savedRole !== 'customer' && savedRole !== 'shop' && savedRole !== 'admin') {
        await signOut(auth);
        setError('Your account role is missing. Contact the shop administrator for help.');
        return;
      }
      if (profile.data()?.suspended === true) {
        await signOut(auth);
        setError(
          'This account has been suspended by a Rentify administrator. Contact the shop for help.',
        );
        return;
      }
      // Admins have no tab to pick, so the account-type check does not apply
      // to them; everyone else has to log in through the matching tab.
      if (!isSignUp && savedRole !== 'admin' && savedRole !== role) {
        await signOut(auth);
        setError(
          `This is a ${ROLE_LABELS[savedRole].toLowerCase()} account. Choose "${ROLE_LABELS[savedRole]}" above.`,
        );
        return;
      }
      // Recorded after every check has passed, so the log holds sign-ins that
      // actually granted access rather than rejected attempts.
      void recordAudit({
        action: isSignUp ? 'accountCreated' : 'login',
        actorRole: savedRole,
        summary: isSignUp ? `Created a ${savedRole} account.` : `Signed in as ${savedRole}.`,
      });

      router.replace(
        (savedRole === 'customer'
          ? '/(tabs)/(customer)/home'
          : savedRole === 'shop'
            ? '/(tabs)/(shop)/dashboard'
            : '/admin/overview') as Href,
      );
    } catch (reason) {
      setError(getAuthErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <LinearGradient
        colors={[palette.reserved, palette.cream, palette.reserved]}
        locations={[0, 0.5, 1]}
        style={styles.sky}
      />

      {/* Soft clouds along the bottom of the sky. */}
      <View pointerEvents="none" style={styles.cloudLayer}>
        <LinearGradient
          colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.92)']}
          style={styles.cloudFade}
        />
        <View style={[styles.cloud, styles.cloudLeft]} />
        <View style={[styles.cloud, styles.cloudCenter]} />
        <View style={[styles.cloud, styles.cloudRight]} />
      </View>

      <SafeAreaView edges={['top', 'bottom', 'left', 'right']} style={styles.safe}>
        <View style={styles.header}>
          <Text style={styles.wordmark}>Rentify</Text>
        </View>

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.keyboard}
        >
          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <LinearGradient
              colors={['rgba(255,206,216,0.5)', 'rgba(255,255,255,0.8)', 'rgba(255,255,255,0.9)']}
              style={styles.card}
            >
              {isSignUp ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Back to log in"
                  onPress={() => switchMode('login')}
                  style={styles.back}
                >
                  <Ionicons name="arrow-back" size={16} color={inkMuted} />
                  <Text style={styles.backText}>Back to log in</Text>
                </Pressable>
              ) : null}

              <View style={styles.badge}>
                <Ionicons
                  name={isSignUp ? 'person-add-outline' : 'log-in-outline'}
                  size={20}
                  color={colors.text}
                />
              </View>

              <Text style={styles.title}>
                {isSignUp ? 'Create your account' : 'Log in to Rentify'}
              </Text>
              <Text style={styles.subtitle}>
                {isSignUp
                  ? 'Join Rentify as a customer or a shop owner.'
                  : 'Rent smarter. Pick your account type to continue.'}
              </Text>

              <View style={styles.segment}>
                {(['customer', 'shop'] as SignUpRole[]).map((option) => {
                  const selected = role === option;
                  return (
                    <Pressable
                      key={option}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => {
                        setRole(option);
                        clearForm();
                      }}
                      style={styles.segmentButton}
                    >
                      {selected ? (
                        <LinearGradient colors={PINK_GRADIENT} style={styles.segmentFill} />
                      ) : null}
                      <Text style={[styles.segmentText, selected && styles.segmentTextActive]}>
                        {ROLE_LABELS[option]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.form}>
                {isSignUp ? (
                  <>
                    <Field
                      icon="person-outline"
                      label="Full name"
                      placeholder="Full name"
                      value={fullName}
                      onChangeText={setFullName}
                      autoComplete="name"
                      returnKeyType="next"
                    />
                    {role === 'customer' ? (
                      <Field
                        icon="call-outline"
                        label="Mobile number"
                        placeholder="Mobile number (09xx xxx xxxx)"
                        value={phone}
                        onChangeText={setPhone}
                        keyboardType="phone-pad"
                        autoComplete="tel"
                        returnKeyType="next"
                      />
                    ) : null}
                  </>
                ) : null}

                <Field
                  icon="mail-outline"
                  label="Email"
                  placeholder="Email"
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  autoComplete="email"
                  keyboardType="email-address"
                  returnKeyType="next"
                />

                <Field
                  icon="lock-closed-outline"
                  label="Password"
                  placeholder="Password"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoComplete={isSignUp ? 'new-password' : 'current-password'}
                  returnKeyType="done"
                  onSubmitEditing={() => void submit()}
                  action={
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                      onPress={() => setShowPassword((value) => !value)}
                      style={styles.reveal}
                    >
                      <Ionicons
                        name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                        size={16}
                        color={inkMuted}
                      />
                    </Pressable>
                  }
                />

                {/* Above the button rather than below it: the card is tall
                    enough in sign-up mode that anything under the button can
                    sit off the bottom of a phone screen. */}
                {error ? (
                  <Text accessibilityRole="alert" style={styles.error}>
                    {error}
                  </Text>
                ) : null}

                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => void submit()}
                  style={[styles.submit, busy && styles.submitBusy]}
                >
                  <LinearGradient colors={PINK_GRADIENT} style={styles.submitFill} />
                  <Text style={styles.submitText}>
                    {busy
                      ? 'Please wait…'
                      : `${isSignUp ? 'Sign up' : 'Log in'} as ${ROLE_LABELS[role].toLowerCase()}`}
                  </Text>
                </Pressable>
              </View>

              <View style={styles.switchRow}>
                <Text style={styles.switchText}>
                  {isSignUp ? 'Already have an account? ' : 'New to Rentify? '}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => switchMode(isSignUp ? 'login' : 'signup')}
                >
                  <Text style={styles.switchAction}>{isSignUp ? 'Log in' : 'Sign up'}</Text>
                </Pressable>
              </View>
            </LinearGradient>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: palette.reserved,
  },
  sky: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  cloudLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '50%',
  },
  cloudFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  cloud: {
    position: 'absolute',
    // Kept faint: React Native has no blur, so a crisper shape would read as a
    // rectangle rather than as a cloud.
    backgroundColor: 'rgba(255,255,255,0.4)',
    borderRadius: 999,
  },
  cloudLeft: { bottom: 92, left: -40, width: 260, height: 112 },
  cloudCenter: { bottom: 150, left: '28%', width: 300, height: 128 },
  cloudRight: { bottom: 104, right: -48, width: 250, height: 104 },
  safe: {
    flex: 1,
  },
  header: {
    alignItems: 'center',
    paddingTop: 16,
  },
  wordmark: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  keyboard: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  card: {
    width: '100%',
    maxWidth: 384,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.7)',
    padding: 28,
    shadowColor: '#9F3F5E',
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.2,
    shadowRadius: 30,
    elevation: 10,
  },
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    minHeight: 40,
    marginTop: -8,
    marginBottom: 2,
  },
  backText: {
    color: inkMuted,
    fontSize: 14,
    fontWeight: '600',
  },
  badge: {
    alignSelf: 'center',
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    shadowColor: '#9F3F5E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 3,
  },
  title: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    color: inkMuted,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 24,
  },
  segment: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(55,52,58,0.08)',
    marginBottom: 16,
  },
  segmentButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  segmentFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  segmentText: {
    color: 'rgba(55,52,58,0.7)',
    fontSize: 14,
    fontWeight: '600',
  },
  segmentTextActive: {
    color: colors.text,
  },
  form: {
    gap: 12,
  },
  field: {
    justifyContent: 'center',
  },
  fieldIcon: {
    position: 'absolute',
    left: 14,
    zIndex: 1,
  },
  input: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: fieldTint,
    paddingLeft: 38,
    paddingRight: 12,
    color: colors.text,
    fontSize: 15,
  },
  inputWithAction: {
    paddingRight: 40,
  },
  inputFocused: {
    backgroundColor: colors.surface,
    borderColor: palette.booked,
  },
  reveal: {
    position: 'absolute',
    right: 0,
    width: 40,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  submit: {
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginTop: 4,
    shadowColor: '#FFB1B1',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 3,
  },
  submitBusy: {
    opacity: 0.5,
  },
  submitFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  submitText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  error: {
    color: colors.danger,
    fontSize: 14,
    lineHeight: 20,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    marginTop: 24,
  },
  switchText: {
    color: 'rgba(55,52,58,0.7)',
    fontSize: 14,
  },
  switchAction: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
});
