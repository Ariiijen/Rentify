import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';

import { db } from '../../firebaseConfig';

interface ShopPoliciesState {
  depositPolicy: string;
  paymentDetails: string;
  loading: boolean;
}

const EMPTY: ShopPoliciesState = {
  depositPolicy: '',
  paymentDetails: '',
  loading: false,
};

/**
 * The shop's own wording for how to pay and when a deposit comes back.
 *
 * Rentify records payments but never moves money, so this text is the whole
 * of the payment instruction a customer gets. Both booking screens show it
 * before anyone commits, which is why it lives in a hook rather than being
 * fetched ad hoc.
 */
export function useShopPolicies(shopId: string | undefined): ShopPoliciesState {
  // The shop that produced the text is kept alongside it, so a cart that
  // switches shops reports the new shop as loading rather than showing the
  // previous shop's bank details until the snapshot lands.
  const [loaded, setLoaded] = useState({ shopId: '', depositPolicy: '', paymentDetails: '' });

  useEffect(() => {
    if (!shopId) return;
    return onSnapshot(
      doc(db, 'users', shopId),
      (snapshot) => {
        const policies = (snapshot.data()?.policies ?? {}) as Record<string, unknown>;
        setLoaded({
          shopId,
          depositPolicy:
            typeof policies.depositPolicy === 'string' ? policies.depositPolicy : '',
          paymentDetails:
            typeof policies.paymentDetails === 'string' ? policies.paymentDetails : '',
        });
      },
      (error) => {
        console.error('Could not load shop payment details:', error);
        setLoaded({ shopId, depositPolicy: '', paymentDetails: '' });
      },
    );
  }, [shopId]);

  if (!shopId) return EMPTY;
  if (loaded.shopId !== shopId) return { ...EMPTY, loading: true };
  return {
    depositPolicy: loaded.depositPolicy,
    paymentDetails: loaded.paymentDetails,
    loading: false,
  };
}
