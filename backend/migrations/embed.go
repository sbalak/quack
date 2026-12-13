package migrations

import "embed"

// Files are the SQL migrations, applied in name order.
//
//go:embed *.sql
var Files embed.FS
