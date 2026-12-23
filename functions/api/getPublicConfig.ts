import { assertTargetConfig } from '../../cloudflare-lib/adminCore';
import { FirestoreRestClient } from '../../cloudflare-lib/firestoreRest';
import { getGoogleAccessToken } from '../../cloudflare-lib/googleAuth';
import {
  ApiError,
  DATABASE_ID,
  PROJECT_ID,
  type PagesFunctionContext,
} from '../../cloudflare-lib/types';

function publicHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=60',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

/**
 * Public read-only endpoint returning safe global feature flags for the Android app.
 * Never exposes secrets, user data, or admin metadata.
 * Keeps /appConfiguration/global locked down against direct unauthenticated Firestore writes.
 */
export function onRequestOptions(): Response {
  return new Response(null, { status: 204, headers: publicHeaders() });
}

export async function onRequestGet(context: PagesFunctionContext): Promise<Response> {
  try {
    assertTargetConfig(context.env);
    const accessToken = await getGoogleAccessToken(context.env);
    const db = new FirestoreRestClient(PROJECT_ID, DATABASE_ID, accessToken);
    const snap = await db.get('appConfiguration', 'global');
    const data = snap.exists && snap.data ? snap.data : {};

    const config = {
      maintenanceMode: data.maintenanceMode === true,
      communityEnabled: data.communityEnabled !== false,
      supportSubmissionEnabled: data.supportSubmissionEnabled !== false,
      announcementsEnabled: data.announcementsEnabled !== false,
      minimumAndroidVersion:
        typeof data.minimumAndroidVersion === 'string' ? data.minimumAndroidVersion : '',
      latestAndroidVersion:
        typeof data.latestAndroidVersion === 'string' ? data.latestAndroidVersion : '',
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null,
    };

    return new Response(JSON.stringify({ data: config }), {
      status: 200,
      headers: publicHeaders(),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      return new Response(
        JSON.stringify({ error: { code: error.code, message: error.message } }),
        { status: error.status, headers: { ...publicHeaders(), 'Cache-Control': 'no-store' } }
      );
    }
    return new Response(
      JSON.stringify({
        error: { code: 'internal', message: 'Unable to load app configuration right now.' },
      }),
      { status: 500, headers: { ...publicHeaders(), 'Cache-Control': 'no-store' } }
    );
  }
}
