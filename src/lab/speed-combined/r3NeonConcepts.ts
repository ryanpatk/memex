export interface BgConcept {
  slug: 'cobalt-surge' | 'horizon-band' | 'arc-beam' | 'machined-field';
  name: string;
  line: string;
  geometry: string;
  contrast: {
    lightOn: string;
    lightOff: string;
    darkOn: string;
    darkOff: string;
  };
}

export const R3_CONCEPTS: readonly BgConcept[] = [
  {
    slug: 'cobalt-surge',
    name: '1 · Cobalt Surge',
    line: 'Bold evolution of A: deep electric core upper-right, vivid cobalt mid-bloom, and a strong lower-left counter-glow.',
    geometry: '4-layer asymmetric radial bloom',
    contrast: { lightOn: '4.64:1', lightOff: '5.09:1', darkOn: '5.46:1', darkOff: '5.46:1' },
  },
  {
    slug: 'horizon-band',
    name: '2 · Horizon Band',
    line: 'Symmetric electric-cobalt instrument shelf across the top rail stepping cleanly into the work field, with a deep bottom undertow.',
    geometry: 'Horizontal crest + vertical ramp + dock glow',
    contrast: { lightOn: '4.55:1', lightOff: '4.95:1', darkOn: '5.15:1', darkOff: '5.15:1' },
  },
  {
    slug: 'arc-beam',
    name: '3 · Arc Beam',
    line: 'Kinetic 138° diagonal shaft of electric-to-cobalt light slicing from upper-right toward lower-left across the card gutters.',
    geometry: '138° directional beam + upper-right emitter',
    contrast: { lightOn: '4.71:1', lightOff: '5.15:1', darkOn: '4.74:1', darkOff: '4.74:1' },
  },
  {
    slug: 'machined-field',
    name: '4 · Machined Field',
    line: 'Multi-point cobalt studio lighting layered over a razor-thin 24px technical coordinate grid and fine anodized grain.',
    geometry: '3-point studio light + 24px cobalt hairline grid',
    contrast: { lightOn: '4.53:1', lightOff: '4.84:1', darkOn: '4.80:1', darkOff: '4.80:1' },
  },
];
