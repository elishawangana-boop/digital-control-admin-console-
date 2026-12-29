export const ANNOUNCEMENT_TOPIC = 'community_announcements';

export interface FcmDispatchResult {
  status: 'sent' | 'partial' | 'failed' | 'queued';
  targetCount: number;
  successCount: number;
  failureCount: number;
  deliveryNote: string;
}

interface FcmErrorPayload {
  error?: {
    code?: number;
    status?: string;
    message?: string;
  };
}

function parseFcmError(text: string): { status?: string; message: string } {
  try {
    const parsed = JSON.parse(text) as FcmErrorPayload;
    return {
      status: parsed.error?.status,
      message: parsed.error?.message || text,
    };
  } catch {
    return { message: text };
  }
}

async function sendSingleFcmMessage(
  projectId: string,
  accessToken: string,
  message: Record<string, unknown>
): Promise<{ ok: true } | { ok: false; httpStatus: number; status?: string; message: string }> {
  const url = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ message }),
  });

  if (res.ok) {
    return { ok: true };
  }

  const parsed = parseFcmError(await res.text());
  return {
    ok: false,
    httpStatus: res.status,
    status: parsed.status,
    message: parsed.message,
  };
}

/**
 * Dispatches an admin announcement to the FCM topic subscribed to by the Android app.
 * Never fabricates a "sent" result — gracefully reports "queued" if FCM IAM permission
 * or API enablement is not yet configured on the service account.
 */
export async function sendTopicAnnouncement(params: {
  projectId: string;
  accessToken: string;
  topic?: string;
  title: string;
  body: string;
  notificationId: string;
}): Promise<FcmDispatchResult> {
  const topic = params.topic ?? ANNOUNCEMENT_TOPIC;
  const result = await sendSingleFcmMessage(params.projectId, params.accessToken, {
    topic,
    notification: {
      title: params.title,
      body: params.body,
    },
    data: {
      notificationId: params.notificationId,
      source: 'admin_announcement',
    },
    android: {
      priority: 'high',
    },
  });

  if (result.ok) {
    return {
      status: 'sent',
      targetCount: 1,
      successCount: 1,
      failureCount: 0,
      deliveryNote: `Delivered to FCM topic "${topic}". Devices subscribed in the Android app receive this notification.`,
    };
  }

  if (result.httpStatus === 403 || result.status === 'PERMISSION_DENIED') {
    return {
      status: 'queued',
      targetCount: 0,
      successCount: 0,
      failureCount: 0,
      deliveryNote:
        'Saved as queued. To enable live FCM push delivery, grant "Firebase Cloud Messaging Admin" (roles/firebasecloudmessaging.admin) to your Cloudflare service account in Google Cloud Console.',
    };
  }

  return {
    status: 'failed',
    targetCount: 1,
    successCount: 0,
    failureCount: 1,
    deliveryNote: `FCM delivery error: ${result.message.slice(0, 240)}`,
  };
}

/**
 * Dispatches an admin announcement directly to one user's saved FCM device token(s).
 */
export async function sendDeviceTokenAnnouncement(params: {
  projectId: string;
  accessToken: string;
  tokens: string[];
  title: string;
  body: string;
  notificationId: string;
}): Promise<FcmDispatchResult> {
  const uniqueTokens = Array.from(
    new Set(params.tokens.map((t) => t.trim()).filter((t) => t.length > 10 && t.length <= 4096))
  ).slice(0, 20);

  if (uniqueTokens.length === 0) {
    return {
      status: 'queued',
      targetCount: 0,
      successCount: 0,
      failureCount: 0,
      deliveryNote:
        'Saved as queued: no FCM device token is stored on this user record yet (fcmToken / fcmTokens).',
    };
  }

  let successCount = 0;
  let failureCount = 0;
  let permissionDenied = false;
  let lastError = '';

  for (const token of uniqueTokens) {
    const res = await sendSingleFcmMessage(params.projectId, params.accessToken, {
      token,
      notification: {
        title: params.title,
        body: params.body,
      },
      data: {
        notificationId: params.notificationId,
        source: 'admin_announcement',
      },
      android: {
        priority: 'high',
      },
    });
    if (res.ok) {
      successCount += 1;
    } else if (res.httpStatus === 403 || res.status === 'PERMISSION_DENIED') {
      permissionDenied = true;
      break;
    } else {
      failureCount += 1;
      lastError = res.message;
    }
  }

  if (permissionDenied) {
    return {
      status: 'queued',
      targetCount: 0,
      successCount: 0,
      failureCount: 0,
      deliveryNote:
        'Saved as queued. Grant "Firebase Cloud Messaging Admin" (roles/firebasecloudmessaging.admin) to your Cloudflare service account to enable push delivery.',
    };
  }

  const targetCount = successCount + failureCount;
  if (successCount === targetCount) {
    return {
      status: 'sent',
      targetCount,
      successCount,
      failureCount,
      deliveryNote: `Sent to ${successCount} registered device(s) via FCM.`,
    };
  }
  if (successCount > 0) {
    return {
      status: 'partial',
      targetCount,
      successCount,
      failureCount,
      deliveryNote: `Sent to ${successCount} of ${targetCount} device(s). Last error: ${lastError.slice(0, 180)}`,
    };
  }
  return {
    status: 'failed',
    targetCount,
    successCount,
    failureCount,
    deliveryNote: `FCM delivery failed for all ${targetCount} device(s). Last error: ${lastError.slice(0, 180)}`,
  };
}
