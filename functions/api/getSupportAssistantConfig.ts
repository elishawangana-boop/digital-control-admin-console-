import { createAdminHandler, requireActiveAdmin } from '../../cloudflare-lib/adminCore';
import {
  normalizeSupportAssistantConfig,
  SUPPORT_ASSISTANT_DOC_ID,
} from '../../cloudflare-lib/supportAssistant';

/**
 * Returns the Support Assistant knowledge base and tone configuration alongside
 * whether a server-side GEMINI_API_KEY is available in this environment.
 * Never returns the API key or secret values.
 */
const endpoint = createAdminHandler(async (ctx) => {
  await requireActiveAdmin(ctx, 'support.manage');
  const snap = await ctx.db.get('appConfiguration', SUPPORT_ASSISTANT_DOC_ID);
  const config = normalizeSupportAssistantConfig(snap.exists ? snap.data : null);
  const aiConfigured =
    typeof ctx.env.GEMINI_API_KEY === 'string' && ctx.env.GEMINI_API_KEY.trim().length > 0;

  return {
    config,
    isDefault: !snap.exists,
    aiConfigured,
  };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
