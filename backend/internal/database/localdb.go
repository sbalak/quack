package database

import (
	"bytes"
	"context"
	"fmt"
	"os/exec"
	"strings"
	"time"
)

// localDBPipe returns the named pipe for a LocalDB instance.
// A stopped automatic instance is started. The pipe name changes each time
// LocalDB starts, so it is read from sqllocaldb rather than stored in config.
func localDBPipe(ctx context.Context, instance string) (string, error) {
	pipe, err := readLocalDBPipe(ctx, instance)
	if err != nil {
		return "", err
	}
	if pipe != "" {
		return pipe, nil
	}
	startCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	if err := exec.CommandContext(startCtx, "sqllocaldb", "start", instance).Run(); err != nil {
		return "", fmt.Errorf("start localdb instance %s: %w", instance, err)
	}
	pipe, err = readLocalDBPipe(ctx, instance)
	if err != nil {
		return "", err
	}
	if pipe == "" {
		return "", fmt.Errorf("localdb instance %s has no pipe name", instance)
	}
	return pipe, nil
}

func readLocalDBPipe(ctx context.Context, instance string) (string, error) {
	infoCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	output, err := exec.CommandContext(infoCtx, "sqllocaldb", "info", instance).Output()
	if err != nil {
		return "", fmt.Errorf("read localdb instance %s: %w", instance, err)
	}
	return pipeNameFromInfo(string(output)), nil
}

func pipeNameFromInfo(output string) string {
	for _, line := range bytes.Split([]byte(output), []byte{'\n'}) {
		text := strings.TrimSpace(string(line))
		const label = "instance pipe name:"
		if len(text) < len(label) || !strings.EqualFold(text[:len(label)], label) {
			continue
		}
		return strings.TrimSpace(text[len(label):])
	}
	return ""
}
