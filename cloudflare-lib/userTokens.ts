import type { FirestoreRestClient } from './firestoreRest';

/**
 * Reads active FCM device tokens for a user from the Android app's subcollection
 * `/users/{uid}/fcmTokens/{tokenSha256Hash}` (skipping disabled entries), plus
 * any legacy top-level `fcmToken` / `fcmTokens` fields on `/users/{uid}`.
 */
export async function extractAllUserFcmTokens(
  db: FirestoreRestClient,
  userId: string,
  userData: Record<string, unknown> | null
): Promise<string[]> {
  const collected: string[] = [];

  if (userData) {
    if (typeof userData.fcmToken === 'string' && userData.fcmToken.trim()) {
      collected.push(userData.fcmToken.trim());
    }
    if (Array.isArray(userData.fcmTokens)) {
      for (const item of userData.fcmTokens) {
        if (typeof item === 'string' && item.trim()) {
          collected.push(item.trim());
        }
      }
    }
  }

  try {
    const tokenDocs = await db.listSubcollection('users', userId, 'fcmTokens', 25);
    for (const docSnap of tokenDocs) {
      const data = docSnap.data;
      if (!data) continue;
      if (data.enabled === false) continue;
      if (typeof data.token === 'string' && data.token.trim()) {
        collected.push(data.token.trim());
      }
    }
  } catch {
    // Subcollection may be absent or empty; continue with any legacy tokens found.
  }

  return Array.from(new Set(collected)).slice(0, 20);
}
