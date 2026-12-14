/**
 * The memex wordmark (Round 4 Pocket Cards): three tilted multicolour cards
 * beside Nunito Black "memex". Size comes from the parent's font-size.
 */
const Wordmark = ({ className }: { className?: string }) => (
  <span className={className ? `memex-wordmark ${className}` : 'memex-wordmark'} translate="no">
    <span className="mc-wm-stack" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
    <span>memex</span>
  </span>
);

export default Wordmark;
