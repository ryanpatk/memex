package auth

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"sync"
	"time"
)

// JWKS fetches and caches a JSON Web Key Set (Supabase's signing keys). An
// unknown kid refetches the set, at most once per MinRefresh, so a key
// rotation is picked up without letting junk tokens hammer the endpoint.
type JWKS struct {
	URL        string
	Client     *http.Client
	TTL        time.Duration
	MinRefresh time.Duration

	mu      sync.Mutex
	keys    map[string]jwk
	fetched time.Time
	tried   time.Time
}

type jwk struct {
	alg string
	key any
}

// NewJWKS makes a JWKS reader for url with sensible defaults.
func NewJWKS(url string) *JWKS {
	return &JWKS{URL: url, Client: &http.Client{Timeout: 5 * time.Second}, TTL: 10 * time.Minute, MinRefresh: time.Minute}
}

// Key is the public key for kid, for a token signed with alg.
func (j *JWKS) Key(ctx context.Context, kid, alg string) (any, error) {
	j.mu.Lock()
	defer j.mu.Unlock()
	now := time.Now()
	if j.keys == nil || now.Sub(j.fetched) > j.TTL {
		if err := j.refreshLocked(ctx, now); err != nil && j.keys == nil {
			return nil, err
		}
	}
	k, ok := j.find(kid)
	if !ok && now.Sub(j.tried) > j.MinRefresh {
		_ = j.refreshLocked(ctx, now)
		k, ok = j.find(kid)
	}
	if !ok {
		return nil, fmt.Errorf("jwks: no key %q", kid)
	}
	if k.alg != "" && k.alg != alg {
		return nil, fmt.Errorf("jwks: key %q is for %s, token says %s", kid, k.alg, alg)
	}
	return k.key, nil
}

func (j *JWKS) find(kid string) (jwk, bool) {
	if kid == "" && len(j.keys) == 1 {
		for _, k := range j.keys {
			return k, true
		}
	}
	k, ok := j.keys[kid]
	return k, ok
}

func (j *JWKS) refreshLocked(ctx context.Context, now time.Time) error {
	j.tried = now
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, j.URL, nil)
	if err != nil {
		return err
	}
	resp, err := j.Client.Do(req)
	if err != nil {
		return fmt.Errorf("jwks: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("jwks: status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return fmt.Errorf("jwks: %w", err)
	}
	keys, err := ParseJWKS(body)
	if err != nil {
		return err
	}
	j.keys = keys
	j.fetched = now
	return nil
}

// ParseJWKS reads the EC P-256 and RSA signing keys of a JWKS document.
// Symmetric ("oct") keys are never accepted from a key set.
func ParseJWKS(body []byte) (map[string]jwk, error) {
	var doc struct {
		Keys []struct {
			Kid string `json:"kid"`
			Kty string `json:"kty"`
			Alg string `json:"alg"`
			Use string `json:"use"`
			Crv string `json:"crv"`
			X   string `json:"x"`
			Y   string `json:"y"`
			N   string `json:"n"`
			E   string `json:"e"`
		} `json:"keys"`
	}
	if err := json.Unmarshal(body, &doc); err != nil {
		return nil, fmt.Errorf("jwks: %w", err)
	}
	keys := map[string]jwk{}
	for _, k := range doc.Keys {
		if k.Use != "" && k.Use != "sig" {
			continue
		}
		switch k.Kty {
		case "EC":
			if k.Crv != "P-256" {
				continue
			}
			x, errX := b64(k.X)
			y, errY := b64(k.Y)
			if errX != nil || errY != nil {
				continue
			}
			pub := &ecdsa.PublicKey{Curve: elliptic.P256(), X: new(big.Int).SetBytes(x), Y: new(big.Int).SetBytes(y)}
			if !pub.Curve.IsOnCurve(pub.X, pub.Y) {
				continue
			}
			keys[k.Kid] = jwk{alg: orDefault(k.Alg, "ES256"), key: pub}
		case "RSA":
			n, errN := b64(k.N)
			e, errE := b64(k.E)
			if errN != nil || errE != nil || len(n) < 256 {
				continue // under 2048 bits
			}
			pub := &rsa.PublicKey{N: new(big.Int).SetBytes(n), E: int(new(big.Int).SetBytes(e).Int64())}
			keys[k.Kid] = jwk{alg: orDefault(k.Alg, "RS256"), key: pub}
		}
	}
	if len(keys) == 0 {
		return nil, errors.New("jwks: no usable signing keys")
	}
	return keys, nil
}

func b64(s string) ([]byte, error) { return base64.RawURLEncoding.DecodeString(s) }

func orDefault(s, d string) string {
	if s == "" {
		return d
	}
	return s
}
