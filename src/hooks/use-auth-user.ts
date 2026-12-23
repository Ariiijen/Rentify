import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';

import { auth } from '../../firebaseConfig';

/**
 * The signed-in user as state, rather than a one-off read.
 *
 * `auth.currentUser` is a plain property, so a screen that reads it while
 * rendering keeps whatever it saw when it mounted. A Firestore listener
 * keyed on that uid then carries on running after someone signs out, and
 * the rules deny it under the next account — which is where
 * "Missing or insufficient permissions" on the shop dashboard came from.
 * Subscribing instead re-renders on the change, so the effect's cleanup
 * closes the listener before it can be rejected.
 */
export function useAuthUser(): User | null {
  const [user, setUser] = useState<User | null>(auth.currentUser);

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  return user;
}
