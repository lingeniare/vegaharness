/**
 * Durable approval-grant schema and exact-scope helpers.
 * @module @deepseek-ai/dsh-interaction-user-approval/src/grants
 */

import { createHash } from 'node:crypto'
import { z } from 'zod'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import { ApprovalGrantId, type ApprovalGrant, type ApprovalGrantTarget } from './types.ts'

/** Approval-grant id schema at the durable boundary; branding has no runtime representation. */
const approvalGrantId = z.string().regex(/^[0-9a-f]{64}$/).transform(ApprovalGrantId)

/** Durable shape of one exact-scope grant. */
export const approvalGrantRecord = z.object({
  id: approvalGrantId,
  workspace: z.string().min(1),
  toolName: z.string().min(1),
  command: z.string().min(1),
  workdir: z.string().optional(),
  sandboxMode: z.string().min(1).optional(),
  runInBackground: z.boolean().optional(),
  createdAt: z.string().min(1),
})

/**
 * The user-level approval-grant domain. This is deliberately outside Session
 * logs: grants survive sessions and are managed independently, while each use
 * still writes the ordinary Session audit pair.
 */
export const approvalGrantDomainSpec = defineDomain({
  name: 'approval_grants',
  version: 1,
  tables: { grants: domainTable<ApprovalGrantId, ApprovalGrant>(approvalGrantRecord) },
})

/**
 * Derive the stable identifier of one exact scope. Field order is fixed by
 * construction rather than by sorting arbitrary input keys.
 * @param target - normalized exact grant scope.
 * @returns the stable opaque record identifier.
 */
export function approvalGrantIdOf(target: ApprovalGrantTarget): ApprovalGrantId {
  const canonical = JSON.stringify({
    workspace: target.workspace,
    toolName: target.toolName,
    command: target.command,
    ...(target.workdir === undefined ? {} : { workdir: target.workdir }),
    ...(target.sandboxMode === undefined ? {} : { sandboxMode: target.sandboxMode }),
    ...(target.runInBackground === undefined ? {} : { runInBackground: target.runInBackground }),
  })
  return ApprovalGrantId(createHash('sha256').update(canonical).digest('hex'))
}

/**
 * Test exact scope coverage. There is deliberately no pattern, glob, prefix,
 * or containment relation here: coverage means field-for-field equality.
 * @param grant - stored grant scope.
 * @param target - normalized request scope.
 * @returns whether the grant covers exactly this request scope.
 */
export function approvalGrantCovers(grant: ApprovalGrantTarget, target: ApprovalGrantTarget): boolean {
  return grant.workspace === target.workspace
    && grant.toolName === target.toolName
    && grant.command === target.command
    && grant.workdir === target.workdir
    && grant.sandboxMode === target.sandboxMode
    && grant.runInBackground === target.runInBackground
}
