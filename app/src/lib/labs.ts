import { isIsoDate } from './dates';
import { parseDecimal, readString } from './input';

// Lab results, entered one marker at a time by the coach. A result counts only after the coach confirms it.

export const MARKER_MAX = 80;
export const LAB_UNIT_MAX = 20;

export type LabFlag = 'low' | 'high' | 'within' | 'no_range';

export const LAB_FLAG_LABEL: Record<LabFlag, string> = {
  low: 'Below range',
  high: 'Above range',
  within: 'In range',
  no_range: 'No range set',
};

// Compares a value with its reference range. An edge value counts as in range.
export function labFlag(value: number, low: number | null, high: number | null): LabFlag {
  if (low === null && high === null) return 'no_range';
  if (low !== null && value < low) return 'low';
  if (high !== null && value > high) return 'high';
  return 'within';
}

export type LabInput = {
  marker: string;
  value: number;
  unit: string;
  referenceLow: number | null;
  referenceHigh: number | null;
  takenOn: string;
};

export type LabParse = { ok: true; input: LabInput } | { ok: false; values: Record<string, string>; fieldErrors: Record<string, string> };

// Reads the lab form. Empty reference fields mean no range. Values are kept as typed so the form can show them again.
export function parseLabForm(formData: FormData): LabParse {
  const values = {
    marker: readString(formData, 'marker'),
    value: readString(formData, 'value'),
    unit: readString(formData, 'unit'),
    reference_low: readString(formData, 'reference_low'),
    reference_high: readString(formData, 'reference_high'),
    taken_on: readString(formData, 'taken_on'),
  };
  const fieldErrors: Record<string, string> = {};

  if (values.marker === '' || values.marker.length > MARKER_MAX) fieldErrors.marker = `Enter a marker name, up to ${MARKER_MAX} characters.`;
  if (values.unit === '' || values.unit.length > LAB_UNIT_MAX) fieldErrors.unit = `Enter a unit, up to ${LAB_UNIT_MAX} characters.`;

  const value = parseDecimal(values.value, 3);
  if (value === null || value >= 100000) fieldErrors.value = 'Enter a number, such as 4.2.';

  const low = values.reference_low === '' ? null : parseDecimal(values.reference_low, 3);
  if (values.reference_low !== '' && low === null) fieldErrors.reference_low = 'Enter a number, or leave it empty.';
  const high = values.reference_high === '' ? null : parseDecimal(values.reference_high, 3);
  if (values.reference_high !== '' && high === null) fieldErrors.reference_high = 'Enter a number, or leave it empty.';
  if (low !== null && high !== null && low > high) fieldErrors.reference_high = 'The high end must be above the low end.';

  if (!isIsoDate(values.taken_on)) fieldErrors.taken_on = 'Enter the date the sample was taken.';

  if (Object.keys(fieldErrors).length > 0 || value === null) return { ok: false, values, fieldErrors };
  return {
    ok: true,
    input: {
      marker: values.marker,
      value,
      unit: values.unit,
      referenceLow: low,
      referenceHigh: high,
      takenOn: values.taken_on,
    },
  };
}

