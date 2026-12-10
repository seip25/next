package seip

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"
)

var (
	ErrMissingWebhookSecret    = errors.New("webhook secret is required")
	ErrMissingWebhookSignature = errors.New("missing webhook signature header")
	ErrWebhookExpired          = errors.New("webhook timestamp outside tolerance window")
	ErrInvalidWebhookSignature = errors.New("invalid webhook signature")
)

// SignWebhook generates a timestamped HMAC-SHA256 signature header ("t=<unix>,v1=<hex>")
// compatible with @seip/nextjs Webhooks.sign / Webhooks.verify.
func SignWebhook(payload []byte, secret string, timestamp ...int64) string {
	ts := time.Now().Unix()
	if len(timestamp) > 0 && timestamp[0] > 0 {
		ts = timestamp[0]
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(fmt.Sprintf("%d.", ts)))
	mac.Write(payload)
	return fmt.Sprintf("t=%d,v1=%s", ts, hex.EncodeToString(mac.Sum(nil)))
}

// VerifyWebhookSignature validates either `t=<unix>,v1=<hex>` (with replay window)
// or `sha256=<hex>` webhook signatures in constant time.
func VerifyWebhookSignature(payload []byte, signatureHeader string, secret string, toleranceSeconds int64) error {
	if secret == "" {
		return ErrMissingWebhookSecret
	}
	hdr := strings.TrimSpace(signatureHeader)
	if hdr == "" {
		return ErrMissingWebhookSignature
	}
	if toleranceSeconds <= 0 {
		toleranceSeconds = 300
	}

	if strings.Contains(hdr, "t=") && strings.Contains(hdr, "v1=") {
		var ts int64
		var hasTs bool
		var sigs []string
		for _, part := range strings.Split(hdr, ",") {
			kv := strings.SplitN(strings.TrimSpace(part), "=", 2)
			if len(kv) != 2 {
				continue
			}
			k := strings.TrimSpace(kv[0])
			v := strings.TrimSpace(kv[1])
			switch k {
			case "t":
				if parsed, err := strconv.ParseInt(v, 10, 64); err == nil {
					ts = parsed
					hasTs = true
				}
			case "v1":
				sigs = append(sigs, v)
			}
		}
		if !hasTs || len(sigs) == 0 {
			return ErrInvalidWebhookSignature
		}
		diff := math.Abs(float64(time.Now().Unix() - ts))
		if diff > float64(toleranceSeconds) {
			return ErrWebhookExpired
		}

		mac := hmac.New(sha256.New, []byte(secret))
		mac.Write([]byte(fmt.Sprintf("%d.", ts)))
		mac.Write(payload)
		expected := mac.Sum(nil)

		for _, s := range sigs {
			got, err := hex.DecodeString(strings.ToLower(s))
			if err == nil && len(got) == len(expected) && hmac.Equal(got, expected) {
				return nil
			}
		}
		return ErrInvalidWebhookSignature
	}

	rawHex := strings.TrimPrefix(strings.ToLower(hdr), "sha256=")
	got, err := hex.DecodeString(strings.TrimSpace(rawHex))
	if err != nil {
		return ErrInvalidWebhookSignature
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(payload)
	expected := mac.Sum(nil)
	if len(got) == len(expected) && hmac.Equal(got, expected) {
		return nil
	}
	return ErrInvalidWebhookSignature
}

// VerifyWebhookRequest reads and verifies an incoming HTTP webhook request body against
// `X-Webhook-Signature`, `X-Hub-Signature-256`, or `Stripe-Signature`.
func VerifyWebhookRequest(r *http.Request, secret string, toleranceSeconds int64) ([]byte, error) {
	sig := r.Header.Get("X-Webhook-Signature")
	if sig == "" {
		sig = r.Header.Get("X-Hub-Signature-256")
	}
	if sig == "" {
		sig = r.Header.Get("Stripe-Signature")
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 5<<20))
	if err != nil {
		return nil, err
	}
	if err := VerifyWebhookSignature(body, sig, secret, toleranceSeconds); err != nil {
		return nil, err
	}
	return body, nil
}
