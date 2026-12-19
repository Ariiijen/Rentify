import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import type { TypeRulesMap } from '@/domain/rules';
import type { ItemTypeRules } from '@/types';

interface TypeRulesState {
  rules: TypeRulesMap;
  loading: boolean;
  error: boolean;
}

/**
 * Live per-clothing-type late fee and buffer days.
 *
 * Both booking flows need these before writing, so they are kept in a hook
 * rather than fetched ad hoc by each screen.
 */
export function useTypeRules(reloadKey: number = 0): TypeRulesState {
  const [state, setState] = useState<TypeRulesState>({
    rules: {},
    loading: true,
    error: false,
  });

  useEffect(() => {
    return onSnapshot(
      collection(db, 'itemTypeRules'),
      (snapshot) => {
        const rules: TypeRulesMap = {};
        snapshot.docs.forEach((entry) => {
          rules[entry.id] = { type: entry.id, ...entry.data() } as ItemTypeRules;
        });
        setState({ rules, loading: false, error: false });
      },
      (error) => {
        console.error('Could not load clothing type rules:', error);
        // Falling back to defaults keeps booking possible while offline.
        setState({ rules: {}, loading: false, error: true });
      },
    );
  }, [reloadKey]);

  return state;
}
