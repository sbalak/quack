// Package money stores rupees as integer paise so numeric(14,2) round-trips exactly.
// JSON is a number of rupees with two decimal places. Extra digits round half away from zero.
package money

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"
)

const maxPaise int64 = 99999999999999 // numeric(14,2)

type Money struct {
	paise int64
}

func Zero() Money { return Money{} }

func FromPaise(paise int64) (Money, error) {
	if paise > maxPaise || paise < -maxPaise {
		return Money{}, parseErr("Amount is out of range.")
	}
	return Money{paise: paise}, nil
}

func (m Money) Paise() int64 { return m.paise }

func (m Money) Equal(other Money) bool { return m.paise == other.paise }

func (m Money) String() string {
	sign := ""
	v := m.paise
	if v < 0 {
		sign = "-"
		v = -v
	}
	return fmt.Sprintf("%s%d.%02d", sign, v/100, v%100)
}

func (m Money) MarshalJSON() ([]byte, error) {
	return []byte(m.String()), nil
}

func (m *Money) UnmarshalJSON(raw []byte) error {
	raw = bytes.TrimSpace(raw)
	if bytes.Equal(raw, []byte("null")) {
		return parseErr("Amount is required.")
	}
	if len(raw) > 0 && raw[0] == '"' {
		var text string
		if err := json.Unmarshal(raw, &text); err != nil {
			return parseErr("Amount is not a number.")
		}
		parsed, err := Parse(text)
		if err != nil {
			return err
		}
		*m = parsed
		return nil
	}
	parsed, err := Parse(string(raw))
	if err != nil {
		return err
	}
	*m = parsed
	return nil
}

type ParseError struct{ Msg string }

func (e *ParseError) Error() string { return e.Msg }

func parseErr(msg string) error { return &ParseError{Msg: msg} }

// Parse accepts a decimal string and rounds half away from zero to paise.
func Parse(raw string) (Money, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return Money{}, parseErr("Amount is required.")
	}
	neg := false
	if s[0] == '+' {
		s = s[1:]
	} else if s[0] == '-' {
		neg = true
		s = s[1:]
	}
	if s == "" || strings.ContainsAny(s, "eE") {
		return Money{}, parseErr("Amount is not a number.")
	}
	whole, frac, _ := strings.Cut(s, ".")
	if strings.Contains(frac, ".") {
		return Money{}, parseErr("Amount is not a number.")
	}
	if whole == "" {
		whole = "0"
	}
	if !digits(whole) || (frac != "" && !digits(frac)) {
		return Money{}, parseErr("Amount is not a number.")
	}
	if len(whole) > 12 {
		return Money{}, parseErr("Amount is out of range.")
	}
	roundUp := false
	if len(frac) > 2 {
		if frac[2] >= '5' {
			roundUp = true
		}
		frac = frac[:2]
	}
	for len(frac) < 2 {
		frac += "0"
	}
	var w, f int64
	for _, c := range whole {
		w = w*10 + int64(c-'0')
	}
	for _, c := range frac {
		f = f*10 + int64(c-'0')
	}
	paise := w*100 + f
	if roundUp {
		paise++
	}
	if neg {
		paise = -paise
	}
	return FromPaise(paise)
}

func digits(s string) bool {
	if s == "" {
		return false
	}
	for _, c := range s {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}
