package jscompat

import (
	"encoding/json"
	"math"
	"strconv"
	"strings"
)

// NumberString formats a float64 as JavaScript's Number#toString (and
// JSON.stringify) does: the shortest round-tripping digits, plain notation
// from 1e-7 up to 1e21, exponent notation outside it, "0" for -0. NaN and
// ±Infinity, which JSON can't hold, come back as "null".
func NumberString(f float64) string {
	if math.IsNaN(f) || math.IsInf(f, 0) {
		return "null"
	}
	if f == 0 {
		return "0"
	}
	sign := ""
	if f < 0 {
		sign, f = "-", -f
	}
	// Shortest digits and decimal exponent: d.ddd e±x.
	e := strconv.FormatFloat(f, 'e', -1, 64)
	mant, expStr, _ := strings.Cut(e, "e")
	digits := strings.Replace(mant, ".", "", 1)
	x, _ := strconv.Atoi(expStr)
	k := len(digits)
	n := x + 1 // the decimal point sits after n digits
	switch {
	case k <= n && n <= 21:
		return sign + digits + strings.Repeat("0", n-k)
	case 0 < n && n <= 21:
		return sign + digits[:n] + "." + digits[n:]
	case -6 < n && n <= 0:
		return sign + "0." + strings.Repeat("0", -n) + digits
	}
	expSign := "+"
	if n-1 < 0 {
		expSign = "-"
	}
	ex := strconv.Itoa(abs(n - 1))
	if k == 1 {
		return sign + digits + "e" + expSign + ex
	}
	return sign + digits[:1] + "." + digits[1:] + "e" + expSign + ex
}

func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}

// jsNumber rewrites a JSON number literal the way JSON.parse then
// JSON.stringify would ("1.0" → "1", "1e2" → "100"). A literal too large for a
// double (JSON.parse gives Infinity) becomes "null", as JSON.stringify writes it.
func jsNumber(n json.Number) any {
	f, err := strconv.ParseFloat(string(n), 64)
	if err != nil && !math.IsInf(f, 0) {
		return n
	}
	if math.IsInf(f, 0) {
		return nil
	}
	return json.Number(NumberString(f))
}
