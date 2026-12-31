// Shared class names. Kept out of client components on purpose: a 'use client' module exports references, not strings.
export const inputClass =
  'mt-1 block w-full min-h-11 rounded-md border border-neutral-300 bg-white px-3 py-2 text-base text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

export const buttonClass =
  'inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 py-2 text-base font-medium text-white hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60';

export const secondaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-md border border-neutral-400 bg-white px-4 py-2 text-base font-medium text-neutral-900 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60';

export const linkClass =
  'text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

export const cardClass = 'rounded-lg border border-neutral-200 bg-white p-4 shadow-sm';

export const sectionTitleClass = 'text-lg font-semibold text-neutral-900';
