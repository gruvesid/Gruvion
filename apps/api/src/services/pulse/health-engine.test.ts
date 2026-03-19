/**
 * Pulse Health Engine — unit tests
 * Mocks the database layer to test computeHealthScore scoring logic
 * and persistHealthScore DB writes in isolation.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Hoist mock so imports below see it
vi.mock('../database', () => ({
  query: vi.fn(),
  transaction: vi.fn(),
}));

import { computeHealthScore, persistHealthScore } from './health-engine';
import { query } from '../database';

const mockQuery = query as ReturnType<typeof vi.fn>;

// ─── computeHealthScore ───────────────────────────────────────────────────────

describe('computeHealthScore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function mockDBWith(signals: { signal_type: string; subtype: string; cnt: number }[], avgSentiment: number | null) {
    mockQuery
      .mockResolvedValueOnce({ rows: signals })
      .mockResolvedValueOnce({ rows: [{ avg_score: avgSentiment }] });
  }

  it('returns GREEN with score >= 80 when no signals and neutral sentiment', async () => {
    mockDBWith([], 0);
    const r = await computeHealthScore('proj-1', 'user-1');
    expect(r.score).toBe('green');
    expect(r.scoreNumeric).toBeGreaterThanOrEqual(80);
    expect(r.scoreNumeric).toBeLessThanOrEqual(100);
  });

  it('returns GREEN when sentiment is positive and no signals', async () => {
    mockDBWith([], 0.5);
    const r = await computeHealthScore('proj-1', 'user-1');
    expect(r.score).toBe('green');
  });

  it('returns AMBER when escalation count reaches amber threshold (default: 3)', async () => {
    mockDBWith([{ signal_type: 'escalation', subtype: 'urgent', cnt: 3 }], 0);
    const r = await computeHealthScore('proj-1', 'user-1');
    expect(r.score).toBe('amber');
    expect(r.scoreNumeric).toBeGreaterThanOrEqual(50);
    expect(r.scoreNumeric).toBeLessThan(80);
  });

  it('returns RED when escalation count reaches red threshold (default: 5)', async () => {
    mockDBWith([{ signal_type: 'escalation', subtype: 'urgent', cnt: 5 }], 0);
    const r = await computeHealthScore('proj-1', 'user-1');
    expect(r.score).toBe('red');
    expect(r.scoreNumeric).toBeLessThan(50);
  });

  it('returns RED when escalation count exceeds red threshold', async () => {
    mockDBWith([{ signal_type: 'escalation', subtype: 'urgent', cnt: 10 }], 0);
    const r = await computeHealthScore('proj-1', 'user-1');
    expect(r.score).toBe('red');
  });

  it('returns RED when composite score >= 0.6 (multiple risk factors)', async () => {
    // High escalations + high budget risk + very negative sentiment → composite > 0.6
    mockDBWith(
      [
        { signal_type: 'escalation', subtype: 'urgent', cnt: 4 },
        { signal_type: 'risk', subtype: 'budget', cnt: 2 },
        { signal_type: 'escalation', subtype: 'delay', cnt: 3 },
      ],
      -0.8
    );
    const r = await computeHealthScore('proj-1', 'user-1');
    expect(r.score).toBe('red');
  });

  it('appreciation signals REDUCE composite → project with appreciation scores better', async () => {
    // Same escalations, one has appreciation signals added
    mockDBWith([{ signal_type: 'escalation', subtype: 'urgent', cnt: 2 }], 0);
    const withoutAppreciation = await computeHealthScore('proj-1', 'user-1');

    mockDBWith(
      [
        { signal_type: 'escalation', subtype: 'urgent', cnt: 2 },
        { signal_type: 'appreciation', subtype: 'thank', cnt: 5 },
      ],
      0
    );
    const withAppreciation = await computeHealthScore('proj-1', 'user-1');

    // Appreciation (weight -0.1) subtracts from composite → lower composite → better score
    expect(withAppreciation.scoreNumeric).toBeGreaterThanOrEqual(withoutAppreciation.scoreNumeric);
  });

  it('high appreciation alone does NOT push project to RED', async () => {
    // Bug we fixed: appreciation was ADDING to composite (worsening health)
    // Now it should subtract — many appreciations should keep health GREEN
    mockDBWith(
      [
        { signal_type: 'appreciation', subtype: 'thank', cnt: 10 },
        { signal_type: 'appreciation', subtype: 'positive', cnt: 8 },
      ],
      0.5
    );
    const r = await computeHealthScore('proj-1', 'user-1');
    expect(r.score).toBe('green');
  });

  it('handles null avg_score from sentiments gracefully', async () => {
    mockDBWith([], null);
    const r = await computeHealthScore('proj-1', 'user-1');
    expect(r.score).toBe('green');
    expect(r.factors.sentiment).toBe(0); // null → 0 → sentNorm = 0
  });

  it('very negative sentiment contributes to worse score', async () => {
    mockDBWith([], 0);
    const neutral = await computeHealthScore('proj-1', 'user-1');

    mockDBWith([], -0.9);
    const veryNegative = await computeHealthScore('proj-1', 'user-1');

    expect(veryNegative.scoreNumeric).toBeLessThan(neutral.scoreNumeric);
  });

  it('respects custom escalation_amber_threshold', async () => {
    // With high threshold, 3 escalations should still be GREEN
    mockDBWith([{ signal_type: 'escalation', subtype: 'urgent', cnt: 3 }], 0);
    const r = await computeHealthScore('proj-1', 'user-1', {
      escalation_amber_threshold: 10,
      escalation_red_threshold: 20,
    });
    expect(r.score).toBe('green');
  });

  it('respects custom escalation_red_threshold', async () => {
    // 5 escalations with high threshold should still be AMBER not RED
    mockDBWith([{ signal_type: 'escalation', subtype: 'urgent', cnt: 5 }], 0);
    const r = await computeHealthScore('proj-1', 'user-1', {
      escalation_amber_threshold: 3,
      escalation_red_threshold: 15,
    });
    // 5 >= amber (3) but < red (15) → should be amber (by count) but composite may vary
    expect(['amber', 'green']).toContain(r.score);
  });

  it('uses correct health_window_days in DB query cutoff', async () => {
    mockDBWith([], 0);
    await computeHealthScore('proj-1', 'user-1', { health_window_days: 14 });

    const firstCallParams = mockQuery.mock.calls[0][1] as string[];
    const cutoff = new Date(firstCallParams[1]);
    const diffDays = (Date.now() - cutoff.getTime()) / (1000 * 60 * 60 * 24);
    expect(diffDays).toBeCloseTo(14, 0);
  });

  it('returns correct factors object shape', async () => {
    mockDBWith(
      [{ signal_type: 'escalation', subtype: 'delay', cnt: 2 }],
      -0.3
    );
    const r = await computeHealthScore('proj-1', 'user-1');
    expect(r.factors).toHaveProperty('escalation');
    expect(r.factors).toHaveProperty('sentiment');
    expect(r.factors).toHaveProperty('delay');
    expect(r.factors).toHaveProperty('budgetRisk');
    expect(r.factors).toHaveProperty('appreciation');
  });

  it('factors are normalized in [0, 1] range (except sentiment)', async () => {
    mockDBWith(
      [
        { signal_type: 'escalation', subtype: 'urgent', cnt: 100 }, // way over threshold
        { signal_type: 'risk', subtype: 'budget', cnt: 50 },
      ],
      -1.0
    );
    const r = await computeHealthScore('proj-1', 'user-1');
    expect(r.factors.escalation).toBeLessThanOrEqual(1);
    expect(r.factors.delay).toBeLessThanOrEqual(1);
    expect(r.factors.budgetRisk).toBeLessThanOrEqual(1);
    expect(r.factors.appreciation).toBeLessThanOrEqual(1);
  });

  it('delay factor counts only escalation:delay subtypes', async () => {
    mockDBWith(
      [
        { signal_type: 'escalation', subtype: 'urgent', cnt: 5 },
        { signal_type: 'escalation', subtype: 'delay', cnt: 3 },
      ],
      0
    );
    const r = await computeHealthScore('proj-1', 'user-1');
    // delay norm = min(1, 3/3) = 1.0
    expect(r.factors.delay).toBe(1);
  });

  it('budget risk factor counts only risk:budget and risk:budget_overrun subtypes', async () => {
    mockDBWith(
      [{ signal_type: 'risk', subtype: 'budget', cnt: 2 }],
      0
    );
    const r = await computeHealthScore('proj-1', 'user-1');
    // budget norm = min(1, 2/2) = 1.0
    expect(r.factors.budgetRisk).toBe(1);
  });

  it('scoreNumeric is always between 0 and 100', async () => {
    // Test all three score bands
    const scenarios: Array<[typeof mockDBWith extends (...a: infer P) => void ? P : never]> = [
      [[[], 0]],   // GREEN
      [[[{ signal_type: 'escalation', subtype: 'urgent', cnt: 3 }], 0]],  // AMBER
      [[[{ signal_type: 'escalation', subtype: 'urgent', cnt: 10 }], -1]], // RED
    ];

    for (const [[signals, sentiment]] of scenarios) {
      mockDBWith(signals, sentiment);
      const r = await computeHealthScore('proj-1', 'user-1');
      expect(r.scoreNumeric).toBeGreaterThanOrEqual(0);
      expect(r.scoreNumeric).toBeLessThanOrEqual(100);
    }
  });
});

// ─── persistHealthScore ───────────────────────────────────────────────────────

describe('persistHealthScore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const sampleResult = {
    score: 'green' as const,
    scoreNumeric: 92,
    factors: { escalation: 0, sentiment: 0, delay: 0, budgetRisk: 0, appreciation: 0 },
  };

  it('performs exactly 2 DB queries (SELECT previous + INSERT)', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] })         // SELECT prev
      .mockResolvedValueOnce({ rows: [] });          // INSERT

    await persistHealthScore('proj-1', 'user-1', sampleResult);
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it('INSERT query includes correct score value', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
    await persistHealthScore('proj-1', 'user-1', { ...sampleResult, score: 'red', scoreNumeric: 20 });

    const insertCall = mockQuery.mock.calls[1];
    expect(insertCall[1]).toContain('red');
    expect(insertCall[1]).toContain(20);
  });

  it('INSERT query targets pulse_health_scores table', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
    await persistHealthScore('proj-1', 'user-1', sampleResult);

    const sql = mockQuery.mock.calls[1][0] as string;
    expect(sql).toContain('pulse_health_scores');
    expect(sql).toContain('INSERT');
  });

  it('stores factors as a JSON string', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
    const factors = { escalation: 0.4, sentiment: -0.2, delay: 0.1, budgetRisk: 0.3, appreciation: 0.5 };
    await persistHealthScore('proj-1', 'user-1', { score: 'amber', scoreNumeric: 65, factors });

    const params = mockQuery.mock.calls[1][1] as unknown[];
    const jsonParam = params.find(p => typeof p === 'string' && (p as string).includes('escalation')) as string;
    expect(jsonParam).toBeTruthy();
    expect(JSON.parse(jsonParam)).toEqual(factors);
  });

  it('SELECT prior to INSERT uses project_id and orders by computed_at DESC', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
    await persistHealthScore('proj-1', 'user-1', sampleResult);

    const selectSql = mockQuery.mock.calls[0][0] as string;
    expect(selectSql).toContain('computed_at');
    expect(selectSql).toContain('DESC');
    expect(mockQuery.mock.calls[0][1]).toContain('proj-1');
  });
});
