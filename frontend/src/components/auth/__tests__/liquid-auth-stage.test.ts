import { describe, expect, it } from 'vitest';
import {
  buildLiquidCurtainPath,
  evaluateWaveEdgeX,
  type WaveSeeds,
} from '../LiquidAuthStage';

const SEEDS: WaveSeeds = { phaseA: 0.8, phaseB: 1.9, freqScale: 1 };

describe('LiquidAuthStage wave geometry', () => {
  it('pins wave corners to baseX at top and bottom boundaries', () => {
    expect(evaluateWaveEdgeX(50, 0, 12, SEEDS, 1)).toBeCloseTo(50, 5);
    expect(evaluateWaveEdgeX(50, 1, 12, SEEDS, 1)).toBeCloseTo(50, 5);
  });

  it('produces valid closed SVG paths from resting left half through full sweep to right half', () => {
    const startPath = buildLiquidCurtainPath(0, 'toRegister', SEEDS, true);
    const midPath = buildLiquidCurtainPath(0.5, 'toRegister', SEEDS, true);
    const endPath = buildLiquidCurtainPath(1, 'toRegister', SEEDS, true);

    expect(startPath.startsWith('M 0.00 0.00')).toBe(true);
    expect(startPath.endsWith('Z')).toBe(true);
    expect(midPath).toContain('100.00');
    expect(endPath.startsWith('M 50.00 0.00')).toBe(true);
  });

  it('reverses smoothly for toLogin sweeps and mobile full-width sweeps', () => {
    const midMobile = buildLiquidCurtainPath(0.5, 'toLogin', SEEDS, false);
    const endDesktop = buildLiquidCurtainPath(1, 'toLogin', SEEDS, true);

    expect(midMobile.startsWith('M 0.00 0.00')).toBe(true);
    expect(endDesktop.endsWith('L 50.00 0.00 Z')).toBe(true);
  });
});
