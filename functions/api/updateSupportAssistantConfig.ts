import {
  createAdminHandler,
  optionalString,
  requireActiveAdmin,
  requireOwner,
  requireStrictBoolean,
  requireString,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import {
  normalizeAssistantTone,
  SUPPORT_ASSISTANT_DOC_ID,
} from '../../cloudflare-lib/supportAssistant';
import { ApiError } from '../../cloudflare-lib/types';

/**
 * Owner-only endpoint to update the Digital Control Support Assistant guide
 * (knowledge base, tone, escalation rules, signature, enabled toggle).
 */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'configuration.manage');
  requireOwner(actor);

  const enabled = requireStrictBoolean(ctx.payload.enabled, 'enabled');
  const toneRaw = requireString(ctx.payload.tone, 'tone', 1, 20);
  if (toneRaw !== 'friendly' && toneRaw !== 'professional' && toneRaw !== 'concise') {
    throw new ApiError('invalid-argument', 'tone must be friendly, professional, or concise.');
  }
  const tone = normalizeAssistantTone(toneRaw);
  const knowledgeBase = requireString(ctx.payload.knowledgeBase, 'knowledgeBase', 10, 8000);
  const escalationRules = requireString(ctx.payload.escalationRules, 'escalationRules', 10, 3000);
  const signature = optionalString(ctx.payload.signature, 'signature', 300) ?? '';

  await ctx.db.runTransaction(async (tx) => {
    const existing = await tx.get('appConfiguration', SUPPORT_ASSISTANT_DOC_ID);
    const next = {
      enabled,
      tone,
      knowledgeBase,
      escalationRules,
      signature,
      updatedAt: SERVER_TIMESTAMP,
      updatedBy: actor.uid,
    };
    if (existing.exists) {
      tx.update('appConfiguration', SUPPORT_ASSISTANT_DOC_ID, next);
    } else {
      tx.create('appConfiguration', SUPPORT_ASSISTANT_DOC_ID, next);
    }
  });

  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'support.assistant_config_updated',
    targetResource: `appConfiguration/${SUPPORT_ASSISTANT_DOC_ID}`,
    result: 'success',
    metadata: {
      enabled,
      tone,
      knowledgeBaseLength: knowledgeBase.length,
    },
  });

  return {
    config: {
      enabled,
      tone,
      knowledgeBase,
      escalationRules,
      signature,
      updatedAt: new Date().toISOString(),
      updatedBy: actor.uid,
    },
  };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
