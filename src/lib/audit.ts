/**
 * Writing the admin-only audit log.
 *
 * Every entry is appended by the client that made the change. The security
 * rules allow create but never update or delete, so the log can grow but not
 * be rewritten, and only an admin can read it back.
 *
 * Auditing must never block the thing being audited: if the write fails the
 * helper logs to the console and resolves, so a flaky connection cannot stop
 * an attendant from confirming a booking.
 */
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';

import { auth, db } from '../../firebaseConfig';
import type { AuditAction, UserRole } from '@/types';

interface AuditInput {
  action: AuditAction;
  /** Who or what was acted on, when that is not the actor themselves. */
  targetId?: string;
  /** How the target should read in the log, usually an email or item name. */
  targetLabel?: string;
  /** One plain sentence describing the change. */
  summary?: string;
  /** The actor's role, when the caller already knows it. */
  actorRole?: UserRole;
}

export async function recordAudit(entry: AuditInput): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  try {
    await addDoc(collection(db, 'auditLogs'), {
      action: entry.action,
      actorId: user.uid,
      actorEmail: user.email ?? '',
      ...(entry.actorRole ? { actorRole: entry.actorRole } : {}),
      ...(entry.targetId ? { targetId: entry.targetId } : {}),
      ...(entry.targetLabel ? { targetLabel: entry.targetLabel } : {}),
      ...(entry.summary ? { summary: entry.summary } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.error(`Could not record the "${entry.action}" audit entry:`, error);
  }
}
