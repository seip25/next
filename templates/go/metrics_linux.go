//go:build linux

package seip

import (
	"os"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

type cpuSnap struct {
	active uint64
	total  uint64
	at     time.Time
}

var (
	cpuMu   sync.Mutex
	prevCPU *cpuSnap
)

func readProcStatCPU() *cpuSnap {
	raw, err := os.ReadFile("/proc/stat")
	if err != nil {
		return nil
	}
	for _, line := range strings.Split(string(raw), "\n") {
		if !strings.HasPrefix(line, "cpu ") {
			continue
		}
		fields := strings.Fields(line)[1:]
		if len(fields) < 4 {
			return nil
		}
		var vals []uint64
		var total uint64
		for _, f := range fields {
			v, err := strconv.ParseUint(f, 10, 64)
			if err != nil {
				v = 0
			}
			vals = append(vals, v)
			total += v
		}
		idle := vals[3]
		if len(vals) > 4 {
			idle += vals[4] // iowait
		}
		var active uint64
		if total > idle {
			active = total - idle
		}
		return &cpuSnap{active: active, total: total, at: time.Now()}
	}
	return nil
}

func collectOSCPU() (*float64, []float64) {
	loadAvg := []float64{}
	if raw, err := os.ReadFile("/proc/loadavg"); err == nil {
		fields := strings.Fields(string(raw))
		for i := 0; i < 3 && i < len(fields); i++ {
			if v, err := strconv.ParseFloat(fields[i], 64); err == nil {
				loadAvg = append(loadAvg, round2(v))
			}
		}
	}

	curr := readProcStatCPU()
	if curr == nil {
		return nil, loadAvg
	}

	cpuMu.Lock()
	prev := prevCPU
	cpuMu.Unlock()

	if prev == nil || time.Since(prev.at) > 60*time.Second || curr.total <= prev.total {
		prev = curr
		time.Sleep(100 * time.Millisecond)
		if next := readProcStatCPU(); next != nil {
			curr = next
		}
	}

	cpuMu.Lock()
	prevCPU = curr
	cpuMu.Unlock()

	if prev != nil && curr.total > prev.total {
		dTotal := curr.total - prev.total
		dActive := curr.active - prev.active
		pct := round1(float64(dActive) / float64(dTotal) * 100)
		if pct < 0 {
			pct = 0
		} else if pct > 100 {
			pct = 100
		}
		return &pct, loadAvg
	}
	return nil, loadAvg
}

func collectOSMemory() MemoryMetrics {
	raw, err := os.ReadFile("/proc/meminfo")
	if err != nil {
		return MemoryMetrics{}
	}
	var totalKB, availKB, freeKB uint64
	var hasTotal, hasAvail, hasFree bool

	for _, line := range strings.Split(string(raw), "\n") {
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		v, err := strconv.ParseUint(fields[1], 10, 64)
		if err != nil {
			continue
		}
		switch fields[0] {
		case "MemTotal:":
			totalKB, hasTotal = v, true
		case "MemAvailable:":
			availKB, hasAvail = v, true
		case "MemFree:":
			freeKB, hasFree = v, true
		}
	}
	if !hasTotal || (!hasAvail && !hasFree) {
		return MemoryMetrics{}
	}
	effFreeKB := availKB
	if !hasAvail {
		effFreeKB = freeKB
	}
	total := totalKB * 1024
	free := effFreeKB * 1024
	var used uint64
	if total > free {
		used = total - free
	}
	var pct *float64
	if total > 0 {
		v := round1(float64(used) / float64(total) * 100)
		pct = &v
	}
	return MemoryMetrics{
		Total:       &total,
		Free:        &free,
		Used:        &used,
		UsedPercent: pct,
	}
}

func collectOSDisk(diskPath string) *DiskMetrics {
	var st syscall.Statfs_t
	if err := syscall.Statfs(diskPath, &st); err != nil {
		return nil
	}
	bsize := uint64(st.Bsize)
	total := st.Blocks * bsize
	free := st.Bfree * bsize
	avail := st.Bavail * bsize
	var used uint64
	if total > free {
		used = total - free
	}
	var pct *float64
	if total > 0 {
		v := round1(float64(used) / float64(total) * 100)
		pct = &v
	}
	return &DiskMetrics{
		Path:        diskPath,
		Total:       total,
		Used:        used,
		Free:        free,
		Available:   avail,
		UsedPercent: pct,
	}
}

func collectHostUptime() *int64 {
	raw, err := os.ReadFile("/proc/uptime")
	if err != nil {
		return nil
	}
	fields := strings.Fields(string(raw))
	if len(fields) == 0 {
		return nil
	}
	f, err := strconv.ParseFloat(fields[0], 64)
	if err != nil {
		return nil
	}
	sec := int64(f)
	return &sec
}

func readProcessRSS() uint64 {
	raw, err := os.ReadFile("/proc/self/statm")
	if err != nil {
		return 0
	}
	fields := strings.Fields(string(raw))
	if len(fields) < 2 {
		return 0
	}
	pages, err := strconv.ParseUint(fields[1], 10, 64)
	if err != nil {
		return 0
	}
	return pages * uint64(os.Getpagesize())
}
