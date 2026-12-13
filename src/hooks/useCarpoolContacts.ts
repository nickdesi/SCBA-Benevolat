import { useState, useEffect } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';

/**
 * Subscribes to private carpool contact phone numbers for a match.
 * Only active for authenticated users (protected by Firestore rules).
 */
export const useCarpoolContacts = (
  gameId: string,
  isAuthenticated: boolean,
): Record<string, string> => {
  const [contacts, setContacts] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isAuthenticated || !gameId) {
      setContacts({});
      return;
    }

    const contactsRef = collection(db, 'matches', gameId, 'carpool_contacts');
    const unsubscribe = onSnapshot(
      contactsRef,
      (snapshot) => {
        const next: Record<string, string> = {};
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          if (typeof data.phone === 'string' && data.phone.trim()) {
            next[docSnap.id] = data.phone;
          }
        });
        setContacts(next);
      },
      (error) => {
        console.warn('[useCarpoolContacts] Snapshot error:', error.code || error.message);
        setContacts({});
      },
    );

    return () => unsubscribe();
  }, [gameId, isAuthenticated]);

  return contacts;
};
