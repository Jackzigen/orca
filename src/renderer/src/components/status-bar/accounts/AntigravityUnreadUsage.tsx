import React from 'react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type {
  InactiveAntigravityRead,
  InactiveAntigravityReadStatus
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  AccountUsageNotChecked,
  AccountUsageReading,
  AccountUsageUnavailable
} from './AccountUsageGauge'

type UnreadStatus = InactiveAntigravityReadStatus | undefined

function unavailableReason(status: UnreadStatus, t: Translate): string | undefined {
  switch (status) {
    case 'sign-in-hold':
      return t('accounts.usageRead.signInHold', 'Sign in to this account again to read its usage')
    case 'unsupported-sign-in':
      return t('accounts.usageRead.unsupportedSignIn', 'Usage shows only for Google sign-ins')
    case 'old-agy':
      return t('accounts.usageRead.oldAgy', "Update agy to read this account's usage")
    case 'failed':
    case 'reading':
    case 'not-read':
    case undefined:
      return undefined
  }
}

/** Each row's unread state as its host publishes it; null when an older or unreachable host can't say. */
export function antigravityUnreadStatusResolver(
  reads: InactiveAntigravityRead[] | undefined
): (accountId: string) => UnreadStatus | null {
  if (!reads) {
    return () => null
  }
  const byId = new Map(reads.map((read) => [read.accountId, read.status]))
  return (accountId) => byId.get(accountId)
}

/** An inactive Antigravity row without a reading: its read is in flight, or why it ended empty. */
export function AntigravityUnreadUsage({ status }: { status: UnreadStatus }): React.JSX.Element {
  const t = useTranslate()
  if (status === 'reading') {
    return <AccountUsageReading />
  }
  // macOS/Windows never probe inactive accounts (#68348); say so instead of implying a failed read.
  if (status === 'not-read') {
    return (
      <AccountUsageNotChecked
        provider="antigravity"
        title={t('accounts.usageRead.notReadInactive', 'Updates when this account is active')}
      />
    )
  }
  return <AccountUsageUnavailable reason={unavailableReason(status, t)} />
}
