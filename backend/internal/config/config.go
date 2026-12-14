// Package config reads process settings. Local DEV defaults to SQL Server LocalDB.
// A .env file in the working directory may supply values that are not already set.
package config

import (
	"bufio"
	"fmt"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	AppEnv string
	Port   string

	// SQLServerAuth is "windows" for local development or "sql" for a hosted server.
	SQLServerAuth     string
	SQLServerHost     string
	SQLServerPort     string
	SQLServerDatabase string
	SQLServerUser     string
	SQLServerPassword string
	SQLServerEncrypt  bool
}

func (c Config) DatabaseConfigured() bool {
	return strings.TrimSpace(c.SQLServerHost) != "" && strings.TrimSpace(c.SQLServerDatabase) != ""
}

func (c Config) IsDevelopment() bool {
	return strings.EqualFold(c.AppEnv, "development")
}

func Load() (Config, error) {
	if err := loadDotEnv(".env"); err != nil {
		return Config{}, err
	}

	cfg := Config{
		AppEnv:            getenv("APP_ENV", "development"),
		Port:              getenv("PORT", "8080"),
		SQLServerAuth:     strings.ToLower(getenv("SQLSERVER_AUTH", "")),
		SQLServerHost:     strings.TrimSpace(os.Getenv("SQLSERVER_HOST")),
		SQLServerPort:     getenv("SQLSERVER_PORT", "1433"),
		SQLServerDatabase: strings.TrimSpace(os.Getenv("SQLSERVER_DATABASE")),
		SQLServerUser:     os.Getenv("SQLSERVER_USER"),
		SQLServerPassword: os.Getenv("SQLSERVER_PASSWORD"),
		SQLServerEncrypt:  getenvBool("SQLSERVER_ENCRYPT", false),
	}

	if cfg.IsDevelopment() && cfg.SQLServerHost == "" && cfg.SQLServerDatabase == "" {
		cfg.SQLServerAuth = "windows"
		cfg.SQLServerHost = `(localdb)\MSSQLLocalDB`
		cfg.SQLServerDatabase = "quack-db"
		cfg.SQLServerEncrypt = false
	}

	if strings.TrimSpace(cfg.Port) == "" {
		return Config{}, fmt.Errorf("PORT is empty")
	}
	if _, err := strconv.Atoi(cfg.Port); err != nil {
		return Config{}, fmt.Errorf("PORT must be a number")
	}
	if err := cfg.validateDatabase(); err != nil {
		return Config{}, err
	}
	if !cfg.DatabaseConfigured() {
		return Config{}, fmt.Errorf("SQLSERVER_HOST and SQLSERVER_DATABASE are required")
	}
	return cfg, nil
}

func (c Config) validateDatabase() error {
	if !c.DatabaseConfigured() {
		return nil
	}
	switch c.SQLServerAuth {
	case "windows":
		if c.AppEnv != "development" {
			return fmt.Errorf("SQLSERVER_AUTH=windows is only allowed when APP_ENV=development")
		}
		if !AllowsWindowsAuth(c.SQLServerHost) {
			return fmt.Errorf("SQLSERVER_AUTH=windows is only allowed for a local SQL Server host")
		}
	case "sql":
		if strings.TrimSpace(c.SQLServerUser) == "" || c.SQLServerPassword == "" {
			return fmt.Errorf("SQLSERVER_USER and SQLSERVER_PASSWORD are required when SQLSERVER_AUTH=sql")
		}
		if c.AppEnv != "development" && !c.SQLServerEncrypt {
			return fmt.Errorf("SQLSERVER_ENCRYPT must be true when APP_ENV is not development")
		}
	default:
		return fmt.Errorf("SQLSERVER_AUTH must be windows or sql")
	}
	return nil
}

// AllowsWindowsAuth reports whether the host is this machine or LocalDB.
func AllowsWindowsAuth(host string) bool {
	if _, ok := LocalDBInstance(host); ok {
		return true
	}
	base := host
	if i := strings.IndexAny(host, `\/`); i >= 0 {
		base = host[:i]
	}
	switch strings.ToLower(strings.TrimSpace(base)) {
	case "", ".", "(local)", "localhost", "127.0.0.1", "::1":
		return true
	default:
		return false
	}
}

