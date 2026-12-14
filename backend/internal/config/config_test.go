package config

import "testing"

func TestLocalDBInstance(t *testing.T) {
	name, ok := LocalDBInstance(`(localdb)\MSSQLLocalDB`)
	if !ok || name != "MSSQLLocalDB" {
		t.Fatalf("got %q %v", name, ok)
	}
	name, ok = LocalDBInstance(`(LocalDb)\MSSQLLocalDB`)
	if !ok || name != "MSSQLLocalDB" {
		t.Fatalf("got %q %v", name, ok)
	}
	if _, ok := LocalDBInstance("localhost"); ok {
		t.Fatal("localhost is not a LocalDB host")
	}
}

func TestLoadDefaultsToLocalDB(t *testing.T) {
	t.Setenv("APP_ENV", "development")
	t.Setenv("PORT", "")
	t.Setenv("SQLSERVER_AUTH", "")
	t.Setenv("SQLSERVER_HOST", "")
	t.Setenv("SQLSERVER_DATABASE", "")
	t.Setenv("SQLSERVER_ENCRYPT", "")

	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.SQLServerAuth != "windows" || cfg.SQLServerHost != `(localdb)\MSSQLLocalDB` || cfg.SQLServerDatabase != "quack-db" {
		t.Fatalf("unexpected local defaults: %+v", cfg)
	}
	if cfg.SQLServerEncrypt {
		t.Fatal("local encrypt should be false")
	}
	if cfg.Port != "8080" {
		t.Fatalf("port = %q", cfg.Port)
	}
}

func TestSQLServerDSNLocalDB(t *testing.T) {
	cfg := Config{
		AppEnv:            "development",
		SQLServerAuth:     "windows",
		SQLServerHost:     `(localdb)\MSSQLLocalDB`,
		SQLServerPort:     "1433",
		SQLServerDatabase: "quack-db",
	}
	dsn, err := cfg.SQLServerDSN(`\\.\pipe\LOCALDB#abc\tsql\query`, "np", "MSSQLSvc/localhost")
	if err != nil {
		t.Fatal(err)
	}
	if dsn == "" {
		t.Fatal("empty dsn")
	}
}
