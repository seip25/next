package route

import (
	"net/http"
	"time"

	"{{MODULE}}/internal/seip"
)

func GET(w http.ResponseWriter, r *http.Request) {
	// Same session as the /admin panel (templates admin.config.js: ADMIN_COOKIE_KEY / ADMIN_SCOPE).
	opts := seip.RequestOptions{CookieKey: "admin_auth", Scope: "admin"}
	seip.RequireRoleWithOptions(streamMetrics, opts, "superadmin", "admin", "viewer")(w, r)
}

func streamMetrics(w http.ResponseWriter, r *http.Request) {
	_ = seip.Stream(w, r, func(send func(seip.Event) error) error {
		if err := send(seip.Event{
			Event: "metrics",
			Data:  seip.CollectMetrics(""),
		}); err != nil {
			return err
		}

		ticker := time.NewTicker(2 * time.Second)
		defer ticker.Stop()

		for {
			select {
			case <-r.Context().Done():
				return nil
			case <-ticker.C:
				if err := send(seip.Event{
					Event: "metrics",
					Data:  seip.CollectMetrics(""),
				}); err != nil {
					return err
				}
			}
		}
	})
}
