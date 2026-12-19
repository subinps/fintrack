import { compareVersions, evaluateUpdate } from '../appVersion';

const payload = {
  platforms: {
    android: { min: '1.2.0', latest: '1.4.0', notes: 'Faster sync.' },
    ios: { min: '1.0.0', latest: '1.1.0', notes: '' },
    web: { min: '1.0.0', latest: '1.0.0', notes: '' },
  },
};

describe('app version update prompt (docs item 5)', () => {
  it('compares dotted versions numerically', () => {
    expect(compareVersions('1.2.0', '1.10.0')).toBe(-1);
    expect(compareVersions('1.10.0', '1.2.0')).toBe(1);
    expect(compareVersions('v1.2', '1.2.0')).toBe(0);
    expect(compareVersions('2.0.0', '1.9.9')).toBe(1);
  });

  it('prompts softly below latest and requires below min', () => {
    expect(evaluateUpdate('1.3.0', payload, 'android')).toEqual({
      kind: 'soft',
      latest: '1.4.0',
      notes: 'Faster sync.',
    });
    expect(evaluateUpdate('1.1.9', payload, 'android')).toEqual({
      kind: 'required',
      latest: '1.4.0',
      min: '1.2.0',
      notes: 'Faster sync.',
    });
    expect(evaluateUpdate('1.4.0', payload, 'android')).toEqual({ kind: 'none' });
    expect(evaluateUpdate('1.5.0', payload, 'android')).toEqual({ kind: 'none' });
  });

  it('uses the platform row and stays silent on missing data', () => {
    expect(evaluateUpdate('1.0.5', payload, 'ios').kind).toBe('soft');
    expect(evaluateUpdate('1.0.5', payload, 'web')).toEqual({ kind: 'none' });
    expect(evaluateUpdate(null, payload, 'android')).toEqual({ kind: 'none' });
    expect(evaluateUpdate('1.0.0', null, 'android')).toEqual({ kind: 'none' });
    expect(evaluateUpdate('1.0.0', { platforms: {} }, 'android')).toEqual({ kind: 'none' });
  });
});
