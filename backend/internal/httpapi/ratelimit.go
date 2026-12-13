package httpapi

import (
	"math"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	defaultAuthRateLimit      = 20
	defaultAuthRateWindow     = time.Minute
	defaultAuthRateMaxEntries = 10000
)

type rateWindow struct {
	windowStart time.Time
	count       int
}

// rateLimiter enforces a bounded in-memory fixed-window limit per key (client IP).
type rateLimiter struct {
	mu         sync.Mutex
	limit      int
	window     time.Duration
	maxEntries int
	now        func() time.Time
	entries    map[string]rateWindow
}

func newRateLimiter(limit int, window time.Duration, maxEntries int, now func() time.Time) *rateLimiter {
	if limit <= 0 {
		limit = defaultAuthRateLimit
	}
	if window <= 0 {
		window = defaultAuthRateWindow
	}
	if maxEntries <= 0 {
		maxEntries = defaultAuthRateMaxEntries
	}
	if now == nil {
		now = time.Now
	}
	return &rateLimiter{
		limit:      limit,
		window:     window,
		maxEntries: maxEntries,
		now:        now,
		entries:    make(map[string]rateWindow),
	}
}

func (rl *rateLimiter) allow(key string) (bool, time.Duration) {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	now := rl.now()
	entry, exists := rl.entries[key]
	if !exists || now.Sub(entry.windowStart) >= rl.window {
		if !exists && len(rl.entries) >= rl.maxEntries {
			rl.evictLocked(now)
		}
		rl.entries[key] = rateWindow{windowStart: now, count: 1}
		return true, 0
	}
	if entry.count >= rl.limit {
		return false, rl.window - now.Sub(entry.windowStart)
	}
	entry.count++
	rl.entries[key] = entry
	return true, 0
}

func (rl *rateLimiter) evictLocked(now time.Time) {
	for k, e := range rl.entries {
		if now.Sub(e.windowStart) >= rl.window {
			delete(rl.entries, k)
		}
	}
	if len(rl.entries) < rl.maxEntries {
		return
	}
	var oldestKey string
	var oldestTime time.Time
	first := true
	for k, e := range rl.entries {
		if first || e.windowStart.Before(oldestTime) {
			oldestKey = k
			oldestTime = e.windowStart
			first = false
		}
	}
	if !first {
		delete(rl.entries, oldestKey)
	}
}

func (rl *rateLimiter) middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodOptions {
			next.ServeHTTP(w, r)
			return
		}
		allowed, retryAfter := rl.allow(clientIP(r))
		if !allowed {
			secs := int(math.Ceil(retryAfter.Seconds()))
			if secs < 1 {
				secs = 1
			}
			w.Header().Set("Retry-After", strconv.Itoa(secs))
			writeError(w, http.StatusTooManyRequests, "Too many attempts. Please try again in a minute.")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func clientIP(r *http.Request) string {
	if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
		first, _, _ := strings.Cut(xff, ",")
		if ip := stripPort(strings.TrimSpace(first)); ip != "" {
			return ip
		}
	}
	if xri := strings.TrimSpace(r.Header.Get("X-Real-IP")); xri != "" {
		if ip := stripPort(xri); ip != "" {
			return ip
		}
	}
	if ip := stripPort(strings.TrimSpace(r.RemoteAddr)); ip != "" {
		return ip
	}
	return "unknown"
}

func stripPort(addr string) string {
	if addr == "" {
		return ""
	}
	if host, _, err := net.SplitHostPort(addr); err == nil {
		return host
	}
	return addr
}
