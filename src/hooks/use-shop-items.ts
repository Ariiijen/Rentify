/**
 * The signed-in shop's listed catalog, live.
 *
 * Archived pieces are filtered out, so nothing that has been taken off the
 * storefront can be booked at the counter or occupy a calendar row.
 */
import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import { isListed } from '@/domain/catalog';
import { useAuthUser } from '@/hooks/use-auth-user';
import type { Item } from '@/types';

export interface ShopItemsState {
  items: Item[];
  loading: boolean;
  error: boolean;
  retry: () => void;
}

export function useShopItems(): ShopItemsState {
  const user = useAuthUser();
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      query(collection(db, 'items'), where('shopId', '==', user.uid)),
      (snapshot) => {
        const rows = snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }) as Item);
        rows.sort((left, right) => (left.name ?? '').localeCompare(right.name ?? ''));
        setItems(rows.filter(isListed));
        setLoading(false);
        setError(false);
      },
      (loadError) => {
        console.error('Could not load the shop catalog:', loadError);
        setLoading(false);
        setError(true);
      },
    );
  }, [user, reloadCount]);

  return {
    items,
    loading,
    error,
    retry: () => {
      setLoading(true);
      setError(false);
      setReloadCount((count) => count + 1);
    },
  };
}
