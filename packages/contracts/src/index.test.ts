import { describe, expect, it } from 'vitest';
import {
  azureSettingsInputSchema,
  createLeaveSchema,
  daysBetween,
  delayedDays,
  figmaLink,
  updateTicketSchema,
} from './index';

describe('contracts', () => {
  it('counts days between ISO dates', () => {
    expect(daysBetween('2026-12-01', '2026-12-15')).toBe(14);
  });

  it('computes delay only for open tickets past due', () => {
    expect(delayedDays('2026-12-10', 'in_progress', '2026-12-15')).toBe(5);
    expect(delayedDays('2026-12-20', 'in_progress', '2026-12-15')).toBe(0);
    expect(delayedDays('2026-12-10', 'done', '2026-12-15')).toBe(0);
    expect(delayedDays(null, 'new', '2026-12-15')).toBe(0);
  });

  it('accepts only dev.azure.com organization URLs', () => {
    const base = { project: 'P', areaPaths: ['P\\Design'] };
    expect(
      azureSettingsInputSchema.safeParse({ ...base, orgUrl: 'https://dev.azure.com/acme' }).success,
    ).toBe(true);
    expect(
      azureSettingsInputSchema.safeParse({ ...base, orgUrl: 'https://evil.example.com/acme' })
        .success,
    ).toBe(false);
  });

  it('rejects leave that ends before it starts', () => {
    expect(
      createLeaveSchema.safeParse({
        kind: 'annual',
        startDate: '2026-12-20',
        endDate: '2026-12-18',
      }).success,
    ).toBe(false);
  });

  it('only accepts figma.com links on tickets and needs a change', () => {
    expect(
      updateTicketSchema.safeParse({ figmaUrl: 'https://www.figma.com/design/abc/x' }).success,
    ).toBe(true);
    expect(updateTicketSchema.safeParse({ figmaUrl: 'https://example.com' }).success).toBe(false);
    expect(updateTicketSchema.safeParse({}).success).toBe(false);
  });

  it('builds Figma deep links', () => {
    expect(figmaLink('KEY', '12:34')).toBe('https://www.figma.com/design/KEY?node-id=12-34');
    expect(figmaLink('KEY')).toBe('https://www.figma.com/design/KEY');
  });
});
