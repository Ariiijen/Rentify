/**
 * Telling a customer that something happened to their booking.
 *
 * Rentify runs without Cloud Functions, so there is no server to raise these:
 * the attendant or admin who made the change writes the notification as part
 * of making it. That means a modified client could skip one, which is the
 * same limit the audit log carries — a notification is a courtesy, and the
 * booking itself is always the record.
 *
 * Writes never throw. Failing to post a notification must not undo or block
 * the confirmation, decline or override that prompted it.
 */
import {
  addDoc,
  collection,
  doc,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import type { NotificationType } from '@/types';

/** Enough to fill the bell's panel without paging. */
export const MAX_NOTIFICATIONS = 30;

interface NotifyInput {
  /** The customer being told. */
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  /** Where tapping it should go, as an expo-router path. */
  href?: string;
}

export async function notifyCustomer(input: NotifyInput): Promise<void> {
  try {
    await addDoc(collection(db, 'notifications'), {
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      ...(input.href ? { href: input.href } : {}),
      readAt: null,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.error('Could not post a notification:', error);
  }
}

/** The customer's own notifications, newest first. */
export function notificationsQuery(userId: string) {
  return query(
    collection(db, 'notifications'),
    where('userId', '==', userId),
    orderBy('createdAt', 'desc'),
    limit(MAX_NOTIFICATIONS),
  );
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { readAt: serverTimestamp() });
  } catch (error) {
    console.error('Could not mark the notification read:', error);
  }
}

export async function markAllNotificationsRead(notificationIds: string[]): Promise<void> {
  if (notificationIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    notificationIds.forEach((notificationId) => {
      batch.update(doc(db, 'notifications', notificationId), { readAt: serverTimestamp() });
    });
    await batch.commit();
  } catch (error) {
    console.error('Could not mark the notifications read:', error);
  }
}
