package seip

import (
	"math"
	"os"
	"runtime"
	"time"
)

var startTime = time.Now()

type CPUMetrics struct {
	UsagePercent *float64  `json:"usagePercent"`
	Cores        int       `json:"cores"`
	Model        *string   `json:"model"`
	LoadAvg      []float64 `json:"loadAvg"`
}

type MemoryMetrics struct {
	Total       *uint64  `json:"total"`
	Free        *uint64  `json:"free"`
	Used        *uint64  `json:"used"`
	UsedPercent *float64 `json:"usedPercent"`
}

type DiskMetrics struct {
	Path        string   `json:"path"`
	Total       uint64   `json:"total"`
	Used        uint64   `json:"used"`
	Free        uint64   `json:"free"`
	Available   uint64   `json:"available"`
	UsedPercent *float64 `json:"usedPercent"`
}

type ProcessMemory struct {
	RSS       uint64 `json:"rss"`
	HeapAlloc uint64 `json:"heapUsed"`
	HeapSys   uint64 `json:"heapTotal"`
}

type ProcessMetrics struct {
	PID           int           `json:"pid"`
	Runtime       string        `json:"runtime"`
	GoVersion     string        `json:"goVersion"`
	Platform      string        `json:"platform"`
	Arch          string        `json:"arch"`
	UptimeSeconds int64         `json:"uptimeSeconds"`
	Memory        ProcessMemory `json:"memory"`
}

type HostMetrics struct {
	Hostname      string `json:"hostname"`
	UptimeSeconds *int64 `json:"uptimeSeconds"`
	Platform      string `json:"platform"`
	Arch          string `json:"arch"`
}

type MetricsPayload struct {
	Timestamp string         `json:"timestamp"`
	CPU       CPUMetrics     `json:"cpu"`
	Memory    MemoryMetrics  `json:"memory"`
	Disk      *DiskMetrics   `json:"disk"`
	Process   ProcessMetrics `json:"process"`
	Host      HostMetrics    `json:"host"`
}

func round1(v float64) float64 {
	return math.Round(v*10) / 10
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

// CollectMetrics gathers honest host/process metrics compatible with the @seip/nextjs Admin Dashboard.
func CollectMetrics(diskPath string) MetricsPayload {
	if diskPath == "" {
		if cwd, err := os.Getwd(); err == nil {
			diskPath = cwd
		} else {
			diskPath = "."
		}
	}

	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)

	rss := readProcessRSS()
	if rss == 0 {
		rss = ms.Sys
	}

	hostname, _ := os.Hostname()
	cpuUsage, loadAvg := collectOSCPU()
	mem := collectOSMemory()
	disk := collectOSDisk(diskPath)
	hostUptime := collectHostUptime()

	return MetricsPayload{
		Timestamp: time.Now().UTC().Format(time.RFC3339),
		CPU: CPUMetrics{
			UsagePercent: cpuUsage,
			Cores:        runtime.NumCPU(),
			Model:        nil,
			LoadAvg:      loadAvg,
		},
		Memory: mem,
		Disk:   disk,
		Process: ProcessMetrics{
			PID:           os.Getpid(),
			Runtime:       "go",
			GoVersion:     runtime.Version(),
			Platform:      runtime.GOOS,
			Arch:          runtime.GOARCH,
			UptimeSeconds: int64(time.Since(startTime).Seconds()),
			Memory: ProcessMemory{
				RSS:       rss,
				HeapAlloc: ms.HeapAlloc,
				HeapSys:   ms.HeapSys,
			},
		},
		Host: HostMetrics{
			Hostname:      hostname,
			UptimeSeconds: hostUptime,
			Platform:      runtime.GOOS,
			Arch:          runtime.GOARCH,
		},
	}
}
