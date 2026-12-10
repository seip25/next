//go:build !linux

package seip

func collectOSCPU() (*float64, []float64) {
	return nil, []float64{}
}

func collectOSMemory() MemoryMetrics {
	return MemoryMetrics{}
}

func collectOSDisk(_ string) *DiskMetrics {
	return nil
}

func collectHostUptime() *int64 {
	return nil
}

func readProcessRSS() uint64 {
	return 0
}
