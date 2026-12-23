/**
 * The customer's chat with the shop. One thread per customer, so this screen
 * never has to choose which conversation to open.
 */
import { useEffect, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { doc, getDoc } from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import { ChatThread } from '@/components/chat-thread';
import { ErrorState } from '@/components/ui/ErrorState';
import { useAuthUser } from '@/hooks/use-auth-user';
import type { UserProfile } from '@/types';

export default function CustomerMessagesScreen() {
  // Set when the chat is opened from a booking, so the shop sees what it is about.
  const { bookingId, about } = useLocalSearchParams<{ bookingId?: string; about?: string }>();
  const user = useAuthUser();
  const [senderName, setSenderName] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      try {
        const snapshot = await getDoc(doc(db, 'users', user.uid));
        if (cancelled) return;
        const data = snapshot.data() as Partial<UserProfile> | undefined;
        setSenderName(data?.fullName?.trim() || user.email?.split('@')[0]);
      } catch (error) {
        // The name only labels the message, so falling back is enough.
        console.error('Could not read the customer name for messaging:', error);
        setSenderName(user.email?.split('@')[0]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (!user) {
    return (
      <ErrorState
        fullScreen
        title="Sign in required"
        message="Sign in to message the shop about your rentals."
      />
    );
  }

  return (
    <ChatThread
      customerId={user.uid}
      role="customer"
      senderName={senderName}
      customerEmail={user.email ?? undefined}
      bookingId={bookingId}
      contextLabel={about ? `About your booking for ${about}` : undefined}
      emptyDescription="Ask the shop about sizes, fittings, dates, or anything you are unsure of."
    />
  );
}
