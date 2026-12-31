import { isOwnerRole } from '@/lib/tools/roles';
import type { ToolContext, ToolRole, ToolActor } from '@/lib/tools/types';
import type { SupabaseClient } from '@supabase/supabase-js';

// Builds the context a tool runs with, for a signed-in coach. The feature switches are read from the database, so a
// switch turned off takes effect on the next call. The audit row is written by the database, with the actor.

export async function buildToolContext(args: {
  supabase: SupabaseClient;
  accountId: string;
  userId: string;
  isOwner: boolean;
  actor?: ToolActor;
}): Promise<ToolContext> {
  const role: ToolRole = isOwnerRole(args.isOwner) ? 'owner' : 'coach';
  const { data } = await args.supabase.from('account_features').select('feature').eq('account_id', args.accountId).eq('enabled', true);
  const features = (data ?? []).map((row) => String(row.feature));
  const actor = args.actor ?? 'user';
  return {
    supabase: args.supabase,
    accountId: args.accountId,
    userId: args.userId,
    role,
    actor,
    features,
    async audit(action, subject) {
      const { error } = await args.supabase.rpc('record_audit_event', {
        p_account: args.accountId,
        p_action: action,
        p_subject: subject,
        p_actor: actor,
      });
      if (error) throw new Error('audit_failed');
    },
  };
}
