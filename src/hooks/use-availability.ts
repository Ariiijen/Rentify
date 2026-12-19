/**
 * Which items are free for a requested date range.
 *
 * Reads the same `itemLocks` documents the booking transaction writes, so the
 * browse filter and the booking itself cannot disagree about availability.
 */
import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import { isRangeFree } from '@/domain/availability';
import { addDays, isValidDateKey } from '@/domain/dates';
import { rulesForType } from '@/domain/rules';
import type { TypeRulesMap } from '@/domain/rules';
import type { ItemLock } from '@/types';

interface AvailabilityState {
  /** Null while no valid range is requested, so callers can skip filtering. */
  isFree: ((itemId: string, type: string | null | undefined) => boolean) | null;
  loading: boolean;
  error: boolean;
}

/** Longest buffer any type holds, so the lock window covers cleaning days. */
function widestBuffer(typeRules: TypeRulesMap): number {
  const values = Object.values(typeRules).map((rule) => rule?.bufferDays ?? 0);
  return values.length > 0 ? Math.max(...values, 0) : 0;
}

export function useAvailability(
  startDate: string,
  endDate: string,
  typeRules: TypeRulesMap,
): AvailabilityState {
  const active = isValidDateKey(startDate) && isValidDateKey(endDate) && startDate <= endDate;
  const windowEnd = active ? addDays(endDate, widestBuffer(typeRules) + 1) : '';
  const request = active ? `${startDate}|${windowEnd}` : '';

  // The answer is stamped with the range it belongs to, so loading and error
  // are derived rather than reset from inside the effect.
  const [answer, setAnswer] = useState<{
    request: string;
    locks: ItemLock[];
    error: boolean;
  } | null>(null);

  useEffect(() => {
    if (!request) return;
    return onSnapshot(
      query(
        collection(db, 'itemLocks'),
        where('date', '>=', startDate),
        where('date', '<=', windowEnd),
      ),
      (snapshot) => {
        setAnswer({
          request,
          locks: snapshot.docs.map((entry) => entry.data() as ItemLock),
          error: false,
        });
      },
      (reason) => {
        console.error('Could not check availability for those dates:', reason);
        setAnswer({ request, locks: [], error: true });
      },
    );
  }, [request, startDate, windowEnd]);

  const current = answer?.request === request ? answer : null;
  const loading = Boolean(request) && current === null;
  const error = current?.error ?? false;

  const blockedByItem = useMemo(() => {
    const map = new Map<string, Set<string>>();
    (current?.locks ?? []).forEach((lock) => {
      const dates = map.get(lock.itemId) ?? new Set<string>();
      dates.add(lock.date);
      map.set(lock.itemId, dates);
    });
    return map;
  }, [current]);

  const isFree = useMemo(() => {
    if (!active) return null;
    return (itemId: string, type: string | null | undefined) => {
      const blocked = blockedByItem.get(itemId);
      if (!blocked) return true;
      const { bufferDays } = rulesForType(type, typeRules);
      return isRangeFree(itemId, { startDate, endDate, bufferDays }, blocked);
    };
  }, [active, blockedByItem, startDate, endDate, typeRules]);

  return { isFree, loading, error };
}
