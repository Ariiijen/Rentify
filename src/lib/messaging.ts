/**
 * Sending and reading messages between a customer and the shop.
 *
 * There is one thread per customer, at `conversations/{customerId}`, with the
 * messages beneath it. Keying the thread on the customer's uid means the
 * security rules can tell whose thread it is from the document id alone, and
 * a single-shop pilot never has to pick which shop a customer is writing to.
 */
import {
  addDoc,
  collection,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';

import { auth, db } from '../../firebaseConfig';
import { notifyCustomer } from '@/lib/notifications';

export const MAX_MESSAGE_LENGTH = 2000;

export function conversationRef(customerId: string) {
  return doc(db, 'conversations', customerId);
}

export function messagesRef(customerId: string) {
  return collection(db, 'conversations', customerId, 'messages');
}

interface SendMessageInput {
  customerId: string;
  body: string;
  senderRole: 'customer' | 'shop';
  senderName?: string;
  /** Set when the chat was opened from a booking, so staff have context. */
  bookingId?: string;
  /** Written onto the thread the first time a customer starts one. */
  customerEmail?: string;
}

/**
 * Appends a message and updates the thread's preview and unread count.
 *
 * The two writes are deliberately not a transaction: the message is the
 * record and must land, while the preview is a convenience for the inbox. If
 * the second write fails the message is still there and the next send will
 * correct the preview.
 */
export async function sendMessage(input: SendMessageInput): Promise<void> {
  const body = input.body.trim();
  if (!body) return;
  const user = auth.currentUser;
  if (!user) throw new Error('Cannot send a message while signed out.');

  const thread = conversationRef(input.customerId);
  const existing = await getDoc(thread);
  if (!existing.exists()) {
    await setDoc(thread, {
      customerId: input.customerId,
      ...(input.senderRole === 'customer' && input.senderName
        ? { customerName: input.senderName }
        : {}),
      ...(input.customerEmail ? { customerEmail: input.customerEmail } : {}),
      unreadForShop: 0,
      unreadForCustomer: 0,
      createdAt: serverTimestamp(),
    });
  }

  await addDoc(messagesRef(input.customerId), {
    body: body.slice(0, MAX_MESSAGE_LENGTH),
    senderId: user.uid,
    senderRole: input.senderRole,
    ...(input.senderName ? { senderName: input.senderName } : {}),
    ...(input.bookingId ? { bookingId: input.bookingId } : {}),
    createdAt: serverTimestamp(),
  });

  await updateDoc(thread, {
    customerId: input.customerId,
    lastMessage: body.slice(0, 140),
    lastSenderRole: input.senderRole,
    lastMessageAt: serverTimestamp(),
    ...(input.senderRole === 'customer'
      ? { unreadForShop: increment(1) }
      : { unreadForCustomer: increment(1) }),
  });

  // The shop's own unread count lives on the thread and shows in its inbox,
  // so only the customer needs telling.
  if (input.senderRole === 'shop') {
    void notifyCustomer({
      userId: input.customerId,
      type: 'message',
      title: 'The shop replied',
      body: body.slice(0, 140),
      href: '/messages',
    });
  }
}

/**
 * Clears the unread counter for whichever side just opened the thread.
 *
 * Failures are swallowed: not clearing a badge is a cosmetic problem, and it
 * should never stop a thread from opening.
 */
export async function markThreadRead(
  customerId: string,
  reader: 'customer' | 'shop',
): Promise<void> {
  try {
    const thread = conversationRef(customerId);
    const existing = await getDoc(thread);
    if (!existing.exists()) return;
    await updateDoc(thread, {
      customerId,
      ...(reader === 'shop' ? { unreadForShop: 0 } : { unreadForCustomer: 0 }),
    });
  } catch (error) {
    console.error(`Could not clear the unread count for the ${reader}:`, error);
  }
}
