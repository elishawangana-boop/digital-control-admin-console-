interface ContactEnv {
  RESEND_API_KEY?: string;
  CONTACT_TO_EMAIL?: string;
  CONTACT_FROM_EMAIL?: string;
  CONTACT_WEBHOOK_URL?: string;
  ALLOWED_ORIGINS?: string;
}

interface PagesContext {
  request: Request;
  env: ContactEnv;
}

const MAX_BODY_BYTES = 16_384;
const MIN_ELAPSED_MS = 1200;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const VALID_PROJECT_TYPES = new Set([
  'Software Development',
  'Website Development',
  'AI & Automation',
  'Custom Digital Solutions',
  'General Inquiry',
]);

function checkOrigin(request: Request, env: ContactEnv): { allowed: boolean; header: string | null } {
  const origin = request.headers.get('Origin');
  if (!origin) return { allowed: true, header: null };

  const requestOrigin = new URL(request.url).origin;
  if (origin === requestOrigin) return { allowed: true, header: origin };

  const extra = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (extra.includes(origin)) return { allowed: true, header: origin };

  return { allowed: false, header: null };
}

function jsonResponse(body: unknown, status: number, originHeader: string | null): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin',
  };
  if (originHeader) {
    headers['Access-Control-Allow-Origin'] = originHeader;
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function stripControlChars(input: string): string {
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

export function onRequestOptions(context: PagesContext): Response {
  const origin = checkOrigin(context.request, context.env);
  if (!origin.allowed) {
    return new Response(null, { status: 403, headers: { Vary: 'Origin' } });
  }
  return new Response(null, {
    status: 204,
    headers: {
      ...(origin.header
        ? {
            'Access-Control-Allow-Origin': origin.header,
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
          }
        : {}),
      Vary: 'Origin',
    },
  });
}

/**
 * Secure server-side contact form endpoint for EW Digital Labs.
 * Isolated completely from the Digital Control Admin Console.
 *
 * Configure delivery secrets in Cloudflare Pages -> Settings -> Variables & Secrets:
 *   Option A (Email via Resend): RESEND_API_KEY + CONTACT_TO_EMAIL (+ optional CONTACT_FROM_EMAIL)
 *   Option B (Webhook): CONTACT_WEBHOOK_URL (https://...)
 *
 * Never pretends a message was sent if neither delivery integration is configured.
 */
export async function onRequestPost(context: PagesContext): Promise<Response> {
  const origin = checkOrigin(context.request, context.env);
  if (!origin.allowed) {
    return jsonResponse(
      { error: { code: 'permission_denied', message: 'Cross-origin request denied.' } },
      403,
      null
    );
  }

  const rawText = await context.request.text();
  if (new TextEncoder().encode(rawText).byteLength > MAX_BODY_BYTES) {
    return jsonResponse(
      { error: { code: 'invalid_argument', message: 'Request payload is too large.' } },
      413,
      origin.header
    );
  }

  let data: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Not an object');
    }
    data = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse(
      { error: { code: 'invalid_argument', message: 'Invalid JSON request body.' } },
      400,
      origin.header
    );
  }

  // Honeypot spam trap — silently reject bots without revealing the trap.
  if (typeof data.website === 'string' && data.website.trim().length > 0) {
    return jsonResponse(
      { error: { code: 'spam_rejected', message: 'Unable to accept submission.' } },
      400,
      origin.header
    );
  }

  // Minimum elapsed fill time guard against automated instant POST bots.
  if (typeof data.elapsedMs === 'number' && data.elapsedMs >= 0 && data.elapsedMs < MIN_ELAPSED_MS) {
    return jsonResponse(
      { error: { code: 'rate_limited', message: 'Please wait a moment before submitting.' } },
      429,
      origin.header
    );
  }

  const name = typeof data.name === 'string' ? stripControlChars(data.name) : '';
  const email = typeof data.email === 'string' ? stripControlChars(data.email) : '';
  const projectType = typeof data.projectType === 'string' ? stripControlChars(data.projectType) : '';
  const message = typeof data.message === 'string' ? stripControlChars(data.message) : '';

  if (name.length < 2 || name.length > 100) {
    return jsonResponse(
      { error: { code: 'invalid_argument', message: 'Please provide a valid name (2–100 characters).' } },
      400,
      origin.header
    );
  }
  if (!EMAIL_PATTERN.test(email) || email.length > 160) {
    return jsonResponse(
      { error: { code: 'invalid_argument', message: 'Please provide a valid email address.' } },
      400,
      origin.header
    );
  }
  if (!VALID_PROJECT_TYPES.has(projectType)) {
    return jsonResponse(
      { error: { code: 'invalid_argument', message: 'Please select a valid project type.' } },
      400,
      origin.header
    );
  }
  if (message.length < 10 || message.length > 3000) {
    return jsonResponse(
      { error: { code: 'invalid_argument', message: 'Message must be between 10 and 3,000 characters.' } },
      400,
      origin.header
    );
  }

  const resendApiKey = context.env.RESEND_API_KEY?.trim();
  const toEmail = context.env.CONTACT_TO_EMAIL?.trim();
  const fromEmail = context.env.CONTACT_FROM_EMAIL?.trim() || 'EW Digital Labs <onboarding@resend.dev>';
  const webhookUrl = context.env.CONTACT_WEBHOOK_URL?.trim();

  if (resendApiKey && toEmail) {
    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        reply_to: email,
        subject: `[EW Digital Labs] ${projectType} — ${name}`,
        text: `Name: ${name}\nEmail: ${email}\nProject Type: ${projectType}\n\n${message}`,
      }),
    });

    if (!emailRes.ok) {
      return jsonResponse(
        {
          error: {
            code: 'delivery_failed',
            message: 'Inquiry could not be delivered right now. Please try again later.',
          },
        },
        502,
        origin.header
      );
    }

    return jsonResponse(
      { ok: true, message: 'Thank you. Your inquiry has been received.' },
      200,
      origin.header
    );
  }

  if (webhookUrl && webhookUrl.startsWith('https://')) {
    const hookRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'ew-digital-labs-website',
        name,
        email,
        projectType,
        message,
        submittedAt: new Date().toISOString(),
      }),
    });

    if (!hookRes.ok) {
      return jsonResponse(
        {
          error: {
            code: 'delivery_failed',
            message: 'Inquiry could not be delivered right now. Please try again later.',
          },
        },
        502,
        origin.header
      );
    }

    return jsonResponse(
      { ok: true, message: 'Thank you. Your inquiry has been received.' },
      200,
      origin.header
    );
  }

  return jsonResponse(
    {
      error: {
        code: 'not_configured',
        message:
          'Online message delivery is not yet configured for this site. Add RESEND_API_KEY + CONTACT_TO_EMAIL (or CONTACT_WEBHOOK_URL) in Cloudflare Pages Secrets to enable delivery.',
      },
    },
    503,
    origin.header
  );
}
