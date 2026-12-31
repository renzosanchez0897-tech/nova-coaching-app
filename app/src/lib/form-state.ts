// The result a form action returns to its form. Values echo the input back so the form keeps what was typed.
export type FormState =
  | {
      error?: string;
      message?: string;
      fieldErrors?: Record<string, string>;
      values?: Record<string, string>;
      code?: string;
      link?: string;
    }
  | null;
