package seip

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
)

type Event struct {
	Event string
	ID    string
	Data  any
	Retry int
}

// WriteEvent formats and writes a single Server-Sent Event frame.
func WriteEvent(w io.Writer, ev Event) error {
	if ev.ID != "" {
		if _, err := fmt.Fprintf(w, "id: %s\n", strings.ReplaceAll(ev.ID, "\n", "")); err != nil {
			return err
		}
	}
	if ev.Event != "" {
		if _, err := fmt.Fprintf(w, "event: %s\n", strings.ReplaceAll(ev.Event, "\n", "")); err != nil {
			return err
		}
	}
	if ev.Retry > 0 {
		if _, err := fmt.Fprintf(w, "retry: %d\n", ev.Retry); err != nil {
			return err
		}
	}

	var payload string
	switch v := ev.Data.(type) {
	case nil:
		payload = ""
	case string:
		payload = v
	case []byte:
		payload = string(v)
	default:
		b, err := json.Marshal(v)
		if err != nil {
			return err
		}
		payload = string(b)
	}

	lines := strings.Split(strings.ReplaceAll(payload, "\r\n", "\n"), "\n")
	for _, line := range lines {
		if _, err := fmt.Fprintf(w, "data: %s\n", line); err != nil {
			return err
		}
	}
	_, err := fmt.Fprint(w, "\n")
	return err
}

// Stream sets standard SSE headers (Nginx buffering disabled) and runs `fn` with a flushed sender.
func Stream(w http.ResponseWriter, r *http.Request, fn func(send func(Event) error) error) error {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "Streaming unsupported", http.StatusInternalServerError)
		return nil
	}

	h := w.Header()
	h.Set("Content-Type", "text/event-stream; charset=utf-8")
	h.Set("Cache-Control", "no-cache, no-transform")
	h.Set("Connection", "keep-alive")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	flusher.Flush()

	send := func(ev Event) error {
		if err := WriteEvent(w, ev); err != nil {
			return err
		}
		flusher.Flush()
		return nil
	}

	return fn(send)
}

// Hub is an in-memory thread-safe SSE pub/sub broker shared across Go route handlers
// inside Next.js's single compiled Go server process.
type Hub struct {
	mu     sync.RWMutex
	topics map[string]map[chan Event]struct{}
}

func NewHub() *Hub {
	return &Hub{
		topics: make(map[string]map[chan Event]struct{}),
	}
}

var DefaultHub = NewHub()

func (h *Hub) Subscribe(topic string) (<-chan Event, func()) {
	ch := make(chan Event, 32)
	h.mu.Lock()
	subs, ok := h.topics[topic]
	if !ok {
		subs = make(map[chan Event]struct{})
		h.topics[topic] = subs
	}
	subs[ch] = struct{}{}
	h.mu.Unlock()

	cancel := func() {
		h.mu.Lock()
		if subs, ok := h.topics[topic]; ok {
			if _, exists := subs[ch]; exists {
				delete(subs, ch)
				close(ch)
			}
			if len(subs) == 0 {
				delete(h.topics, topic)
			}
		}
		h.mu.Unlock()
	}
	return ch, cancel
}

func (h *Hub) Publish(topic string, ev Event) int {
	h.mu.RLock()
	subs := h.topics[topic]
	delivered := 0
	for ch := range subs {
		select {
		case ch <- ev:
			delivered++
		default:
			// Slow consumer: drop event rather than blocking publisher.
		}
	}
	h.mu.RUnlock()
	return delivered
}

// ServeTopic returns an HTTP handler that streams events published to `topic`
// along with periodic SSE comment heartbeats until the client disconnects.
func (h *Hub) ServeTopic(topic string, heartbeat time.Duration) http.HandlerFunc {
	if heartbeat <= 0 {
		heartbeat = 20 * time.Second
	}
	return func(w http.ResponseWriter, r *http.Request) {
		ch, cancel := h.Subscribe(topic)
		defer cancel()

		_ = Stream(w, r, func(send func(Event) error) error {
			ticker := time.NewTicker(heartbeat)
			defer ticker.Stop()

			flusher, _ := w.(http.Flusher)
			_ = send(Event{Event: "connected", Data: map[string]string{"topic": topic}})

			for {
				select {
				case <-r.Context().Done():
					return nil
				case ev, open := <-ch:
					if !open {
						return nil
					}
					if err := send(ev); err != nil {
						return err
					}
				case <-ticker.C:
					if _, err := fmt.Fprint(w, ": ping\n\n"); err != nil {
						return err
					}
					if flusher != nil {
						flusher.Flush()
					}
				}
			}
		})
	}
}
