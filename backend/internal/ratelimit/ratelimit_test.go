package ratelimit

import (
	"testing"
	"time"
)

func TestLimiter(t *testing.T) {
	now := time.Date(2026, 12, 24, 10, 0, 5, 0, time.UTC)
	l := &Limiter{Limit: 2, Window: time.Minute, Now: func() time.Time { return now }}
	if !l.Allow("a") || !l.Allow("a") || l.Allow("a") {
		t.Fatal("third call in the window should be refused")
	}
	if !l.Allow("b") {
		t.Fatal("keys are counted apart")
	}
	now = now.Add(time.Minute)
	if !l.Allow("a") {
		t.Fatal("a new window starts afresh")
	}
	var off *Limiter
	if !off.Allow("x") || PerMinute(0) != nil {
		t.Fatal("nil / zero limiter must let everything through")
	}
}

func TestOverflowBucket(t *testing.T) {
	l := &Limiter{Limit: 1, Window: time.Minute, maxKeys: 2}
	l.Allow("a")
	l.Allow("b")
	if !l.Allow("c") || l.Allow("d") {
		t.Fatal("past maxKeys new keys share one bucket")
	}
}
