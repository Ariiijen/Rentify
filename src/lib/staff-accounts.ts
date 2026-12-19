/**
 * Creating shop accounts from the admin screens.
 *
 * `createUserWithEmailAndPassword` signs the new account in on whichever Auth
 * instance it is given, which would throw the admin out of their own session.
 * Rentify runs without a server, so there is no Admin SDK to create the user
 * on the admin's behalf; instead the work is done on a throwaway second
 * Firebase app with in-memory persistence. The admin's session lives on the
 * primary app and is never touched, and the temporary session is discarded
 * along with the app as soon as the profile document is written.
 *
 * The new account's own profile write is what satisfies the security rules:
 * `users/{uid}` may only be created by the account it belongs to, so the
 * write has to come from the second app rather than from the admin.
 */
import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  inMemoryPersistence,
  initializeAuth,
  sendPasswordResetEmail,
  signOut,
} from 'firebase/auth';
import { doc, getFirestore, serverTimestamp, setDoc } from 'firebase/firestore';

import { auth } from '../../firebaseConfig';
import { firebaseConfig } from '../../firebaseOptions';

export interface CreateStaffInput {
  email: string;
  password: string;
  /** The attendant or owner's name, shown in the staff list. */
  fullName: string;
  /** The storefront name this account represents. */
  shopName?: string;
}

export class StaffAccountError extends Error {}

/** Turns a Firebase auth error code into something an admin can act on. */
function describeAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'That email already has a Rentify account.';
    case 'auth/invalid-email':
      return 'That email address is not valid.';
    case 'auth/weak-password':
      return 'Choose a password of at least six characters.';
    case 'auth/network-request-failed':
      return 'We could not reach Rentify. Check your connection and try again.';
    default:
      return 'We could not create this account. Please try again.';
  }
}

/**
 * Creates a shop account and its profile document.
 *
 * Returns the new account's uid. Throws `StaffAccountError` with a message
 * that is safe to show an admin.
 */
export async function createStaffAccount(input: CreateStaffInput): Promise<string> {
  const name = `rentify-staff-setup-${Date.now()}`;
  const secondaryApp = initializeApp(firebaseConfig, name);

  try {
    const secondaryAuth = initializeAuth(secondaryApp, { persistence: inMemoryPersistence });
    const credential = await createUserWithEmailAndPassword(
      secondaryAuth,
      input.email.trim(),
      input.password,
    );
    const uid = credential.user.uid;

    await setDoc(doc(getFirestore(secondaryApp), 'users', uid), {
      email: input.email.trim(),
      role: 'shop',
      fullName: input.fullName.trim(),
      ...(input.shopName?.trim() ? { shopName: input.shopName.trim() } : {}),
      suspended: false,
      createdAt: serverTimestamp(),
    });

    await signOut(secondaryAuth);
    return uid;
  } catch (error) {
    console.error('Could not create the staff account:', error);
    throw new StaffAccountError(describeAuthError(error));
  } finally {
    // Leaving the app registered would leak a listener and block a second
    // attempt from reusing the name.
    await deleteApp(secondaryApp).catch((reason: unknown) => {
      console.error('Could not dispose of the temporary Firebase app:', reason);
    });
  }
}

/**
 * Sends a password reset email for any account.
 *
 * This is the only password action available without the Admin SDK: an admin
 * cannot set someone else's password, but they can send them the link that
 * lets them set their own.
 */
export async function sendStaffPasswordReset(email: string): Promise<void> {
  try {
    await sendPasswordResetEmail(auth, email.trim());
  } catch (error) {
    console.error('Could not send the staff password reset email:', error);
    throw new StaffAccountError('We could not send the reset email. Please try again.');
  }
}
