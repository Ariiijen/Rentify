/**
 * Every cost recorded by the signed-in shop, live.
 *
 * Shared by the costs screen, the sales tracker and reports, so all three
 * subtract the same spending from the same income.
 */
import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import { useAuthUser } from '@/hooks/use-auth-user';
import type { Expense } from '@/types';

export interface ShopExpensesState {
  expenses: Expense[];
  loading: boolean;
  error: boolean;
  retry: () => void;
}

export function useShopExpenses(): ShopExpensesState {
  const user = useAuthUser();
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      query(collection(db, 'expenses'), where('shopId', '==', user.uid)),
      (snapshot) => {
        setExpenses(
          snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }) as Expense),
        );
        setLoading(false);
        setError(false);
      },
      (loadError) => {
        console.error('Could not load shop costs:', loadError);
        setLoading(false);
        setError(true);
      },
    );
  }, [user, reloadCount]);

  return {
    expenses,
    loading,
    error,
    retry: () => {
      setLoading(true);
      setError(false);
      setReloadCount((count) => count + 1);
    },
  };
}
