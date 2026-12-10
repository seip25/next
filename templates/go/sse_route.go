package route

import (
	"encoding/json"
	"net/http"
	"time"

	"{{MODULE}}/internal/seip"
)

const sseTopic = "{{TOPIC}}"

func GET(w http.ResponseWriter, r *http.Request) {
	seip.DefaultHub.ServeTopic(sseTopic, 20*time.Second)(w, r)
}

func POST(w http.ResponseWriter, r *http.Request) {
	seip.RequireAuth(func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		var payload any
		if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
			http.Error(w, "Invalid JSON body", http.StatusBadRequest)
			return
		}
		delivered := seip.DefaultHub.Publish(sseTopic, seip.Event{
			Event: "message",
			Data:  payload,
		})
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"published": true,
			"topic":     sseTopic,
			"clients":   delivered,
		})
	})(w, r)
}
