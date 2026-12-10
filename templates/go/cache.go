package seip

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
)

var (
	cachePrefixMu     sync.RWMutex
	customCachePrefix string
	pkgNameOnce       sync.Once
	pkgNameCached     string
	nonPrefixCharsRE  = regexp.MustCompile(`[^a-z0-9._-]+`)
)

func sanitizePrefix(raw string) string {
	s := strings.TrimSpace(strings.ToLower(raw))
	if s == "" {
		return ""
	}
	s = strings.TrimPrefix(s, "@")
	s = nonPrefixCharsRE.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	return s
}

func readPkgName() string {
	pkgNameOnce.Do(func() {
		wd, err := os.Getwd()
		if err != nil {
			return
		}
		data, err := os.ReadFile(filepath.Join(wd, "package.json"))
		if err != nil {
			return
		}
		var pkg struct {
			Name string `json:"name"`
		}
		if err := json.Unmarshal(data, &pkg); err == nil {
			pkgNameCached = sanitizePrefix(pkg.Name)
		}
	})
	return pkgNameCached
}

// SetCachePrefix explicitly overrides the cache namespace prefix.
func SetCachePrefix(prefix string) string {
	cachePrefixMu.Lock()
	customCachePrefix = sanitizePrefix(prefix)
	cachePrefixMu.Unlock()
	return CachePrefix()
}

// CachePrefix resolves the application cache prefix identically to @seip/nextjs Cache.prefix():
// SetCachePrefix -> CACHE_PREFIX -> APP_NAME -> package.json name -> "seip".
func CachePrefix() string {
	cachePrefixMu.RLock()
	custom := customCachePrefix
	cachePrefixMu.RUnlock()
	if custom != "" {
		return custom
	}
	if p := sanitizePrefix(os.Getenv("CACHE_PREFIX")); p != "" {
		return p
	}
	if p := sanitizePrefix(os.Getenv("APP_NAME")); p != "" {
		return p
	}
	if p := readPkgName(); p != "" {
		return p
	}
	return "seip"
}

// CacheTag prefixes a cache tag with CachePrefix() unless already prefixed.
func CacheTag(tag string) string {
	prefix := CachePrefix()
	trimmed := strings.TrimSpace(tag)
	if trimmed == "" {
		return prefix
	}
	if trimmed == prefix || strings.HasPrefix(trimmed, prefix+":") {
		return trimmed
	}
	return prefix + ":" + trimmed
}

// CacheKey joins parts under the active CachePrefix() namespace (e.g. "mi-app:products:1").
func CacheKey(parts ...string) string {
	prefix := CachePrefix()
	clean := make([]string, 0, len(parts))
	for _, p := range parts {
		if t := strings.TrimSpace(p); t != "" {
			clean = append(clean, t)
		}
	}
	if len(clean) == 0 {
		return prefix
	}
	if clean[0] == prefix || strings.HasPrefix(clean[0], prefix+":") {
		return strings.Join(clean, ":")
	}
	return prefix + ":" + strings.Join(clean, ":")
}

// ModelTag returns the namespaced model tag ("<prefix>:model:<table>" or "<prefix>:model:<table>:<id>").
func ModelTag(table string, id ...string) string {
	t := strings.TrimSpace(table)
	if len(id) > 0 && strings.TrimSpace(id[0]) != "" {
		return CacheTag("model:" + t + ":" + strings.TrimSpace(id[0]))
	}
	return CacheTag("model:" + t)
}
