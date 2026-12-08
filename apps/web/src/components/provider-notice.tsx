import type { ProviderNames } from '@loopsmith/shared'
import { Fragment } from 'react'

import { PROVIDER_PARTS } from '@/lib/providers'

import { InfoIcon } from './icons'

const listFormat = new Intl.ListFormat('en-GB', { type: 'conjunction' })

interface ProviderNoticeProps {
  providers: ProviderNames
  demoMode: boolean
  className?: string
}

/** Explains which parts of a video are placeholders because their API key is missing. */
export function ProviderNotice({ providers, demoMode, className = '' }: ProviderNoticeProps) {
  const placeholders = PROVIDER_PARTS.filter((part) => providers[part.key] === part.placeholder)
  if (placeholders.length === 0) return null

  const apiKeys = placeholders.map((part) => part.apiKey)

  return (
    <aside
      aria-labelledby="provider-notice-title"
      className={`flex gap-3 rounded-2xl border border-amber-300/20 bg-amber-300/5 px-4 py-3.5 text-sm sm:px-5 ${className}`}
    >
      <InfoIcon className="mt-0.5 size-5 shrink-0 text-amber-300" />
      <div className="min-w-0 space-y-1">
        <h2 id="provider-notice-title" className="font-semibold text-amber-100">
          {demoMode ? 'Demo mode' : 'Partly in demo mode'}
        </h2>
        <p className="text-pretty text-amber-100/75">
          {demoMode ? 'No API keys are configured' : 'Some API keys are missing'}, so every video is
          made with{' '}
          <strong className="font-medium text-amber-100">
            {listFormat.format(placeholders.map((part) => part.placeholderLabel))}
          </strong>
          . Add{' '}
          {listFormat.formatToParts(apiKeys).map((part, index) =>
            part.type === 'element' ? (
              <code key={index} className="font-mono text-[0.8125rem] text-amber-100">
                {part.value}
              </code>
            ) : (
              <Fragment key={index}>{part.value}</Fragment>
            ),
          )}{' '}
          to <code className="font-mono text-[0.8125rem] text-amber-100">.env</code> and restart
          LoopSmith to unlock the real {apiKeys.length === 1 ? 'provider' : 'providers'}.
        </p>
      </div>
    </aside>
  )
}
