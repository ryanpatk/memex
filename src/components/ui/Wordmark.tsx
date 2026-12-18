import { BRAND_HALVES } from '../../constants/brand';

/**
 * The wordmark (design/hypergarden/README.md → Name and wordmark):
 * “HyperGarden” in Inter, “Hyper” bold and “Garden” regular with no space,
 * in the signature royal blue. Text, not a picture, so it reads as the name
 * (translate="no" keeps it whole). Size comes from the parent's font-size.
 * `memex-wordmark` stays as a class so the shell's layout rules still find it.
 */
const Wordmark = ({ className }: { className?: string }) => (
  <span className={className ? `memex-wordmark hg-wordmark ${className}` : 'memex-wordmark hg-wordmark'} translate="no">
    <b className="hg-wm-hyper">{BRAND_HALVES[0]}</b>
    <span className="hg-wm-garden">{BRAND_HALVES[1]}</span>
  </span>
);

export default Wordmark;
