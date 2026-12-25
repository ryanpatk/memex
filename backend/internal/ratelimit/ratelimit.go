// Package ratelimit is a per-key fixed-window counter: at most Limit calls
// per Window for each key. It stands in for the Worker's Cloudflare rate
// limiting bindings (api/src/limits.ts) and, like them, is a brake on floods
// and runaway clients, not an exact quota: counts live in this process only,
// so each instance counts on its own. A nil or zero-limit Limiter lets
// everything through (fail open: the limits protect capacity, not data).
package ratelimit

import (
	"sync"
	"time"
)

// Limiter counts calls per key in fixed windows.
type Limiter struct {
	Limit  int
	Window time.Duration
	Now    func() time.Time

	mu      sync.Mutex
	start   time.Time
	counts  map[string]int
	maxKeys int
}

// PerMinute is a Limiter allowing n calls a minute per key; n ≤ 0 is off (nil).
func PerMinute(n int) *Limiter {
	if n <= 0 {
		return nil
	}
	return &Limiter{Limit: n, Window: time.Minute}
}

// Allow counts one call for key and reports whether it is within the limit.
func (l *Limiter) Allow(key string) bool {
	if l == nil || l.Limit <= 0 {
		return true
	}
	now := time.Now
	if l.Now != nil {
		now = l.Now
	}
	t := now()
	window := l.Window
	if window <= 0 {
		window = time.Minute
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.counts == nil || t.Sub(l.start) >= window || t.Before(l.start) {
		l.start = t.Truncate(window)
		l.counts = map[string]int{}
	}
	// A flood of distinct keys can't grow the map without bound: past this
	// many keys in one window, new keys share one bucket.
	if l.maxKeys == 0 {
		l.maxKeys = 100_000
	}
	if _, ok := l.counts[key]; !ok && len(l.counts) >= l.maxKeys {
		key = "\x00overflow"
	}
	l.counts[key]++
	return l.counts[key] <= l.Limit
}
