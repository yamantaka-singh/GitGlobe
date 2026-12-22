import { describe, expect, it } from 'vitest';

import { nameClusters, type TopicCounts } from './cluster-names';

const cluster = (topics: Record<string, number>, region = 'Tools', size = 100): TopicCounts => ({
  region,
  size,
  topics: new Map(Object.entries(topics)),
});

describe('nameClusters', () => {
  it('names a cluster after what sets it apart, not what is common everywhere', () => {
    const [speech, web] = nameClusters([
      cluster({ python: 40, 'text-to-speech': 30 }),
      cluster({ python: 45, django: 40 }),
    ]);
    expect(speech).toMatch(/^Text to speech/);
    expect(web).toMatch(/^Django/);
  });

  it('counts two spellings of one subject together, written properly', () => {
    const [name] = nameClusters([cluster({ k8s: 30, kubernetes: 30 }), cluster({ css: 50 })]);
    expect(name).toBe('Kubernetes');
  });

  it('leaves out what the region already says', () => {
    const [name] = nameClusters([
      cluster({ android: 60, recyclerview: 40 }, 'Android and Kotlin'),
      cluster({ css: 50 }),
    ]);
    expect(name).toBe('RecyclerView');
  });

  it('gives two clusters on one subject different names', () => {
    const names = nameClusters([cluster({ vim: 50, tmux: 10 }), cluster({ vim: 40, lua: 12 }), cluster({ css: 90 })]);
    expect(new Set(names).size).toBe(3);
  });

  it('names nothing after a topic few projects share, or one that is only noise', () => {
    const names = nameClusters([cluster({ rust: 4, awesome: 80 }), cluster({ go: 90 }), cluster({ zig: 8 }, 'Tools', 900)]);
    expect([names[0], names[2]]).toEqual(['', '']);
  });
});
