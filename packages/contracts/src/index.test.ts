import { describe, expect, it } from 'vitest';
import {
  azureSettingsInputSchema,
  createLeaveSchema,
  daysBetween,
  delayedDays,
  figmaLink,
  parseAzureLink,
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

describe('parseAzureLink', () => {
  it('reads org, project and team from a board link', () => {
    expect(
      parseAzureLink(
        'https://dev.azure.com/Congruent-Products/CORE%202.0/_boards/board/t/UX%20Team/Backlog%20items',
      ),
    ).toEqual({
      orgUrl: 'https://dev.azure.com/Congruent-Products',
      project: 'CORE 2.0',
      team: 'UX Team',
    });
  });
  it('reads a plain organization link and rejects other sites', () => {
    expect(parseAzureLink('https://dev.azure.com/acme/')).toEqual({
      orgUrl: 'https://dev.azure.com/acme',
      project: null,
      team: null,
    });
    expect(parseAzureLink('https://evil.example.com/acme')).toBeNull();
    expect(parseAzureLink('CORE 2.0\\UX Team')).toBeNull();
  });
});
