'use client'

import {
  createJobInputSchema,
  LANGUAGE_NAMES,
  LANGUAGES,
  STYLE_LABELS,
  VIDEO_STYLES,
  type JobDto,
  type Language,
} from '@loopsmith/shared'
import { useRef, useState, type SubmitEvent } from 'react'

import { ApiError, createJob } from '@/lib/api'

import { AlertIcon, ChevronDownIcon, SparklesIcon, SpinnerIcon } from './icons'

const topicSchema = createJobInputSchema.shape.topic
const DEFAULT_LANGUAGE: Language = 'en'

const labelClass = 'mb-1.5 block text-sm font-medium text-zinc-200'
// 16px text on small screens keeps iOS Safari from zooming in when a field gets focus.
const fieldClass =
  'block w-full rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 text-base text-zinc-100 transition-colors placeholder:text-zinc-500 hover:border-white/20 sm:text-sm'

interface FormErrors {
  topic?: string
  form?: string
}

function topicError(topic: string): string | undefined {
  const result = topicSchema.safeParse(topic)
  return result.success ? undefined : result.error.issues[0]?.message
}

function submitError(error: unknown): FormErrors {
  if (!(error instanceof ApiError)) {
    return { form: 'Something went wrong while contacting the server. Please try again.' }
  }
  const topic = error.issues.find((issue) => issue.path === 'topic')
  if (topic) return { topic: topic.message }
  return {
    form: error.status >= 500 ? `${error.message}. Please try again in a moment.` : error.message,
  }
}

interface SelectFieldProps {
  id: string
  name: string
  label: string
  defaultValue?: string
  options: readonly (readonly [value: string, label: string])[]
}

function SelectField({ id, name, label, defaultValue, options }: SelectFieldProps) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          name={name}
          defaultValue={defaultValue}
          className={`${fieldClass} cursor-pointer appearance-none pr-9`}
        >
          {options.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
        <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-zinc-400" />
      </div>
    </div>
  )
}

export function CreateJobForm({ onCreated }: { onCreated: (job: JobDto) => void }) {
  const [topic, setTopic] = useState('')
  const [errors, setErrors] = useState<FormErrors>({})
  const [pending, setPending] = useState(false)
  const topicInput = useRef<HTMLInputElement>(null)

  const topicLength = topic.trim().length
  const tooLong = topicSchema.maxLength !== null && topicLength > topicSchema.maxLength

  const handleTopicChange = (value: string) => {
    setTopic(value)
    // Once an error is shown, re-check on every keystroke so it clears as soon as it is fixed.
    if (errors.topic) setErrors({ topic: topicError(value) })
  }

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending) return

    const input = createJobInputSchema.safeParse(
      Object.fromEntries(new FormData(event.currentTarget)),
    )
    if (!input.success) {
      const issue = input.error.issues[0]
      if (issue?.path[0] === 'topic') {
        setErrors({ topic: issue.message })
        topicInput.current?.focus()
      } else {
        setErrors({ form: issue?.message })
      }
      return
    }

    setErrors({})
    setPending(true)
    try {
      const job = await createJob(input.data)
      setTopic('')
      onCreated(job)
    } catch (error) {
      setErrors(submitError(error))
    } finally {
      setPending(false)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      aria-labelledby="create-title"
      className="space-y-5 rounded-2xl border border-white/10 bg-zinc-900/70 p-5 shadow-xl shadow-black/20 sm:p-6"
    >
      <h2 id="create-title" className="text-lg font-semibold tracking-tight">
        New video
      </h2>

      <div>
        <label htmlFor="job-topic" className={labelClass}>
          Topic
        </label>
        <input
          ref={topicInput}
          id="job-topic"
          name="topic"
          type="text"
          value={topic}
          onChange={(event) => handleTopicChange(event.target.value)}
          placeholder="e.g. Why do cats purr?"
          autoComplete="off"
          required
          aria-invalid={errors.topic ? true : undefined}
          aria-describedby={errors.topic ? 'job-topic-error' : 'job-topic-hint'}
          className={`${fieldClass} aria-invalid:border-rose-400/70`}
        />
        <div className="mt-1.5 flex items-start justify-between gap-3 text-xs">
          {errors.topic ? (
            <p id="job-topic-error" role="alert" className="text-rose-300">
              {errors.topic}
            </p>
          ) : (
            <p id="job-topic-hint" className="text-zinc-500">
              {topicSchema.minLength} to {topicSchema.maxLength} characters.
            </p>
          )}
          <p
            aria-hidden="true"
            className={`shrink-0 tabular-nums ${tooLong ? 'text-rose-300' : 'text-zinc-500'}`}
          >
            {topicLength}/{topicSchema.maxLength}
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 sm:gap-3">
        <SelectField
          id="job-style"
          name="style"
          label="Style"
          options={VIDEO_STYLES.map((style) => [style, STYLE_LABELS[style]] as const)}
        />
        <SelectField
          id="job-language"
          name="language"
          label="Language"
          defaultValue={DEFAULT_LANGUAGE}
          options={LANGUAGES.map((language) => [language, LANGUAGE_NAMES[language]] as const)}
        />
      </div>

      {errors.form && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-400/25 bg-rose-400/10 px-3 py-2.5 text-sm text-rose-200"
        >
          <AlertIcon className="mt-0.5 size-4 shrink-0" />
          {errors.form}
        </p>
      )}

      {/* aria-disabled instead of disabled: a disabled button would drop keyboard focus. */}
      <button
        type="submit"
        aria-disabled={pending}
        className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-linear-to-r from-violet-600 to-fuchsia-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-fuchsia-600/20 transition hover:brightness-110 active:brightness-95 aria-disabled:cursor-progress aria-disabled:opacity-70 aria-disabled:hover:brightness-100"
      >
        {pending ? (
          <SpinnerIcon className="size-4 animate-spin" />
        ) : (
          <SparklesIcon className="size-4" />
        )}
        {pending ? 'Creating video…' : 'Generate video'}
      </button>
    </form>
  )
}
