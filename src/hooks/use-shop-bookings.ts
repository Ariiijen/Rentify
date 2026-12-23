/**
 * Every booking belonging to the signed-in shop, live.
 *
 * The day sheet, reports and the customer list all ask the same question, so
 * they share one subscription shape rather than three slightly different
 * copies of it.
 */
import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import { useAuthUser } from '@/hooks/use-auth-user';
import type { Booking } from '@/types';

export interface ShopBookingsState {
  bookings: Booking[];
  loading: boolean;
  error: boolean;
  retry: () => void;
}

export function useShopBookings(): ShopBookingsState {
  const user = useAuthUser();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      query(collection(db, 'bookings'), where('shopId', '==', user.uid)),
      (snapshot) => {
        const rows = snapshot.docs.map(
          (entry) => ({ id: entry.id, ...entry.data() }) as Booking,
        );
        rows.sort((left, right) => (left.startDate ?? '').localeCompare(right.startDate ?? ''));
        setBookings(rows);
        setLoading(false);
        setError(false);
      },
      (loadError) => {
        console.error("Could not load the shop's bookings:", loadError);
        setLoading(false);
        setError(true);
      },
    );
  }, [user, reloadCount]);

  return {
    bookings,
    loading,
    error,
    retry: () => {
      setLoading(true);
      setError(false);
      setReloadCount((count) => count + 1);
    },
  };
}
