const Wordmark = ({ className }: { className?: string }) => (
  <span className={className ? `memex-wordmark ${className}` : 'memex-wordmark'} translate="no">
    <img width="20" height="20" src="/favicon.svg" alt="" />
    <span>Hypergarden</span>
  </span>
);

export default Wordmark;