// LocalDBInstance returns the instance name for a host such as (localdb)\MSSQLLocalDB.
func LocalDBInstance(host string) (string, bool) {
	trimmed := strings.TrimSpace(host)
	lower := strings.ToLower(trimmed)
	const marker = "(localdb)"
	if !strings.HasPrefix(lower, marker) {
		return "", false
	}
	rest := strings.TrimSpace(trimmed[len(marker):])
	rest = strings.TrimPrefix(rest, `\`)
	rest = strings.TrimPrefix(rest, `/`)
	if rest == "" || strings.ContainsAny(rest, `\/`) {
		return "", false
	}
	for _, r := range rest {
		if (r < 'A' || r > 'Z') && (r < 'a' || r > 'z') && (r < '0' || r > '9') && r != '_' && r != '-' {
			return "", false
		}
	}
	return rest, true
}

// SQLServerDSN builds a driver connection string.
// For LocalDB, server is the named pipe and protocol is "np".
func (c Config) SQLServerDSN(server, protocol, serverSPN string) (string, error) {
	if err := c.validateDatabase(); err != nil {
		return "", err
	}
	if !c.DatabaseConfigured() {
		return "", fmt.Errorf("sql server is not configured")
	}

	parts := []string{"server=" + quoteADO(server)}
	if protocol != "" {
		parts = append(parts, "protocol="+protocol)
	}
	if protocol != "np" && strings.TrimSpace(c.SQLServerPort) != "" {
		parts = append(parts, "port="+c.SQLServerPort)
	}
	parts = append(parts, "database="+quoteADO(c.SQLServerDatabase))
	if c.SQLServerAuth == "sql" {
		parts = append(parts,
			"user id="+quoteADO(c.SQLServerUser),
			"password="+quoteADO(c.SQLServerPassword),
		)
	}
	if c.SQLServerEncrypt {
		parts = append(parts, "encrypt=true")
	} else {
		parts = append(parts, "encrypt=disable")
	}
	if serverSPN != "" {
		parts = append(parts, "serverspn="+quoteADO(serverSPN))
	}
	parts = append(parts, "app name=quack")
	return strings.Join(parts, ";"), nil
}

func quoteADO(value string) string {
	if strings.ContainsAny(value, "\";") || strings.TrimSpace(value) != value {
		return `"` + strings.ReplaceAll(value, `"`, `""`) + `"`
	}
	return value
}

func getenv(key, fallback string) string {
	value := strings.TrimSpace(os.Getenv(key))
	if value == "" {
		return fallback
	}
	return value
}

func getenvBool(key string, fallback bool) bool {
	value := strings.TrimSpace(os.Getenv(key))
	if value == "" {
		return fallback
	}
	parsed, err := strconv.ParseBool(value)
	if err != nil {
		return fallback
	}
	return parsed
}

func loadDotEnv(path string) error {
	file, err := os.Open(path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return fmt.Errorf("open %s: %w", path, err)
	}
	defer file.Close()

	scanner := bufio.NewScanner(file)
	lineNo := 0
	for scanner.Scan() {
		lineNo++
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			return fmt.Errorf("%s:%d: expected KEY=VALUE", path, lineNo)
		}
		key = strings.TrimSpace(key)
		if key == "" {
			return fmt.Errorf("%s:%d: missing key", path, lineNo)
		}
		if _, exists := os.LookupEnv(key); exists {
			continue
		}
		if err := os.Setenv(key, unquote(strings.TrimSpace(value))); err != nil {
			return fmt.Errorf("%s:%d: %w", path, lineNo, err)
		}
	}
	if err := scanner.Err(); err != nil {
		return fmt.Errorf("read %s: %w", path, err)
	}
	return nil
}

func unquote(value string) string {
	if len(value) < 2 {
		return value
	}
	if (value[0] == '"' && value[len(value)-1] == '"') || (value[0] == '\'' && value[len(value)-1] == '\'') {
		return value[1 : len(value)-1]
	}
	return value
}
