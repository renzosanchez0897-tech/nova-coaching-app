import { describe, expect, it } from 'vitest';
import {
  chooseCurrentTarget,
  latestNutritionTarget,
  targetForDate,
  targetSummary,
  type NutritionTargetRow,
} from '@/lib/nutrition-targets';

const earlier: NutritionTargetRow = { starts_on: '2026-01-01', kcal: 2000, protein_g: 150, carbs_g: 200, fat_g: 60 };
const later: NutritionTargetRow = { starts_on: '2026-03-01', kcal: 1800, protein_g: 160, carbs_g: 150, fat_g: 55 };

describe('targetForDate', () => {
  it('picks the latest target that has started by the date, including on its start day', () => {
    expect(targetForDate([earlier, later], '2026-02-15')).toEqual(earlier);
    expect(targetForDate([earlier, later], '2026-03-01')).toEqual(later);
  });

  it('is null when no target has started by the date', () => {
    expect(targetForDate([earlier, later], '2025-12-31')).toBeNull();
  });

  it('is null when there are no targets', () => {
    expect(targetForDate([], '2026-02-15')).toBeNull();
  });
});

describe('latestNutritionTarget', () => {
  it('picks the most recent row by start date, whatever order the rows come in', () => {
    expect(latestNutritionTarget([later, earlier])).toEqual(later);
    expect(latestNutritionTarget([earlier, later])).toEqual(later);
  });

  it('is null when there are no rows', () => {
    expect(latestNutritionTarget([])).toBeNull();
  });
});

describe('chooseCurrentTarget', () => {
  it('is none when there is neither an app plan nor a coach target', () => {
    expect(chooseCurrentTarget(null, null)).toBe('none');
  });

  it('is the coach history when the app has no plan', () => {
    expect(chooseCurrentTarget(null, { starts_on: '2026-03-01' })).toBe('coach_history');
  });

  it('is the app plan when there is no coach target', () => {
    expect(chooseCurrentTarget({ assigned_at: '2026-02-01T10:00:00Z' }, null)).toBe('app_plan');
  });

  it('is the app plan when it was assigned after the coach target started', () => {
    expect(chooseCurrentTarget({ assigned_at: '2026-03-10T10:00:00Z' }, { starts_on: '2026-03-01' })).toBe('app_plan');
  });

  it('is the app plan when both were dated the same day', () => {
    expect(chooseCurrentTarget({ assigned_at: '2026-03-01T08:00:00Z' }, { starts_on: '2026-03-01' })).toBe('app_plan');
  });

  it('is the coach history when the coach target started after the app plan was assigned', () => {
    expect(chooseCurrentTarget({ assigned_at: '2026-02-01T10:00:00Z' }, { starts_on: '2026-03-01' })).toBe('coach_history');
  });

  it('reads the plan day in UTC, so a late evening assignment still counts as the day before', () => {
    expect(chooseCurrentTarget({ assigned_at: '2026-03-01T23:30:00Z' }, { starts_on: '2026-03-02' })).toBe('coach_history');
  });
});

describe('targetSummary', () => {
  it('words a target the same way the Nutrition page words the app plan', () => {
    expect(targetSummary(earlier)).toBe('2000 kcal · protein 150 g · carbs 200 g · fat 60 g');
  });

  it('reads numeric text from the database as numbers', () => {
    expect(targetSummary({ ...earlier, protein_g: '150.0', fat_g: '60.5' })).toBe(
      '2000 kcal · protein 150 g · carbs 200 g · fat 60.5 g',
    );
  });
});
