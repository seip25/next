package seip

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

var (
	ErrMissingSecret   = errors.New("JWT_SECRET is not configured")
	ErrMissingToken    = errors.New("missing authentication token")
	ErrInvalidToken    = errors.New("invalid or expired token")
	ErrForbidden       = errors.New("insufficient role")
)

type User map[string]any

type contextKey struct{}

type tokenEnvelope struct {
	Data string  `json:"data"`
	Iat  float64 `json:"iat"`
	Exp  float64 `json:"exp"`
}

type RequestOptions struct {
	CookieKey string
	Secret    string
	// Scope, when set, only accepts sessions issued with Auth.login(..., { scope }) for that scope
	// (e.g. "admin" for the /admin panel, "user" for /dashboard).
	Scope string
}

// UserFromContext retrieves the authenticated User injected by RequireAuth / RequireRole.
func UserFromContext(ctx context.Context) (User, bool) {
	u, ok := ctx.Value(contextKey{}).(User)
	return u, ok
}

// VerifyToken verifies an encrypted @seip/nextjs session token (HMAC-SHA256 + AES-256-GCM)
// and rejects 2FA challenge tokens (`_purpose == "2fa_challenge"`).
func VerifyToken(token, secret string) (User, error) {
	if secret == "" {
		secret = os.Getenv("JWT_SECRET")
	}
	if strings.TrimSpace(secret) == "" {
		return nil, ErrMissingSecret
	}
	if token == "" || len(token) > 8192 {
		return nil, ErrInvalidToken
	}

	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil, ErrInvalidToken
	}

	signingInput := parts[0] + "." + parts[1]
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(signingInput))
	expectedSig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(parts[2]), []byte(expectedSig)) {
		return nil, ErrInvalidToken
	}

	bodyBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, ErrInvalidToken
	}

	var env tokenEnvelope
	if err := json.Unmarshal(bodyBytes, &env); err != nil || env.Data == "" || env.Exp <= 0 {
		return nil, ErrInvalidToken
	}
	if time.Now().Unix() >= int64(env.Exp) {
		return nil, ErrInvalidToken
	}

	payload, err := decryptPayload(env.Data, secret)
	if err != nil {
		return nil, ErrInvalidToken
	}
	if purpose, ok := payload["_purpose"].(string); ok && purpose == "2fa_challenge" {
		return nil, ErrInvalidToken
	}
	return payload, nil
}

func decryptPayload(encrypted, secret string) (User, error) {
	if len(encrypted) > 16384 {
		return nil, ErrInvalidToken
	}
	parts := strings.Split(encrypted, ":")
	if len(parts) != 3 || parts[0] == "" || parts[1] == "" || parts[2] == "" {
		return nil, ErrInvalidToken
	}

	iv, err := hex.DecodeString(parts[0])
	if err != nil || len(iv) != 12 {
		return nil, ErrInvalidToken
	}
	tag, err := hex.DecodeString(parts[1])
	if err != nil || len(tag) != 16 {
		return nil, ErrInvalidToken
	}
	cipherText, err := hex.DecodeString(parts[2])
	if err != nil {
		return nil, ErrInvalidToken
	}

	key := sha256.Sum256([]byte(secret))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}

	sealed := make([]byte, len(cipherText)+len(tag))
	copy(sealed, cipherText)
	copy(sealed[len(cipherText):], tag)

	plain, err := gcm.Open(nil, iv, sealed, nil)
	if err != nil {
		return nil, ErrInvalidToken
	}

	var payload User
	if err := json.Unmarshal(plain, &payload); err != nil {
		return nil, ErrInvalidToken
	}
	return payload, nil
}

// ExtractToken reads the auth token from cookie `cookieKey` (default "auth") or `Authorization: Bearer`.
func ExtractToken(r *http.Request, cookieKey string) string {
	if cookieKey == "" {
		cookieKey = "auth"
	}
	if c, err := r.Cookie(cookieKey); err == nil && c.Value != "" {
		if unescaped, err := url.PathUnescape(c.Value); err == nil {
			return unescaped
		}
		return c.Value
	}
	authz := r.Header.Get("Authorization")
	if len(authz) > 7 && strings.EqualFold(authz[:7], "Bearer ") {
		return strings.TrimSpace(authz[7:])
	}
	return ""
}

// VerifyRequest extracts and validates the session user from an incoming http.Request.
func VerifyRequest(r *http.Request, opts ...RequestOptions) (User, error) {
	var cfg RequestOptions
	if len(opts) > 0 {
		cfg = opts[0]
	}
	token := ExtractToken(r, cfg.CookieKey)
	if token == "" {
		return nil, ErrMissingToken
	}
	user, err := VerifyToken(token, cfg.Secret)
	if err != nil {
		return nil, err
	}
	if cfg.Scope != "" {
		if scope, _ := user["_scope"].(string); scope != cfg.Scope {
			return nil, ErrInvalidToken
		}
	}
	return user, nil
}

// HasRole checks whether `user` holds at least one of the required roles (`role` or `roles`).
func HasRole(user User, required ...string) bool {
	if user == nil {
		return false
	}
	if len(required) == 0 {
		return true
	}
	held := map[string]bool{}
	if r, ok := user["role"].(string); ok && strings.TrimSpace(r) != "" {
		held[strings.TrimSpace(r)] = true
	}
	if list, ok := user["roles"].([]any); ok {
		for _, item := range list {
			if r, ok := item.(string); ok && strings.TrimSpace(r) != "" {
				held[strings.TrimSpace(r)] = true
			}
		}
	}
	for _, req := range required {
		if held[strings.TrimSpace(req)] {
			return true
		}
	}
	return false
}

// RequireAuth wraps a Go Route Handler ensuring a valid @seip/nextjs session.
func RequireAuth(next http.HandlerFunc, opts ...RequestOptions) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user, err := VerifyRequest(r, opts...)
		if err != nil {
			writeJSONError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Unauthorized")
			return
		}
		ctx := context.WithValue(r.Context(), contextKey{}, user)
		next(w, r.WithContext(ctx))
	}
}

// RequireRole wraps a Go Route Handler ensuring a valid session AND at least one matching role.
func RequireRole(next http.HandlerFunc, roles ...string) http.HandlerFunc {
	return RequireRoleWithOptions(next, RequestOptions{}, roles...)
}

// RequireRoleWithOptions is like RequireRole with explicit cookieKey/secret options.
func RequireRoleWithOptions(next http.HandlerFunc, opts RequestOptions, roles ...string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user, err := VerifyRequest(r, opts)
		if err != nil {
			writeJSONError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Unauthorized")
			return
		}
		if !HasRole(user, roles...) {
			writeJSONError(w, http.StatusForbidden, "FORBIDDEN", "Forbidden")
			return
		}
		ctx := context.WithValue(r.Context(), contextKey{}, user)
		next(w, r.WithContext(ctx))
	}
}

func writeJSONError(w http.ResponseWriter, status int, code, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{
		"error":   true,
		"code":    code,
		"message": message,
	})
}
